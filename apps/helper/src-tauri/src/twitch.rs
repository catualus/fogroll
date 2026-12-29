//! The streamer's Twitch account, for letting chat vote (src/lib/vote.svelte.ts): signing in,
//! staying signed in, and having the chat's messages sent to the window.
//!
//! Signing in happens on Twitch's own page, in the streamer's browser: Twitch gives the helper a
//! code, the streamer confirms it there, and the helper gets a token that's good for one thing,
//! reading chat messages. It asks Twitch itself; nothing of this goes to Fogroll's server.
//!
//! The tokens never leave this side: the window is only told who's signed in. On the disk they're
//! sealed by Windows, so that only this Windows user can read them.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// Fogroll's ID at Twitch. It's no secret: every program shows its own as it signs in. With an
/// empty one the window shows nothing of chat votes.
const CLIENT: &str = "cv1eapyr6w2dh0rwigdli3ag6po2iw";
const SIGN_IN: &str = "https://id.twitch.tv/oauth2";
const API: &str = "https://api.twitch.tv/helix";
/// The one thing the helper asks to be allowed: reading chat messages.
const SCOPE: &str = "user:read:chat";

const FILE: &str = "twitch.json";
/// Twitch's answers here are a few hundred bytes.
const MOST_BYTES: u64 = 64 * 1024;

const SIGNED_OUT: &str =
    "Twitch no longer lets Fogroll read your chat. Sign in again on the Overlay page.";
const CODE_RAN_OUT: &str = "That code wasn't confirmed in time. Sign in again for a new one.";

/// Who's signed in. It can't be printed, so no token ends up in a message.
#[derive(Clone, Serialize, Deserialize)]
struct Account {
    /// Works for about four hours.
    access: String,
    /// Good for the next pair of tokens, once, and only within 30 days.
    refresh: String,
    id: String,
    /// The name in the channel's address.
    login: String,
}

/// The file: an account as JSON, sealed, in hexadecimal.
#[derive(Serialize, Deserialize)]
struct Saved {
    version: u32,
    sealed: String,
}

/// A sign-in that waits for the streamer to confirm it.
#[derive(Clone)]
struct Pending {
    device: String,
    /// Twitch's page to do that on.
    page: String,
    /// How often Twitch lets the helper ask whether it's done.
    every: Duration,
    until: Instant,
}

/// What the window is told.
#[derive(Serialize, PartialEq, Debug)]
pub struct Status {
    /// Whether this version can sign in at all (see CLIENT).
    pub available: bool,
    pub login: Option<String>,
}

#[derive(Deserialize)]
struct Given {
    device_code: String,
    user_code: String,
    verification_uri: String,
    interval: u64,
    expires_in: u64,
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
}

#[derive(Deserialize)]
struct Who {
    user_id: String,
    login: String,
}

#[derive(Deserialize)]
struct Reason {
    message: String,
}

enum Trouble {
    /// No answer, or one that isn't Twitch's.
    Unreachable,
    /// Twitch's own answer: its status and its reason, if it gave one.
    Refused(u16, String),
}

impl Trouble {
    fn words(self) -> String {
        match self {
            Trouble::Unreachable => {
                "Couldn't reach Twitch. Check the connection and try again.".into()
            }
            Trouble::Refused(code, why) if why.is_empty() => {
                format!("Twitch answered with an error ({code}). Try again later.")
            }
            Trouble::Refused(code, why) => {
                format!("Twitch answered with an error ({code}, {why}). Try again later.")
            }
        }
    }
}

type Answer = Result<ureq::http::Response<ureq::Body>, ureq::Error>;

/// What Twitch answered, if it did as it was asked.
fn text(answer: Answer) -> Result<String, Trouble> {
    let mut answer = answer.map_err(|_| Trouble::Unreachable)?;
    let status = answer.status();
    let text = answer
        .body_mut()
        .with_config()
        .limit(MOST_BYTES)
        .read_to_string()
        .map_err(|_| Trouble::Unreachable)?;
    if status.is_success() {
        return Ok(text);
    }
    let why = serde_json::from_str::<Reason>(&text).map(|reason| reason.message);
    Err(Trouble::Refused(status.as_u16(), why.unwrap_or_default()))
}

