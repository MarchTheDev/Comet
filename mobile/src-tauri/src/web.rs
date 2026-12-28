//! What Comet Mobile fetches from the web: the feeds a person follows, and the
//! pictures in their articles.
//!
//! Only public web addresses are asked. An address on the person's own network
//! or on the device itself is refused, before asking and again after every
//! redirect, so a feed can't be used to reach something at home. What comes
//! back is bounded in size and in time.

use serde::Serialize;
use std::net::{IpAddr, ToSocketAddrs};
use std::sync::OnceLock;
use std::time::Duration;

const MAX_TEXT_BYTES: usize = 8 * 1024 * 1024;
const MAX_IMAGE_BYTES: usize = 6 * 1024 * 1024;

static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fetched {
    pub final_url: String,
    pub content_type: String,
    pub body: String,
}

fn client() -> Result<&'static reqwest::Client, String> {
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("Too many redirects");
        }
        if is_public_url(attempt.url()) {
            attempt.follow()
        } else {
            attempt.error("Blocked redirect to a private or unsupported address")
        }
    });
    let built = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")
        .redirect(policy)
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "Couldn't get ready to fetch from the web.".to_string())?;
    let _ = CLIENT.set(built);
    CLIENT.get().ok_or_else(|| "Couldn't get ready to fetch from the web.".to_string())
}

fn public_url(raw: &str) -> Result<url::Url, String> {
    if raw.len() > 2048 {
        return Err("That address is too long.".into());
    }
    let parsed = url::Url::parse(raw.trim()).map_err(|_| "That is not a web address.".to_string())?;
    if !is_public_url(&parsed) {
        return Err("Only public web addresses can be fetched.".into());
    }
    Ok(parsed)
}

fn is_public_url(parsed: &url::Url) -> bool {
    if !matches!(parsed.scheme(), "http" | "https") {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty()
        || lower == "localhost"
        || lower.ends_with(".localhost")
        || lower.ends_with(".local")
        || lower.ends_with(".internal")
        || !(lower.contains('.') || lower.contains(':'))
    {
        return false;
    }
    let unbracketed = lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = unbracketed.parse::<IpAddr>() {
        return is_global_ip(ip);
    }
    true
}

/// The name must not lead to an address on a private network either.
fn public_dns(host: &str, port: u16) -> Result<(), String> {
    let unbracketed = host.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = unbracketed.parse::<IpAddr>() {
        return if is_global_ip(ip) { Ok(()) } else { Err("Only public web addresses can be fetched.".into()) };
    }
    let found: Vec<_> = (host, port)
        .to_socket_addrs()
        .map_err(|_| "Couldn't find that site. Check the address and the connection.".to_string())?
        .collect();
    if found.is_empty() || found.iter().any(|address| !is_global_ip(address.ip())) {
        return Err("Only public web addresses can be fetched.".into());
    }
    Ok(())
}

fn is_global_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            !v4.is_private()
                && !v4.is_loopback()
                && !v4.is_link_local()
                && !v4.is_broadcast()
                && !v4.is_documentation()
                && !v4.is_unspecified()
                && !v4.is_multicast()
                && !(o[0] == 100 && (o[1] & 0b1100_0000) == 0b0100_0000)
                && !(o[0] == 198 && (o[1] == 18 || o[1] == 19))
                && o[0] != 0
        }
        IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_global_ip(IpAddr::V4(mapped));
            }
            let first = v6.segments()[0];
            !v6.is_loopback()
                && !v6.is_unspecified()
                && !v6.is_multicast()
                && (first & 0xfe00) != 0xfc00
                && (first & 0xffc0) != 0xfe80
                && !(first == 0x2001 && v6.segments()[1] == 0x0db8)
        }
    }
}

