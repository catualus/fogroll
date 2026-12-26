//! The OBS browser source. OBS's Game Capture can't see the overlay window, so streamers add a web
//! page instead: this is a tiny web server, on this PC only (127.0.0.1), that serves the overlay
//! page and sends it the overlay's state as it changes (Server-Sent Events).
//!
//! Nothing here is reachable from the network. Every address also carries a secret token, so
//! another program, or a web page in a browser, can't read it without being given the URL, and the
//! Host header must name this server, so a web page can't reach it by pointing a domain at
//! 127.0.0.1. The port and token are kept in stream.json, so the address pasted into OBS keeps
//! working, also when the port has to change: the older ones are answered too, whenever they're
//! free. A new token can be made if the old address leaks (shown on stream, say).

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, Runtime};

const FILE: &str = "stream.json";
/// What a browser source can show: the whole card, or one piece of it.
const PIECES: [&str; 4] = ["card", "streak", "loadout", "results"];
/// Ports to pick from. Not from 49152 up, as versions before 0.2.7 did: Windows hands those out to
/// programs as they ask, and Hyper-V, WSL and Docker set stretches of them aside, others at each
/// start of the PC.
const PORTS: std::ops::RangeInclusive<u16> = 20000..=40000;
/// How many ports from before are remembered.
const OLDER: usize = 3;
/// A comment line now and then, so a closed source is noticed and dropped.
const KEEPALIVE: Duration = Duration::from_secs(15);

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Saved {
    port: u16,
    token: String,
    /// The ports of addresses given out before, newest first: OBS may still use them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    older: Vec<u16>,
}

/// The address and state, for the main window.
#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    /// The address without the piece, e.g. `http://127.0.0.1:21234/obs/<token>/`; None if stopped.
    pub base: Option<String>,
    /// Why the server isn't running, for the player.
    pub problem: Option<String>,
    /// True when an address given out before doesn't work now, as another program has its port.
    pub old_taken: bool,
}

enum Message {
    /// The overlay's latest state, as JSON.
    View(String),
    /// A browser source that has asked for updates.
    Join(TcpStream),
    /// The token changed: close every source on the old address.
    Reset,
}

pub struct Stream {
    saved: Mutex<Saved>,
    /// The ports listened on, the address's own first; none if it couldn't start.
    ports: Vec<u16>,
    /// Why it couldn't.
    problem: Option<String>,
    sender: Sender<Message>,
}

impl Stream {
    /// Starts the server on the remembered ports, as far as they're free.
    pub fn start<R: Runtime>(app: &AppHandle<R>) -> Stream {
        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || broadcast(receiver));

        let (saved, listeners, problem) = begin(load(app), |saved| store(app, saved));
        let mut ports = Vec::new();
        for (port, listener) in listeners {
            ports.push(port);
            let app = app.clone();
            std::thread::spawn(move || {
                for conn in listener.incoming().flatten() {
                    let app = app.clone();
                    std::thread::spawn(move || {
                        let _ = serve(&app, conn, port);
                    });
                }
            });
        }
        Stream { saved: Mutex::new(saved), ports, problem, sender }
    }

    pub fn info(&self) -> StreamInfo {
        let saved = self.saved.lock().unwrap();
        let port = self.ports.first();
        StreamInfo {
            base: port.map(|port| format!("http://127.0.0.1:{port}/obs/{}/", saved.token)),
            problem: self.problem.clone(),
            old_taken: port.is_some() && saved.older.iter().any(|old| !self.ports.contains(old)),
        }
    }

    pub fn send_view(&self, view: String) {
        let _ = self.sender.send(Message::View(view));
    }

    /// Makes a new token: every address from before stops working, and sources on them are closed.
    pub fn new_token<R: Runtime>(&self, app: &AppHandle<R>) -> Result<StreamInfo, String> {
        {
            let mut saved = self.saved.lock().unwrap();
            let next = Saved { port: saved.port, token: new_token(), older: Vec::new() };
            store(app, &next)?;
            *saved = next;
        }
        let _ = self.sender.send(Message::Reset);
        Ok(self.info())
    }

    fn token_matches(&self, given: &str) -> bool {
        let saved = self.saved.lock().unwrap();
        // Compared in full every time, so the time taken says nothing about how much matched.
        let (a, b) = (saved.token.as_bytes(), given.as_bytes());
        a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
    }
}