fn read<T: DeserializeOwned>(answer: Answer) -> Result<T, Trouble> {
    serde_json::from_str(&text(answer)?).map_err(|_| Trouble::Unreachable)
}

pub struct Twitch {
    client: &'static str,
    sign_in: String,
    api: String,
    file: PathBuf,
    agent: ureq::Agent,
    account: Mutex<Option<Account>>,
    /// The account isn't in the file as it is now: that couldn't be written.
    unsaved: AtomicBool,
    pending: Mutex<Option<Pending>>,
    /// Held while the account's tokens are changed, over the network too.
    changing: Mutex<()>,
}

impl Twitch {
    pub fn load(app: &AppHandle) -> Twitch {
        let folder = app.path().app_local_data_dir().unwrap_or_default();
        Twitch::with(CLIENT, SIGN_IN, API, folder.join(FILE))
    }

    fn with(client: &'static str, sign_in: &str, api: &str, file: PathBuf) -> Twitch {
        let agent = ureq::Agent::config_builder()
            .tls_config(
                ureq::tls::TlsConfig::builder()
                    .provider(ureq::tls::TlsProvider::NativeTls)
                    // Whom Windows trusts, as the window's own connection to Twitch does.
                    .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                    .build(),
            )
            // Twitch says in the answer what's wrong.
            .http_status_as_error(false)
            // A token goes nowhere but where it's sent.
            .max_redirects(0)
            .timeout_global(Some(Duration::from_secs(20)))
            .user_agent("Fogroll Helper")
            .build()
            .into();
        let account = (!client.is_empty()).then(|| saved(&file)).flatten();
        Twitch {
            client,
            sign_in: sign_in.into(),
            api: api.into(),
            file,
            agent,
            account: Mutex::new(account),
            unsaved: AtomicBool::new(false),
            pending: Mutex::new(None),
            changing: Mutex::new(()),
        }
    }

    pub fn status(&self) -> Status {
        let login = self.account().map(|account| account.login);
        Status { available: !self.client.is_empty(), login }
    }

    fn account(&self) -> Option<Account> {
        self.account.lock().unwrap().clone()
    }

    /// Changes who's signed in, for the next start too. Only with `changing` held.
    ///
    /// What can't be saved is good until the helper closes, and `check` tries again. The file has
    /// a renewal token that's used up then, and with that the next start is signed out.
    fn keep(&self, account: Account) {
        *self.account.lock().unwrap() = Some(account.clone());
        self.unsaved.store(self.write(&account).is_err(), Ordering::Relaxed);
    }

    /// Forgets who was signed in, whom Twitch no longer lets in: if the file has to stay, the next
    /// start finds out the same.
    fn forget(&self) {
        *self.account.lock().unwrap() = None;
        let _ = self.delete();
    }

    fn write(&self, account: &Account) -> Result<(), String> {
        let plain = serde_json::to_vec(account).map_err(|e| e.to_string())?;
        let sealed = sealing::seal(&plain).ok_or("Windows couldn't seal it.")?;
        let sealed = sealed.iter().map(|byte| format!("{byte:02x}")).collect();
        let text = serde_json::to_string(&Saved { version: 1, sealed });
        let text = text.map_err(|e| e.to_string())?;
        crate::patiently(|| crate::write_atomic(&self.file, &text, || {})).inspect_err(|_| {
            // What it wrote beside the file, which signing out wouldn't delete.
            let _ = std::fs::remove_file(self.file.with_extension("json.tmp"));
        })
    }

    fn delete(&self) -> Result<(), String> {
        crate::patiently(|| match std::fs::remove_file(&self.file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        })
    }

