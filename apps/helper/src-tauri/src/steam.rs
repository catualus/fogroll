//! Reading a player's public Steam profile, when they ask: which Dead by Daylight achievements
//! they've earned (Adepts, for the Adept challenge) and their hours in the last two weeks.
//!
//! Only steamcommunity.com's public stats page, the one anyone can open in a browser, for the
//! profile the player gave. No Steam sign-in, no key, nothing sent to Fogroll, and nothing of the
//! game touched. The window can't ask Steam itself (Steam doesn't allow other sites to read its
//! pages), so it asks this side, which only ever builds this one kind of address.

use std::time::Duration;

/// Dead by Daylight's Steam app id.
const DBD: u32 = 381210;

/// The page is about 200 KB; anything much bigger isn't it.
const MOST_BYTES: u64 = 2 * 1024 * 1024;

/// Where a profile lives on steamcommunity.com, from what the player typed: a profile link
/// (`/profiles/<id>` or `/id/<name>`), a SteamID64, or a custom name. None for anything else.
pub fn profile_path(input: &str) -> Option<String> {
    let input = input.trim().trim_end_matches('/');
    let rest = input
        .strip_prefix("https://")
        .or_else(|| input.strip_prefix("http://"))
        .unwrap_or(input);
    let rest = rest.strip_prefix("www.").unwrap_or(rest);
    if let Some(path) = rest.strip_prefix("steamcommunity.com/") {
        let mut parts = path.split(['/', '?', '#']);
        return match (parts.next(), parts.next()) {
            (Some("profiles"), Some(id)) if is_id64(id) => Some(format!("profiles/{id}")),
            (Some("id"), Some(name)) if is_name(name) => Some(format!("id/{name}")),
            _ => None,
        };
    }
    if is_id64(rest) {
        Some(format!("profiles/{rest}"))
    } else if is_name(rest) {
        Some(format!("id/{rest}"))
    } else {
        None
    }
}

/// A SteamID64 for a person: 17 digits, starting 7656119.
fn is_id64(s: &str) -> bool {
    s.len() == 17 && s.starts_with("7656119") && s.bytes().all(|b| b.is_ascii_digit())
}

/// A custom profile name: Steam allows 2 to 32 letters, digits, - and _.
fn is_name(s: &str) -> bool {
    (2..=32).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The profile's Dead by Daylight stats page, as Steam's XML. A private profile still answers,
/// saying so; the window reads it (src/lib/steam-profile.ts).
pub fn achievements_xml(profile: &str) -> Result<String, String> {
    let path = profile_path(profile).ok_or(
        "That isn't a Steam profile. Paste your profile's link, like steamcommunity.com/id/yourname.",
    )?;
    // In English, as the window finds Adepts by their English names.
    let url =
        format!("https://steamcommunity.com/{path}/stats/{DBD}/?tab=achievements&xml=1&l=english");
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .build(),
        )
        .https_only(true)
        // Steam sends a /profiles/ link on to the profile's /id/ name.
        .max_redirects(3)
        .timeout_global(Some(Duration::from_secs(20)))
        .user_agent("Fogroll Helper")
        .build()
        .into();
    let mut response = agent.get(&url).call().map_err(|e| match e {
        ureq::Error::StatusCode(404) => "Steam has no profile by that name.".to_string(),
        ureq::Error::StatusCode(code) => format!("Steam answered with an error ({code}). Try again later."),
        _ => "Couldn't reach Steam. Check the connection and try again.".to_string(),
    })?;
    response
        .body_mut()
        .with_config()
        .limit(MOST_BYTES)
        .read_to_string()
        .map_err(|_| "Steam's answer couldn't be read. Try again later.".to_string())
}

#[cfg(test)]
mod tests {
    use super::{achievements_xml, profile_path};

    /// Asks Steam for real, for a long-public Valve profile: `cargo test -- --ignored steam`.
    #[test]
    #[ignore = "needs the network"]
    fn reads_a_public_profile() {
        let xml = achievements_xml("https://steamcommunity.com/profiles/76561197960435530")
            .expect("Steam answered");
        assert!(xml.contains("<playerstats>"), "{}", &xml[..xml.len().min(300)]);
        assert!(xml.contains("<achievement "));
    }

    #[test]
    fn takes_links_ids_and_names() {
        let id = "76561197960287930";
        assert_eq!(profile_path(id).as_deref(), Some("profiles/76561197960287930"));
        assert_eq!(
            profile_path("https://steamcommunity.com/profiles/76561197960287930/").as_deref(),
            Some("profiles/76561197960287930")
        );
        assert_eq!(
            profile_path("steamcommunity.com/id/some_name-1/stats/381210").as_deref(),
            Some("id/some_name-1")
        );
        assert_eq!(profile_path(" https://www.steamcommunity.com/id/abc?x=1 ").as_deref(), Some("id/abc"));
        assert_eq!(profile_path("abc").as_deref(), Some("id/abc"));
    }

    #[test]
    fn refuses_anything_else() {
        for bad in [
            "",
            "a",
            "https://example.com/id/abc",
            "https://steamcommunity.com/groups/abc",
            "https://steamcommunity.com/profiles/123",
            "https://steamcommunity.com/id/../../x",
            "name with spaces",
            "abc/def",
            "https://steamcommunity.com.evil.test/id/abc",
        ] {
            assert_eq!(profile_path(bad), None, "{bad}");
        }
    }
}