/// Listens as `listen` does, and has the address saved when it's a new one. Without listeners, it
/// also says why.
fn begin(
    remembered: Result<Option<Saved>, String>,
    save: impl FnOnce(&Saved) -> Result<(), String>,
) -> (Saved, Vec<(u16, TcpListener)>, Option<String>) {
    let remembered = match remembered {
        Ok(remembered) => remembered,
        // OBS still has the one that couldn't be read. A new one saved over it would leave those
        // sources blank for good.
        Err(why) => {
            let why = why.split(" (os error").next().unwrap_or_default().trim_end_matches('.');
            let problem = format!(
                "Couldn't read the addresses made for OBS before ({why}), so sources on them stay \
                 blank for now. Restart the helper to try again."
            );
            return (fresh(), Vec::new(), Some(problem));
        }
    };
    let (saved, listeners) = listen(remembered.clone());
    if listeners.is_empty() {
        let problem = "No free port for the stream overlay on this PC.";
        return (saved, listeners, Some(problem.into()));
    }
    if remembered.as_ref() != Some(&saved) {
        let _ = save(&saved);
    }
    (saved, listeners, None)
}

/// An address nobody has yet.
fn fresh() -> Saved {
    Saved { port: random_port(), token: new_token(), older: Vec::new() }
}

/// Listens on the remembered address's port, or a new one for good when another program has it,
/// and on the older ones that are free; returns what to remember next time, and the ports with
/// their listeners, the address's own first. No listeners when no port at all is free.
fn listen(remembered: Option<Saved>) -> (Saved, Vec<(u16, TcpListener)>) {
    let open = |port: u16| {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).ok()?;
        Some((port, listener))
    };
    let mut saved = remembered.clone().unwrap_or_else(fresh);
    let mut own = PORTS.contains(&saved.port).then(|| open(saved.port)).flatten();
    if own.is_none() {
        own = (0..20).find_map(|_| open(random_port()));
        let Some((port, _)) = own else { return (saved, Vec::new()) };
        if remembered.is_some() {
            saved.older.insert(0, saved.port);
            saved.older.retain(|old| *old != port);
            saved.older.truncate(OLDER);
        }
        saved.port = port;
    }
    let older = saved.older.iter().filter_map(|old| open(*old));
    let listeners = own.into_iter().chain(older).collect();
    (saved, listeners)
}

/// Owns the open sources: hands each the latest state, and drops the ones that went away.
fn broadcast(receiver: mpsc::Receiver<Message>) {
    let mut view: Option<String> = None;
    let mut sources: Vec<TcpStream> = Vec::new();
    loop {
        let message = match receiver.recv_timeout(KEEPALIVE) {
            Ok(message) => Some(message),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => return,
        };
        match message {
            Some(Message::View(next)) => {
                let event = format!("data: {next}\n\n");
                sources.retain_mut(|s| s.write_all(event.as_bytes()).is_ok());
                view = Some(next);
            }
            Some(Message::Join(mut source)) => {
                let ok = match &view {
                    Some(v) => source.write_all(format!("data: {v}\n\n").as_bytes()).is_ok(),
                    None => true,
                };
                if ok {
                    sources.push(source);
                }
            }
            Some(Message::Reset) => sources.clear(),
            None => sources.retain_mut(|s| s.write_all(b": keep-alive\n\n").is_ok()),
        }
    }
}