/// Where it really came from, what kind it says it is, and its bytes.
/// With `whole`, something larger than `most` is refused instead of cut short.
async fn get(raw: &str, accept: &str, referer: Option<&str>, most: usize, whole: bool) -> Result<(url::Url, String, Vec<u8>), String> {
    let parsed = public_url(raw)?;
    let host = parsed.host_str().ok_or_else(|| "That is not a web address.".to_string())?.to_string();
    let port = parsed.port_or_known_default().unwrap_or(443);
    tauri::async_runtime::spawn_blocking(move || public_dns(&host, port))
        .await
        .map_err(|_| "Couldn't check that address.".to_string())??;

    let mut request = client()?
        .get(parsed)
        .header(reqwest::header::ACCEPT, accept)
        .header(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.9");
    if let Some(referer) = referer {
        request = request.header(reqwest::header::REFERER, referer);
    }
    let mut response = request.send().await.map_err(|error| {
        if error.is_timeout() {
            "The site took too long to answer.".to_string()
        } else {
            "Couldn't reach that site. Check the address and the connection.".to_string()
        }
    })?;
    if !response.status().is_success() {
        return Err(format!("The site answered with an error ({}).", response.status().as_u16()));
    }
    let final_url = response.url().clone();
    if !is_public_url(&final_url) {
        return Err("Only public web addresses can be fetched.".into());
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut bytes = Vec::with_capacity(64 * 1024);
    while let Some(chunk) = response.chunk().await.map_err(|_| "The connection broke off while reading.".to_string())? {
        let room = most.saturating_sub(bytes.len());
        if chunk.len() > room {
            if whole {
                return Err("That is too large to fetch.".into());
            }
            bytes.extend_from_slice(&chunk[..room]);
            break;
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok((final_url, content_type, bytes))
}

/// The origin of a page, sent as the referer some sites want before they give a picture.
fn origin_of(raw: &str) -> Option<String> {
    let parsed = public_url(raw).ok()?;
    let host = parsed.host_str()?;
    Some(match parsed.port() {
        Some(port) => format!("{}://{}:{}/", parsed.scheme(), host, port),
        None => format!("{}://{}/", parsed.scheme(), host),
    })
}

/// A feed, or the page that names one.
#[tauri::command]
pub async fn mobile_fetch_text(url: String) -> Result<Fetched, String> {
    let accept = "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, application/json;q=0.9, text/html;q=0.7, */*;q=0.5";
    let (final_url, content_type, bytes) = get(&url, accept, None, MAX_TEXT_BYTES, false).await?;
    Ok(Fetched { final_url: final_url.to_string(), content_type, body: String::from_utf8_lossy(&bytes).into_owned() })
}

/// A picture, as a `data:` address the window can show without asking the web itself.
#[tauri::command]
pub async fn mobile_fetch_image(url: String, referer: Option<String>) -> Result<String, String> {
    let from = referer.as_deref().and_then(origin_of);
    let accept = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
    let (_, content_type, bytes) = get(&url, accept, from.as_deref(), MAX_IMAGE_BYTES, true).await?;
    let said = content_type.split(';').next().unwrap_or("").trim().to_string();
    let kind = image_kind(&said, &bytes).ok_or_else(|| "That is not a picture.".to_string())?;
    Ok(format!("data:{kind};base64,{}", base64(&bytes)))
}

/// The kind of picture, from its first bytes. A drawing made of text (SVG) can
/// carry scripts, so it is not taken for a picture here.
fn image_kind(said: &str, bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some("image/png");
    }
    if bytes.starts_with(b"\xff\xd8\xff") {
        return Some("image/jpeg");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" && (&bytes[8..12] == b"avif" || &bytes[8..12] == b"avis") {
        return Some("image/avif");
    }
    match said {
        "image/x-icon" | "image/vnd.microsoft.icon" if !bytes.is_empty() => Some("image/x-icon"),
        _ => None,
    }
}

fn base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3f) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3f) as usize] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn public(raw: &str) -> bool {
        public_url(raw).is_ok()
    }

    #[test]
    fn only_public_web_addresses_are_fetched() {
        assert!(public("https://example.com/feed.xml"));
        assert!(public("http://news.example.org:8080/rss"));
        assert!(public("https://8.8.8.8/feed"));
        for refused in [
            "ftp://example.com/feed",
            "file:///etc/passwd",
            "https://localhost/feed",
            "https://printer.local/feed",
            "https://router/feed",
            "https://192.168.1.1/feed",
            "https://10.0.0.5/feed",
            "https://127.0.0.1:47820/",
            "https://169.254.169.254/latest",
            "https://100.64.0.1/",
            "https://[::1]/feed",
            "https://[fd00::1]/feed",
            "https://[fe80::1]/feed",
            "https://[::ffff:192.168.1.1]/feed",
            "https://user:secret@example.com/feed",
            "not an address",
        ] {
            assert!(!public(refused), "{refused} should be refused");
        }
    }

    #[test]
    fn a_name_that_is_an_address_on_a_private_network_is_refused_too() {
        assert!(public_dns("8.8.8.8", 443).is_ok());
        assert!(public_dns("192.168.0.10", 443).is_err());
        assert!(public_dns("[::1]", 443).is_err());
    }

    #[test]
    fn a_picture_is_known_by_its_first_bytes_and_a_drawing_with_scripts_is_not_one() {
        assert_eq!(image_kind("", b"\x89PNG\r\n\x1a\n...."), Some("image/png"));
        assert_eq!(image_kind("text/html", b"\xff\xd8\xff\xe0...."), Some("image/jpeg"));
        assert_eq!(image_kind("", b"GIF89a...."), Some("image/gif"));
        assert_eq!(image_kind("", b"RIFF....WEBPVP8 "), Some("image/webp"));
        assert_eq!(image_kind("image/svg+xml", b"<svg onload=\"alert(1)\"></svg>"), None);
        assert_eq!(image_kind("image/png", b"<html>not a picture</html>"), None);
    }

    #[test]
    fn bytes_become_base64() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn the_referer_is_only_the_origin_of_the_page() {
        assert_eq!(origin_of("https://example.com/a/b?c=d").as_deref(), Some("https://example.com/"));
        assert_eq!(origin_of("http://example.com:8080/a").as_deref(), Some("http://example.com:8080/"));
        assert_eq!(origin_of("https://192.168.1.1/a"), None);
    }
}
