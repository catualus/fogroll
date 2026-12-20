//! The OBS browser source. OBS's Game Capture can't see the overlay window, so streamers add a web
//! page instead: this is a tiny web server, on this PC only (127.0.0.1), that serves the overlay
//! page and sends it the overlay's state as it changes (Server-Sent Events).
//!
//! Nothing here is reachable from the network. Every address also carries a secret token, so
//! another program, or a web page in a browser, can't read it without being given the URL, and the
//! Host header must name this server, so a web page can't reach it by pointing a domain at
//! 127.0.0.1. The port and token are kept in stream.json, so the address pasted into OBS keeps
//! working; a new token can be made if the old address leaks (shown on stream, say).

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
/// Ports to pick from: the dynamic range, which nothing claims for good.
const PORTS: std::ops::RangeInclusive<u16> = 49152..=65535;
/// A comment line now and then, so a closed source is noticed and dropped.
const KEEPALIVE: Duration = Duration::from_secs(15);

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Saved {
    port: u16,
    token: String,
}

/// The address and state, for the main window.
#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    /// The address without the piece, e.g. `http://127.0.0.1:51234/obs/<token>/`; None if stopped.
    pub base: Option<String>,
    /// Why the server isn't running, for the player.
    pub problem: Option<String>,
    /// True when the remembered port was taken, so the address changed this time.
    pub moved: bool,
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
    /// The port actually listened on.
    port: Option<u16>,
    problem: Option<String>,
    moved: bool,
    sender: Sender<Message>,
}

impl Stream {
    /// Starts the server on the remembered port, or on a new one if that's taken.
    pub fn start<R: Runtime>(app: &AppHandle<R>) -> Stream {
        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || broadcast(receiver));

        let remembered = load(app);
        let mut saved = remembered.clone().unwrap_or_else(|| Saved {
            port: random_port(),
            token: new_token(),
        });
        let mut listener = TcpListener::bind((Ipv4Addr::LOCALHOST, saved.port)).ok();
        // Taken by another program: try a few others.
        for _ in 0..20 {
            if listener.is_some() {
                break;
            }
            saved.port = random_port();
            listener = TcpListener::bind((Ipv4Addr::LOCALHOST, saved.port)).ok();
        }
        let moved = remembered.as_ref().is_some_and(|r| r.port != saved.port);
        if remembered.as_ref() != Some(&saved) {
            let _ = store(app, &saved);
        }

        let (port, problem) = match listener {
            Some(listener) => {
                let app = app.clone();
                let port = saved.port;
                std::thread::spawn(move || {
                    for conn in listener.incoming().flatten() {
                        let app = app.clone();
                        std::thread::spawn(move || {
                            let _ = serve(&app, conn, port);
                        });
                    }
                });
                (Some(port), None)
            }
            None => (None, Some("No free port for the stream overlay on this PC.".into())),
        };
        Stream {
            saved: Mutex::new(saved),
            port,
            problem,
            moved,
            sender,
        }
    }

    pub fn info(&self) -> StreamInfo {
        let token = self.saved.lock().unwrap().token.clone();
        StreamInfo {
            base: self
                .port
                .map(|port| format!("http://127.0.0.1:{port}/obs/{token}/")),
            problem: self.problem.clone(),
            moved: self.moved,
        }
    }

    pub fn send_view(&self, view: String) {
        let _ = self.sender.send(Message::View(view));
    }

    /// Makes a new token: the old address stops working, and sources on it are closed.
    pub fn new_token<R: Runtime>(&self, app: &AppHandle<R>) -> Result<StreamInfo, String> {
        {
            let mut saved = self.saved.lock().unwrap();
            let next = Saved {
                port: self.port.unwrap_or_else(random_port),
                token: new_token(),
            };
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

fn load<R: Runtime>(app: &AppHandle<R>) -> Option<Saved> {
    let path = app.path().app_data_dir().ok()?.join(FILE);
    let saved: Saved = serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
    // A hand-edited file with a short token, or a port outside the range, isn't kept.
    (saved.token.len() == 32 && PORTS.contains(&saved.port)).then_some(saved)
}

fn store<R: Runtime>(app: &AppHandle<R>, saved: &Saved) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string(saved).map_err(|e| e.to_string())?;
    let temp = dir.join("stream.json.tmp");
    std::fs::write(&temp, text).map_err(|e| e.to_string())?;
    std::fs::rename(temp, dir.join(FILE)).map_err(|e| e.to_string())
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
    fn ports_stay_in_the_dynamic_range() {
        for _ in 0..1000 {
            assert!(PORTS.contains(&random_port()));
        }
    }
}