/// Answers one request. Only GET, only with this server's own Host, only known paths.
fn serve<R: Runtime>(app: &AppHandle<R>, mut conn: TcpStream, port: u16) -> std::io::Result<()> {
    conn.set_read_timeout(Some(Duration::from_secs(5)))?;
    conn.set_write_timeout(Some(Duration::from_secs(2)))?;
    let head = read_head(&mut conn)?;
    let mut lines = head.split("\r\n");
    let mut request = lines.next().unwrap_or_default().split(' ');
    let (method, target) = (request.next().unwrap_or_default(), request.next().unwrap_or("/"));
    let host = lines
        .filter_map(|line| line.split_once(':'))
        .find(|(name, _)| name.trim().eq_ignore_ascii_case("host"))
        .map(|(_, value)| value.trim().to_ascii_lowercase());

    let ours = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
    if !host.is_some_and(|h| ours.contains(&h)) {
        return respond(&mut conn, "421 Misdirected Request", "text/plain", &[], b"");
    }
    if method != "GET" {
        return respond(&mut conn, "405 Method Not Allowed", "text/plain", &[], b"");
    }
    let path = target.split(['?', '#']).next().unwrap_or_default();

    // The page's scripts, styles and fonts: content-hashed, the same for every source.
    if let Some(file) = path.strip_prefix("/assets/") {
        if file.contains("..") || file.contains('\\') {
            return not_found(&mut conn);
        }
        return match app.asset_resolver().get(format!("assets/{file}")) {
            Some(asset) => respond(
                &mut conn,
                "200 OK",
                asset.mime_type(),
                &[("Cache-Control", "public, max-age=31536000, immutable")],
                asset.bytes(),
            ),
            None => not_found(&mut conn),
        };
    }

    let Some(rest) = path.strip_prefix("/obs/") else {
        return not_found(&mut conn);
    };
    let (token, what) = rest.split_once('/').unwrap_or((rest, ""));
    // try_state: a request can come in while the helper is still starting.
    let Some(stream) = app.try_state::<crate::Shared>() else {
        return not_found(&mut conn);
    };
    if !stream.stream.token_matches(token) {
        return not_found(&mut conn);
    }

    if what == "events" {
        conn.write_all(
            b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\n\
              X-Content-Type-Options: nosniff\r\nConnection: keep-alive\r\n\r\n\
              retry: 3000\n\n",
        )?;
        // No reads after this; a stuck source must not hold up the others for long.
        conn.set_write_timeout(Some(Duration::from_millis(500)))?;
        let _ = stream.stream.sender.send(Message::Join(conn));
        return Ok(());
    }
    if !PIECES.contains(&what) {
        return not_found(&mut conn);
    }
    match app.asset_resolver().get("obs.html".into()) {
        Some(page) => respond(
            &mut conn,
            "200 OK",
            "text/html; charset=utf-8",
            &[
                ("Cache-Control", "no-store"),
                ("Content-Security-Policy", CSP),
                // The token is in the path: never send it along with an icon request.
                ("Referrer-Policy", "no-referrer"),
            ],
            page.bytes(),
        ),
        None => not_found(&mut conn),
    }
}

/// The page loads its own files and the game's icons from the website, and talks only to here.
#[cfg(debug_assertions)]
const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' https://fogroll.catualus.dev http://localhost:4173; font-src 'self'; \
    connect-src 'self'; base-uri 'none'; form-action 'none'";
#[cfg(not(debug_assertions))]
const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' https://fogroll.catualus.dev; font-src 'self'; connect-src 'self'; \
    base-uri 'none'; form-action 'none'";

/// The request line and headers, up to 8 KiB. The body (a GET has none) is never read.
fn read_head(conn: &mut TcpStream) -> std::io::Result<String> {
    let mut head = Vec::with_capacity(1024);
    let mut buf = [0u8; 1024];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = conn.read(&mut buf)?;
        if n == 0 || head.len() + n > 8192 {
            break;
        }
        head.extend_from_slice(&buf[..n]);
    }
    Ok(String::from_utf8_lossy(&head).into_owned())
}

fn respond(
    conn: &mut TcpStream,
    status: &str,
    content_type: &str,
    headers: &[(&str, &str)],
    body: &[u8],
) -> std::io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\n\
         X-Content-Type-Options: nosniff\r\nConnection: close\r\n",
        body.len()
    );
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    conn.write_all(head.as_bytes())?;
    conn.write_all(body)
}

fn not_found(conn: &mut TcpStream) -> std::io::Result<()> {
    respond(conn, "404 Not Found", "text/plain", &[], b"")
}

/// The address given out before, if there is one.
fn load<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Saved>, String> {
    let path = app.path().app_data_dir().map_err(|e| e.to_string())?.join(FILE);
    let text = crate::read_patiently(&path)?;
    let saved = text.and_then(|text| serde_json::from_str::<Saved>(&text).ok());
    // A hand-edited file with a short token, or without a real port, isn't kept.
    Ok(saved.filter(|saved| saved.token.len() == 32 && saved.port != 0))
}

fn store<R: Runtime>(app: &AppHandle<R>, saved: &Saved) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let text = serde_json::to_string(saved).map_err(|e| e.to_string())?;
    crate::write_atomic(&dir.join(FILE), &text, || {})
}

