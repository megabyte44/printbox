//! Page range parsing. Rules are identical to docs/SPEC.md ("Page range").

use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageRangeError(pub String);

impl fmt::Display for PageRangeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for PageRangeError {}

fn err<T>(msg: impl Into<String>) -> Result<T, PageRangeError> {
    Err(PageRangeError(msg.into()))
}

/// Parse into sorted, merged inclusive ranges. Empty input means all pages.
pub fn parse(input: &str, total: u32) -> Result<Vec<(u32, u32)>, PageRangeError> {
    let cleaned: String = input.chars().filter(|c| !c.is_whitespace()).collect();
    if cleaned.is_empty() {
        return Ok(if total == 0 { vec![] } else { vec![(1, total)] });
    }
    let mut ranges: Vec<(u32, u32)> = Vec::new();
    for part in cleaned.split(',') {
        if part.is_empty() {
            return err("Empty part in page range");
        }
        let num = |s: &str| -> Result<u32, PageRangeError> {
            if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
                return err(format!("'{part}' is not a valid page range"));
            }
            s.parse::<u32>()
                .or_else(|_| err(format!("'{part}' is not a valid page range")))
        };
        let (a, b) = match part.split_once('-') {
            Some((x, y)) => (num(x)?, num(y)?),
            None => {
                let n = num(part)?;
                (n, n)
            }
        };
        if a < 1 || a > b || b > total {
            return err(format!("'{part}' is outside the document ({total} pages)"));
        }
        ranges.push((a, b));
    }
    ranges.sort_unstable();
    let mut merged: Vec<(u32, u32)> = Vec::new();
    for (a, b) in ranges {
        match merged.last_mut() {
            Some(last) if a <= last.1.saturating_add(1) => last.1 = last.1.max(b),
            _ => merged.push((a, b)),
        }
    }
    Ok(merged)
}

/// Number of distinct pages selected (the server computes this; kept for parity and tests).
#[allow(dead_code)]
pub fn count(input: &str, total: u32) -> Result<u32, PageRangeError> {
    Ok(parse(input, total)?.iter().map(|(a, b)| b - a + 1).sum())
}

/// Normalized form sent to the printer, e.g. "1-4,7".
pub fn normalize(input: &str, total: u32) -> Result<String, PageRangeError> {
    Ok(parse(input, total)?
        .iter()
        .map(|&(a, b)| {
            if a == b {
                a.to_string()
            } else {
                format!("{a}-{b}")
            }
        })
        .collect::<Vec<_>>()
        .join(","))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spec_counts() {
        assert_eq!(count("", 10), Ok(10));
        assert_eq!(count("1-3,5", 10), Ok(4));
        assert_eq!(count("1-3,2-4", 10), Ok(4));
        assert_eq!(count("10", 10), Ok(1));
        assert_eq!(count(" 1 - 3 , 5 ", 10), Ok(4));
    }

    #[test]
    fn spec_errors() {
        for bad in ["0", "3-2", "11", "1,,2", "a", "1-", "-3", "1-11", "1,"] {
            assert!(count(bad, 10).is_err(), "{bad} should fail");
        }
    }

    #[test]
    fn normalized() {
        assert_eq!(normalize("", 24).as_deref(), Ok("1-24"));
        assert_eq!(normalize("7,1-3,4", 10).as_deref(), Ok("1-4,7"));
        assert_eq!(normalize("1-3,2-4", 10).as_deref(), Ok("1-4"));
        assert_eq!(normalize("5", 10).as_deref(), Ok("5"));
    }
}
