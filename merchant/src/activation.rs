//! Activation-code input handling and device naming (pure, unit-tested).

/// Characters an activation code is made of (no 0/O/1/I/L).
pub const ALPHABET: &str = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LEN: usize = 8;

/// Server-side normalization: uppercase, strip spaces and dashes.
pub fn normalize(input: &str) -> String {
    input
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .flat_map(char::to_uppercase)
        .collect()
}

/// What the input box should show while the owner types or pastes: letters/digits only,
/// uppercase, at most 8, shown as `XXXX-XXXX`.
pub fn format_input(raw: &str) -> String {
    let clean: String = normalize(raw)
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(CODE_LEN)
        .collect();
    if clean.len() > 4 {
        format!("{}-{}", &clean[..4], &clean[4..])
    } else {
        clean
    }
}

/// Can this be sent to the server? (8 characters from the code alphabet.)
pub fn is_complete(input: &str) -> bool {
    let n = normalize(input);
    n.len() == CODE_LEN && n.chars().all(|c| ALPHABET.contains(c))
}

/// Friendly hint for a code that is not ready to send; `None` when it is fine.
pub fn problem(input: &str) -> Option<&'static str> {
    let n = normalize(input);
    if n.is_empty() {
        Some("Type the code from your Printbox dashboard.")
    } else if n.len() < CODE_LEN {
        Some("The code has 8 letters and numbers, like 7K3Q-9M2D.")
    } else if !is_complete(input) {
        Some("That code has a character Printbox never uses (0, O, 1, I or L). Check it on your dashboard.")
    } else {
        None
    }
}

/// Server address as typed -> trimmed, no trailing slash, must be http(s).
pub fn clean_server_url(input: &str) -> Result<String, &'static str> {
    let t = input.trim().trim_end_matches('/');
    let lower = t.to_ascii_lowercase();
    if (lower.starts_with("http://") && t.len() > 7)
        || (lower.starts_with("https://") && t.len() > 8)
    {
        Ok(t.to_string())
    } else {
        Err("The server address must start with http:// or https://")
    }
}

pub fn signup_url(server: &str) -> String {
    format!("{}/signup", server.trim().trim_end_matches('/'))
}

/// Website links for the shop: the server's own when given, else derived from the server address.
pub fn site_links(dashboard_url: &str, poster_url: &str, server: &str) -> (String, String) {
    let base = server.trim().trim_end_matches('/');
    let pick = |given: &str, tail: &str| {
        if given.trim().is_empty() {
            format!("{base}{tail}")
        } else {
            given.trim().to_string()
        }
    };
    (
        pick(dashboard_url, "/dashboard"),
        pick(poster_url, "/dashboard/poster"),
    )
}

/// Name shown in the website's "Connected computers" list: the computer's name, max 60 chars.
pub fn device_name(computername: Option<&str>, hostname: Option<&str>) -> String {
    let pick = [computername, hostname]
        .into_iter()
        .flatten()
        .map(str::trim)
        .find(|s| !s.is_empty())
        .unwrap_or("My computer");
    pick.chars().take(60).collect()
}

/// Best-effort hostname without extra dependencies.
pub fn this_device_name() -> String {
    let etc = std::fs::read_to_string("/etc/hostname").ok();
    device_name(
        std::env::var("COMPUTERNAME").ok().as_deref(),
        std::env::var("HOSTNAME").ok().as_deref().or(etc.as_deref()),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_like_the_server() {
        assert_eq!(normalize(" 7k3q-9m2d "), "7K3Q9M2D");
        assert_eq!(normalize("7K3Q 9M2D"), "7K3Q9M2D");
        assert_eq!(normalize(""), "");
    }

    #[test]
    fn formats_while_typing() {
        assert_eq!(format_input(""), "");
        assert_eq!(format_input("7k3"), "7K3");
        assert_eq!(format_input("7k3q"), "7K3Q");
        assert_eq!(format_input("7k3q9"), "7K3Q-9");
        assert_eq!(format_input("7k3q-9m2d"), "7K3Q-9M2D");
        assert_eq!(format_input("7K3Q 9M2D EXTRA"), "7K3Q-9M2D");
        assert_eq!(format_input("  7k3q!@#9m"), "7K3Q-9M");
        // deleting the dash after "7K3Q-" must not get stuck
        assert_eq!(format_input("7K3Q-"), "7K3Q");
    }

    #[test]
    fn completeness() {
        assert!(is_complete("7K3Q-9M2D"));
        assert!(is_complete("7k3q9m2d"));
        assert!(!is_complete("7K3Q-9M2"));
        assert!(!is_complete("7K3Q-9M2O")); // letter O is not in the alphabet
        assert_eq!(problem("7K3Q-9M2D"), None);
        assert!(problem("").is_some());
        assert!(problem("7K3").unwrap().contains("8"));
        assert!(problem("7K3Q-9M20").unwrap().contains("never uses"));
    }

    #[test]
    fn server_urls() {
        assert_eq!(
            clean_server_url(" https://x.com/ ").as_deref(),
            Ok("https://x.com")
        );
        assert!(clean_server_url("x.com").is_err());
        assert!(clean_server_url("http://").is_err());
        assert_eq!(
            signup_url("http://localhost:3000/"),
            "http://localhost:3000/signup"
        );
    }

    #[test]
    fn links_fall_back_to_server() {
        assert_eq!(
            site_links("", "", "https://x.com/"),
            (
                "https://x.com/dashboard".into(),
                "https://x.com/dashboard/poster".into()
            )
        );
        assert_eq!(
            site_links("https://d", "https://p", "https://x.com"),
            ("https://d".into(), "https://p".into())
        );
    }

    #[test]
    fn device_names() {
        assert_eq!(device_name(Some("SHOP-PC"), Some("other")), "SHOP-PC");
        assert_eq!(device_name(None, Some(" box\n")), "box");
        assert_eq!(device_name(Some(" "), None), "My computer");
        assert_eq!(device_name(Some(&"a".repeat(80)), None).len(), 60);
    }
}
