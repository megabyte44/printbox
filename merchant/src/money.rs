//! Rupee formatting/parsing. All stored amounts are integer paise.

/// 7200 -> "₹72", 7250 -> "₹72.50".
pub fn format_rupees(paise: i64) -> String {
    let sign = if paise < 0 { "-" } else { "" };
    let p = paise.unsigned_abs();
    if p.is_multiple_of(100) {
        format!("{sign}₹{}", p / 100)
    } else {
        format!("{sign}₹{}.{:02}", p / 100, p % 100)
    }
}

/// Plain number for input boxes: 200 -> "2", 250 -> "2.50".
pub fn plain_rupees(paise: i64) -> String {
    format_rupees(paise).replace('₹', "")
}

/// "72" / "72.5" / "72.50" -> paise. Rejects negatives, junk, >2 decimals, > ₹1000.
pub fn parse_rupees(input: &str) -> Result<i64, String> {
    let s = input.trim().trim_start_matches('₹').trim();
    if s.is_empty() {
        return Err("Enter a price".into());
    }
    let (whole, frac) = s.split_once('.').unwrap_or((s, ""));
    let digits_ok = |x: &str| x.bytes().all(|b| b.is_ascii_digit());
    if whole.is_empty() || !digits_ok(whole) || !digits_ok(frac) || frac.len() > 2 {
        return Err(format!("'{s}' is not a valid price (use e.g. 2 or 2.50)"));
    }
    let w: i64 = whole
        .parse()
        .map_err(|_| "Price is too large".to_string())?;
    let f: i64 = match frac.len() {
        0 => 0,
        1 => frac.parse::<i64>().map_err(|e| e.to_string())? * 10,
        _ => frac.parse::<i64>().map_err(|e| e.to_string())?,
    };
    let total = w
        .checked_mul(100)
        .and_then(|v| v.checked_add(f))
        .ok_or("Price is too large")?;
    if total > 100_000 {
        return Err("Price can be at most ₹1000".into());
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats() {
        assert_eq!(format_rupees(7200), "₹72");
        assert_eq!(format_rupees(7250), "₹72.50");
        assert_eq!(format_rupees(5), "₹0.05");
        assert_eq!(format_rupees(0), "₹0");
    }

    #[test]
    fn parses() {
        assert_eq!(parse_rupees("2"), Ok(200));
        assert_eq!(parse_rupees("1.5"), Ok(150));
        assert_eq!(parse_rupees("₹10.25"), Ok(1025));
        assert!(parse_rupees("").is_err());
        assert!(parse_rupees("-1").is_err());
        assert!(parse_rupees("1.234").is_err());
        assert!(parse_rupees("abc").is_err());
        assert!(parse_rupees("1001").is_err());
    }
}