    /// Asks Twitch for a code, and returns it. The streamer confirms it on Twitch's page (`page`)
    /// while `confirmed` waits for that.
    pub fn sign_in(&self) -> Result<String, String> {
        let form = [("client_id", self.client), ("scopes", SCOPE)];
        let given: Given = read(self.post("device", &form)).map_err(Trouble::words)?;
        // The one address from outside that the helper opens in a browser.
        if !given.verification_uri.starts_with("https://www.twitch.tv/") {
            return Err("Twitch's answer couldn't be read. Try again later.".into());
        }
        *self.pending.lock().unwrap() = Some(Pending {
            device: given.device_code,
            page: given.verification_uri,
            every: Duration::from_secs(given.interval.clamp(1, 60)),
            until: Instant::now() + Duration::from_secs(given.expires_in.min(60 * 60)),
        });
        Ok(given.user_code)
    }

    /// Twitch's page for the sign-in that's waiting, if one is.
    pub fn page(&self) -> Option<String> {
        self.pending.lock().unwrap().as_ref().map(|pending| pending.page.clone())
    }

    /// Waits until the streamer has confirmed the code, for as long as it's good. Returns too when
    /// that's called off (`sign_out`) or begun again.
    pub fn confirmed(&self) -> Result<Status, String> {
        let Some(mine) = self.pending.lock().unwrap().clone() else { return Ok(self.status()) };
        let waiting = || {
            let pending = self.pending.lock().unwrap();
            pending.as_ref().is_some_and(|pending| pending.device == mine.device)
        };
        let form = [
            ("client_id", self.client),
            ("scopes", SCOPE),
            ("device_code", &mine.device),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ];
        let account = loop {
            std::thread::sleep(mine.every);
            if !waiting() {
                return Ok(self.status());
            }
            match read::<Tokens>(self.post("token", &form)) {
                Ok(tokens) => {
                    let who = self.whose(&tokens.access_token).map_err(Trouble::words);
                    break who.map(|who| Account {
                        access: tokens.access_token,
                        refresh: tokens.refresh_token,
                        id: who.user_id,
                        login: who.login,
                    });
                }
                Err(Trouble::Refused(400, why)) if why == "authorization_pending" => {}
                Err(Trouble::Refused(400, why)) if why == "invalid device code" => {
                    break Err(CODE_RAN_OUT.into());
                }
                Err(trouble @ Trouble::Refused(400..=428, _)) => break Err(trouble.words()),
                // What's wrong here or at Twitch may be over before the code runs out.
                Err(_) => {}
            }
            if Instant::now() > mine.until {
                break Err(CODE_RAN_OUT.into());
            }
        };
        let _changing = self.changing.lock().unwrap();
        if !waiting() {
            return Ok(self.status());
        }
        *self.pending.lock().unwrap() = None;
        self.keep(account?);
        Ok(self.status())
    }

    /// Whether Twitch still lets the helper in, which it wants asked at the start and every hour.
    /// Without an answer, whoever is signed in stays so.
    pub fn check(&self) -> Status {
        if let Ok(who) = self.with_token(|account| self.whose(&account.access)) {
            // A channel can get another name.
            let _changing = self.changing.lock().unwrap();
            let account = self.account().filter(|a| a.id == who.user_id && a.login != who.login);
            if let Some(account) = account {
                self.keep(Account { login: who.login, ..account });
            }
        }
        if self.unsaved.load(Ordering::Relaxed) {
            let _changing = self.changing.lock().unwrap();
            if let Some(account) = self.account() {
                self.keep(account);
            }
        }
        self.status()
    }

    /// Has the messages of the streamer's chat sent to the window's own connection to Twitch,
    /// `session` from its welcome (src/lib/chat.ts).
    pub fn listen(&self, session: &str) -> Result<(), String> {
        self.with_token(|account| {
            let wanted = serde_json::json!({
                "type": "channel.chat.message",
                "version": "1",
                "condition": { "broadcaster_user_id": account.id, "user_id": account.id },
                "transport": { "method": "websocket", "session_id": session },
            });
            let answer = self
                .agent
                .post(format!("{}/eventsub/subscriptions", self.api))
                .header("Authorization", format!("Bearer {}", account.access))
                .header("Client-Id", self.client)
                .header("Content-Type", "application/json")
                .send(wanted.to_string());
            match text(answer) {
                // They are already.
                Ok(_) | Err(Trouble::Refused(409, _)) => Ok(()),
                Err(trouble) => Err(trouble),
            }
        })
    }