/// 128 random bits, as 32 hex digits.
fn new_token() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("the system's random numbers are unavailable");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn random_port() -> u16 {
    let mut bytes = [0u8; 2];
    getrandom::fill(&mut bytes).expect("the system's random numbers are unavailable");
    let span = PORTS.end() - PORTS.start() + 1;
    PORTS.start() + u16::from_le_bytes(bytes) % span
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_are_32_hex_digits_and_differ() {
        let (a, b) = (new_token(), new_token());
        assert_eq!(a.len(), 32);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }

    /// A source gets the latest state when it joins, then each change; a new token closes it.
    #[test]
    fn sources_get_the_view_then_updates_then_are_closed() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let (server_side, _) = listener.accept().unwrap();

        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || broadcast(receiver));
        sender.send(Message::View("1".into())).unwrap();
        sender.send(Message::Join(server_side)).unwrap();
        sender.send(Message::View("2".into())).unwrap();
        sender.send(Message::Reset).unwrap();

        let mut got = String::new();
        client.read_to_string(&mut got).unwrap();
        assert_eq!(got, "data: 1\n\ndata: 2\n\n");
    }

    #[test]
    fn new_ports_are_ones_windows_leaves_alone() {
        assert!(*PORTS.end() < 49152);
        for _ in 0..1000 {
            assert!(PORTS.contains(&random_port()));
        }
    }

    fn ports(listeners: &[(u16, TcpListener)]) -> Vec<u16> {
        listeners.iter().map(|(port, _)| *port).collect()
    }

    #[test]
    fn keeps_its_port_from_one_start_to_the_next() {
        let (saved, listeners) = listen(None);
        assert!(PORTS.contains(&saved.port) && saved.older.is_empty());
        assert_eq!(ports(&listeners), [saved.port]);
        drop(listeners);
        let (again, listeners) = listen(Some(saved.clone()));
        assert_eq!(again, saved);
        assert_eq!(ports(&listeners), [saved.port]);
    }

    #[test]
    fn moves_for_good_when_its_port_is_taken_and_still_answers_the_old_one_once_free() {
        let (first, taken) = listen(None);
        let (moved, listeners) = listen(Some(first.clone()));
        assert_ne!(moved.port, first.port);
        assert_eq!((&moved.token, &moved.older[..]), (&first.token, &[first.port][..]));
        assert_eq!(ports(&listeners), [moved.port]);
        drop((taken, listeners));
        let (later, listeners) = listen(Some(moved.clone()));
        assert_eq!(later, moved);
        assert_eq!(ports(&listeners), [moved.port, first.port]);
    }

    #[test]
    fn a_new_address_is_saved_once() {
        let mut saves = Vec::new();
        let mut start = |remembered| {
            let (saved, listeners, problem) = begin(Ok(remembered), |saved| {
                saves.push(saved.clone());
                Ok(())
            });
            assert_eq!((ports(&listeners), problem), (vec![saved.port], None));
            saved
        };
        let first = start(None);
        assert_eq!(start(Some(first.clone())), first);
        assert_eq!(saves, [first]);
    }

    #[test]
    fn an_address_that_cant_be_read_is_never_replaced() {
        let in_use = "The process cannot access the file because it is being used by another \
                      process. (os error 32)";
        let (_, listeners, problem) = begin(Err(in_use.into()), |_| panic!("saved over it"));
        assert!(listeners.is_empty());
        assert_eq!(
            problem.unwrap(),
            "Couldn't read the addresses made for OBS before (The process cannot access the file \
             because it is being used by another process), so sources on them stay blank for now. \
             Restart the helper to try again."
        );
    }

    /// The address a version before 0.2.7 gave out goes on working beside a steadier one.
    #[test]
    fn a_port_windows_may_hand_out_is_kept_only_as_an_older_one() {
        let free = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let old = free.local_addr().unwrap().port();
        drop(free);
        let text = format!(r#"{{"port":{old},"token":"{}"}}"#, new_token());
        let remembered: Saved = serde_json::from_str(&text).unwrap();
        let (saved, listeners) = listen(Some(remembered.clone()));
        assert!(PORTS.contains(&saved.port));
        assert_eq!((&saved.token, &saved.older[..]), (&remembered.token, &[old][..]));
        assert_eq!(ports(&listeners), [saved.port, old]);
    }
}