    /// Forgets the account, on this PC and at Twitch, and calls off a sign-in that's waiting.
    pub fn sign_out(&self) -> Result<(), String> {
        *self.pending.lock().unwrap() = None;
        let _changing = self.changing.lock().unwrap();
        let Some(account) = self.account() else { return Ok(()) };
        // Still signed in when the file has to stay, as the next start would be. So it can be
        // tried again.
        self.delete().map_err(|why| {
            format!(
                "Couldn't delete the sign-in from this PC ({why}), so you're still signed in. \
                 Try again."
            )
        })?;
        *self.account.lock().unwrap() = None;
        // Without an answer the token is good for a few hours more, but nobody has it.
        let _ = self.post("revoke", &[("client_id", self.client), ("token", &account.access)]);
        Ok(())
    }

    fn post(&self, what: &str, form: &[(&str, &str)]) -> Answer {
        let address = format!("{}/{what}", self.sign_in);
        self.agent.post(address).send_form(form.iter().copied())
    }

    fn whose(&self, access: &str) -> Result<Who, Trouble> {
        let address = format!("{}/validate", self.sign_in);
        read(self.agent.get(address).header("Authorization", format!("OAuth {access}")).call())
    }

    /// Asks for something with the access token, and again with a new one if it has run out.
    fn with_token<T>(
        &self,
        ask: impl Fn(&Account) -> Result<T, Trouble>,
    ) -> Result<T, String> {
        let account = self.account().ok_or(SIGNED_OUT)?;
        let answer = match ask(&account) {
            Err(Trouble::Refused(401, _)) => ask(&self.renew(&account)?),
            answer => answer,
        };
        answer.map_err(Trouble::words)
    }

    /// The account with new tokens, for one whose access token has run out. Twitch takes each
    /// renewal token once, so only one renewal goes on at a time, and whoever waited for one uses
    /// what it got.
    fn renew(&self, old: &Account) -> Result<Account, String> {
        let _changing = self.changing.lock().unwrap();
        let account = self.account().ok_or(SIGNED_OUT)?;
        if account.access != old.access {
            return Ok(account);
        }
        let form = [
            ("client_id", self.client),
            ("grant_type", "refresh_token"),
            ("refresh_token", &account.refresh),
        ];
        match read::<Tokens>(self.post("token", &form)) {
            Ok(tokens) => {
                let access = tokens.access_token;
                let account = Account { access, refresh: tokens.refresh_token, ..account };
                self.keep(account.clone());
                Ok(account)
            }
            // Taken back by the streamer, or not used for 30 days.
            Err(Trouble::Refused(400 | 401, _)) => {
                self.forget();
                Err(SIGNED_OUT.into())
            }
            Err(trouble) => Err(trouble.words()),
        }
    }
}

/// Who was signed in last time. None too when the file is damaged or was sealed for someone else.
fn saved(file: &Path) -> Option<Account> {
    let saved: Saved = serde_json::from_str(&crate::read_patiently(file).ok()??).ok()?;
    let digits = saved.sealed.as_bytes().chunks(2);
    let bytes = digits.map(|two| u8::from_str_radix(std::str::from_utf8(two).ok()?, 16).ok());
    serde_json::from_slice(&sealing::open(&bytes.collect::<Option<Vec<u8>>>()?)?).ok()
}

/// Windows' data protection: only the Windows user who sealed something can open it.
#[cfg(windows)]
mod sealing {
    use std::ptr::{null, null_mut};
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    pub fn seal(plain: &[u8]) -> Option<Vec<u8>> {
        made_of(plain, |given, made| {
            // SAFETY: `made_of` gives it bytes to read, and a place for the ones it makes.
            unsafe {
                let quietly = CRYPTPROTECT_UI_FORBIDDEN;
                CryptProtectData(given, null(), null(), null(), null(), quietly, made)
            }
        })
    }

    pub fn open(sealed: &[u8]) -> Option<Vec<u8>> {
        made_of(sealed, |given, made| {
            // SAFETY: as in `seal`; bytes it didn't seal are refused.
            unsafe {
                let quietly = CRYPTPROTECT_UI_FORBIDDEN;
                CryptUnprotectData(given, null_mut(), null(), null(), null(), quietly, made)
            }
        })
    }

    fn made_of(
        bytes: &[u8],
        work: impl FnOnce(*const CRYPT_INTEGER_BLOB, *mut CRYPT_INTEGER_BLOB) -> BOOL,
    ) -> Option<Vec<u8>> {
        let given = CRYPT_INTEGER_BLOB {
            cbData: bytes.len().try_into().ok()?,
            pbData: bytes.as_ptr().cast_mut(),
        };
        let mut made = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
        if work(&given, &mut made) == 0 {
            return None;
        }
        // SAFETY: it worked, so `made` is that many bytes of Windows' own, to be given back.
        unsafe {
            let copy = std::slice::from_raw_parts(made.pbData, made.cbData as usize).to_vec();
            LocalFree(made.pbData.cast());
            Some(copy)
        }
    }
}

/// Elsewhere nothing is kept past the helper's end.
#[cfg(not(windows))]
mod sealing {
    pub fn seal(_plain: &[u8]) -> Option<Vec<u8>> {
        None
    }
    pub fn open(_sealed: &[u8]) -> Option<Vec<u8>> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;
    use std::sync::Arc;

    /// A stand-in for Twitch on this PC, with one streamer.
    #[derive(Default)]
    struct Stand {
        /// How often it still says that the code isn't confirmed yet.
        unconfirmed: u32,
        /// How many pairs of tokens it has given out. Only the latest is good.
        pairs: u32,
        /// The latest access token has run out.
        ran_out: bool,
        /// The streamer has taken the access back.
        taken_back: bool,
        /// It's in trouble itself.
        down: bool,
        login: &'static str,
        /// Every request, as "path authorization body".
        asked: Vec<String>,
    }

    impl Stand {
        fn pair(&mut self) -> (u16, String) {
            self.pairs += 1;
            self.ran_out = false;
            let (access, refresh) = (format!("access{}", self.pairs), format!("refresh{}", self.pairs));
            let given = r#""expires_in":14000,"scope":["user:read:chat"],"token_type":"bearer""#;
            (200, format!(r#"{{"access_token":"{access}","refresh_token":"{refresh}",{given}}}"#))
        }

        fn answer(&mut self, path: &str, authorization: &str, body: &str) -> (u16, String) {
            self.asked.push(format!("{path} {authorization} {body}").replace("  ", " "));
            let no = |code: u16, why: &str| (code, format!(r#"{{"status":{code},"message":"{why}"}}"#));
            let (access, refresh) = (format!("access{}", self.pairs), format!("refresh{}", self.pairs));
            let good = !self.ran_out && !self.taken_back;
            match path {
                _ if self.down => (503, "<html>".into()),
                "/id/device" => {
                    let page = "https://www.twitch.tv/activate?public=true&device-code=ABCDEFGH";
                    let code = r#""device_code":"device","user_code":"ABCDEFGH""#;
                    let rest = r#""expires_in":1800,"interval":1"#;
                    (200, format!(r#"{{{code},{rest},"verification_uri":"{page}"}}"#))
                }
                "/id/token" if body.contains("device_code=device&") => match self.unconfirmed {
                    0 => self.pair(),
                    _ => {
                        self.unconfirmed -= 1;
                        no(400, "authorization_pending")
                    }
                },
                "/id/token" if body.contains("device_code=") => no(400, "invalid device code"),
                "/id/token" => {
                    let known = body.ends_with(&format!("refresh_token={refresh}"));
                    if known && !self.taken_back { self.pair() } else { no(400, "Invalid refresh token") }
                }
                "/id/validate" if good && authorization == format!("OAuth {access}") => {
                    (200, format!(r#"{{"login":"{}","user_id":"42","expires_in":9}}"#, self.login))
                }
                "/id/validate" => no(401, "invalid access token"),
                "/id/revoke" => (200, String::new()),
                "/api/eventsub/subscriptions" if good && authorization == format!("Bearer {access}") => {
                    (202, r#"{"data":[],"total":1}"#.into())
                }
                "/api/eventsub/subscriptions" => no(401, "Invalid OAuth token"),
                _ => no(404, "not found"),
            }
        }
    }

    /// Starts one, and the helper's side with a file of its own.
    fn meet(name: &str, stand: Stand) -> (Arc<Mutex<Stand>>, Twitch) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let stand = Arc::new(Mutex::new(Stand { login: "fog_streamer", ..stand }));
        let shared = stand.clone();
        std::thread::spawn(move || {
            for mut conn in listener.incoming().flatten() {
                let mut reader = BufReader::new(conn.try_clone().unwrap());
                let mut line = || {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    line.trim_end().to_string()
                };
                let first = line();
                let path = first.split(' ').nth(1).unwrap_or_default().to_string();
                let (mut length, mut authorization) = (0, String::new());
                while let Some((name, value)) = line().split_once(": ") {
                    match name.to_ascii_lowercase().as_str() {
                        "content-length" => length = value.parse().unwrap(),
                        "authorization" => authorization = value.to_string(),
                        _ => {}
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body = String::from_utf8(body).unwrap();
                let (code, text) = shared.lock().unwrap().answer(&path, &authorization, &body);
                let head = format!("Content-Length: {}\r\nConnection: close", text.len());
                let _ = write!(conn, "HTTP/1.1 {code} X\r\n{head}\r\n\r\n{text}");
            }
        });
        let folder = std::env::temp_dir().join(format!("fogroll-twitch-{}", std::process::id()));
        let file = folder.join(format!("{name}.json"));
        let _ = std::fs::remove_file(&file);
        let twitch = Twitch::with("fogroll", &format!("{address}/id"), &format!("{address}/api"), file);
        (stand, twitch)
    }

    /// One who has signed in already.
    fn signed_in(name: &str) -> (Arc<Mutex<Stand>>, Twitch) {
        let (stand, twitch) = meet(name, Stand::default());
        twitch.sign_in().unwrap();
        assert_eq!(twitch.confirmed(), Ok(as_streamer()));
        stand.lock().unwrap().asked.clear();
        (stand, twitch)
    }

    /// The helper's next start.
    fn again(twitch: &Twitch) -> Twitch {
        Twitch::with(twitch.client, &twitch.sign_in, &twitch.api, twitch.file.clone())
    }

    fn as_streamer() -> Status {
        Status { available: true, login: Some("fog_streamer".into()) }
    }

    fn signed_out() -> Status {
        Status { available: true, login: None }
    }

    #[test]
    fn signs_in_once_the_code_is_confirmed() {
        let (stand, twitch) = meet("in", Stand { unconfirmed: 2, ..Stand::default() });
        assert_eq!((twitch.status(), twitch.page()), (signed_out(), None));
        assert_eq!(twitch.sign_in().as_deref(), Ok("ABCDEFGH"));
        let page = "https://www.twitch.tv/activate?public=true&device-code=ABCDEFGH";
        assert_eq!(twitch.page().as_deref(), Some(page));
        assert_eq!(twitch.confirmed(), Ok(as_streamer()));
        assert_eq!(twitch.page(), None);
        let scope = "scopes=user%3Aread%3Achat";
        let token = format!(
            "/id/token client_id=fogroll&{scope}&device_code=device&\
             grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code"
        );
        let asked = stand.lock().unwrap().asked.clone();
        assert_eq!(asked[0], format!("/id/device client_id=fogroll&{scope}"));
        assert_eq!(asked[1..4], [token.clone(), token.clone(), token]);
        assert_eq!(asked[4..], ["/id/validate OAuth access1 "]);
        // Kept for the next start, but not for anyone else to read.
        let text = std::fs::read_to_string(&twitch.file).unwrap();
        assert!(text.starts_with(r#"{"version":1,"sealed":""#));
        assert_eq!(again(&twitch).status(), as_streamer());
        let account = again(&twitch).account().unwrap();
        assert!(account.access == "access1" && account.refresh == "refresh1" && account.id == "42");
    }

    #[test]
    fn a_sign_in_can_be_called_off_or_run_out() {
        let (stand, twitch) = meet("off", Stand { unconfirmed: 9, ..Stand::default() });
        twitch.sign_in().unwrap();
        std::thread::scope(|scope| {
            let waiting = scope.spawn(|| twitch.confirmed());
            std::thread::sleep(Duration::from_millis(300));
            twitch.sign_out().unwrap();
            assert_eq!(waiting.join().unwrap(), Ok(signed_out()));
        });
        // Nothing was asked of Twitch for it any more.
        assert_eq!(stand.lock().unwrap().asked.len(), 1);
        assert_eq!(twitch.confirmed(), Ok(signed_out()));

        twitch.sign_in().unwrap();
        twitch.pending.lock().unwrap().as_mut().unwrap().device = "older".into();
        assert_eq!(twitch.confirmed(), Err(CODE_RAN_OUT.into()));
        assert_eq!(twitch.page(), None);
    }

    #[test]
    fn a_token_that_ran_out_is_renewed_once_for_all_who_ask() {
        let (stand, twitch) = signed_in("renew");
        stand.lock().unwrap().ran_out = true;
        std::thread::scope(|scope| {
            let asking = [0; 3].map(|_| scope.spawn(|| twitch.listen("session")));
            for asked in asking {
                assert_eq!(asked.join().unwrap(), Ok(()));
            }
        });
        let renewals = |stand: &Arc<Mutex<Stand>>| {
            let asked = &stand.lock().unwrap().asked;
            asked.iter().filter(|one| one.contains("grant_type=refresh_token")).count()
        };
        assert_eq!(renewals(&stand), 1);
        // The new pair is the one the next start has.
        stand.lock().unwrap().ran_out = true;
        assert_eq!(again(&twitch).check(), as_streamer());
        assert_eq!(renewals(&stand), 2);
    }

    #[test]
    fn asks_for_the_messages_of_the_streamers_own_chat() {
        let (stand, twitch) = signed_in("listen");
        assert_eq!(twitch.listen("AQoQ"), Ok(()));
        let asked = stand.lock().unwrap().asked.clone();
        let (head, body) = asked[0].split_once(" {").unwrap();
        assert_eq!(head, "/api/eventsub/subscriptions Bearer access1");
        let body: serde_json::Value = serde_json::from_str(&format!("{{{body}")).unwrap();
        let wanted = serde_json::json!({
            "type": "channel.chat.message",
            "version": "1",
            "condition": { "broadcaster_user_id": "42", "user_id": "42" },
            "transport": { "method": "websocket", "session_id": "AQoQ" },
        });
        assert_eq!(body, wanted);
    }

    #[test]
    fn access_taken_back_signs_out() {
        let (stand, twitch) = signed_in("taken");
        stand.lock().unwrap().taken_back = true;
        assert_eq!(twitch.listen("AQoQ"), Err(SIGNED_OUT.into()));
        assert_eq!(twitch.status(), signed_out());
        assert!(!twitch.file.exists());
        assert_eq!(twitch.listen("AQoQ"), Err(SIGNED_OUT.into()));
        assert_eq!(twitch.check(), signed_out());
    }

    #[test]
    fn trouble_at_twitch_signs_nobody_out() {
        let (stand, twitch) = signed_in("trouble");
        stand.lock().unwrap().down = true;
        assert_eq!(twitch.check(), as_streamer());
        let down = "Twitch answered with an error (503). Try again later.";
        assert_eq!(twitch.listen("AQoQ"), Err(down.into()));
        let gone = Twitch { sign_in: "http://127.0.0.1:9".into(), ..again(&twitch) };
        assert_eq!(gone.check(), as_streamer());
        let unreachable = "Couldn't reach Twitch. Check the connection and try again.";
        assert_eq!(gone.sign_in(), Err(unreachable.into()));
        stand.lock().unwrap().down = false;
        assert_eq!(twitch.listen("AQoQ"), Ok(()));
    }

    #[test]
    fn a_renamed_channel_goes_by_its_new_name() {
        let (stand, twitch) = signed_in("renamed");
        stand.lock().unwrap().login = "fog_queen";
        let renamed = Status { available: true, login: Some("fog_queen".into()) };
        assert_eq!(twitch.check(), renamed);
        assert_eq!(again(&twitch).status(), renamed);
    }

    #[test]
    fn signing_out_leaves_nothing() {
        let (stand, twitch) = signed_in("out");
        assert_eq!(twitch.sign_out(), Ok(()));
        assert_eq!(stand.lock().unwrap().asked, ["/id/revoke client_id=fogroll&token=access1"]);
        assert_eq!(twitch.status(), signed_out());
        assert!(!twitch.file.exists());
        // Also when Twitch can't be told.
        let (stand, twitch) = signed_in("out-alone");
        stand.lock().unwrap().down = true;
        assert_eq!(twitch.sign_out(), Ok(()));
        assert!(!twitch.file.exists());
    }

    /// Another program has the file open, and lets nobody else write or delete it.
    #[cfg(windows)]
    fn held(twitch: &Twitch) -> std::fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;
        let mut open = std::fs::File::options();
        open.read(true).share_mode(FILE_SHARE_READ).open(&twitch.file).unwrap()
    }

    #[test]
    #[cfg(windows)]
    fn renewed_tokens_are_saved_once_the_file_is_free() {
        let (stand, twitch) = signed_in("held");
        // For a moment.
        let holder = held(&twitch);
        stand.lock().unwrap().ran_out = true;
        std::thread::scope(|scope| {
            scope.spawn(|| {
                std::thread::sleep(Duration::from_millis(300));
                drop(holder);
            });
            assert_eq!(twitch.listen("AQoQ"), Ok(()));
        });
        assert_eq!(again(&twitch).account().unwrap().refresh, "refresh2");
        // For long: it goes on without, and the next check saves them.
        let holder = held(&twitch);
        stand.lock().unwrap().ran_out = true;
        assert_eq!(twitch.listen("AQoQ"), Ok(()));
        drop(holder);
        assert!(!twitch.file.with_extension("json.tmp").exists());
        assert_eq!(again(&twitch).account().unwrap().refresh, "refresh2");
        assert_eq!(twitch.check(), as_streamer());
        assert_eq!(again(&twitch).account().unwrap().refresh, "refresh3");
        assert_eq!(again(&twitch).check(), as_streamer());
    }

    #[test]
    #[cfg(windows)]
    fn nobody_is_signed_out_while_the_file_has_to_stay() {
        let (stand, twitch) = signed_in("stays");
        let holder = held(&twitch);
        assert!(twitch.sign_out().unwrap_err().contains("still signed in"));
        assert_eq!((twitch.status(), again(&twitch).status()), (as_streamer(), as_streamer()));
        assert_eq!(stand.lock().unwrap().asked.len(), 0);
        drop(holder);
        assert_eq!(twitch.sign_out(), Ok(()));
        assert_eq!((twitch.status(), again(&twitch).status()), (signed_out(), signed_out()));
        assert_eq!(stand.lock().unwrap().asked, ["/id/revoke client_id=fogroll&token=access1"]);
    }

    #[test]
    fn a_damaged_file_is_nobody() {
        let (_, twitch) = signed_in("damaged");
        let text = std::fs::read_to_string(&twitch.file).unwrap();
        for bad in ["", "{", r#"{"version":1,"sealed":"zz"}"#, r#"{"version":1,"sealed":"é"}"#] {
            std::fs::write(&twitch.file, bad).unwrap();
            assert_eq!(again(&twitch).status(), signed_out(), "{bad}");
        }
        // One digit of it changed.
        let end = text.rfind('"').unwrap() - 1;
        let other = if text.as_bytes()[end] == b'0' { "1" } else { "0" };
        std::fs::write(&twitch.file, format!("{}{other}{}", &text[..end], &text[end + 1..])).unwrap();
        assert_eq!(again(&twitch).status(), signed_out());
    }

    #[test]
    fn without_an_id_there_is_nothing_to_sign_in_to() {
        let (_, twitch) = signed_in("without");
        let without = Twitch::with("", &twitch.sign_in, &twitch.api, twitch.file.clone());
        assert_eq!(without.status(), Status { available: false, login: None });
    }
}
