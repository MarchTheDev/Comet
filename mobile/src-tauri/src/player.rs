//! YouTube's player, for an iPhone. YouTube only plays for a page that says where it is, and the app's own
//! window has no web address to say (error 153). So the player is put in a page of its own, served to this
//! device alone: the address 127.0.0.1 is not reachable from anywhere else.

use std::io::{BufRead, BufReader, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::Mutex;
use std::time::Duration;

static PORT: Mutex<Option<u16>> = Mutex::new(None);

/// Only a video's identifier is ever put into the page.
fn video(request: &str) -> Option<&str> {
    let id = request.strip_prefix("GET /")?.split([' ', '?']).next()?;
    (id.len() == 11 && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')).then_some(id)
}

fn answer(mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut line = String::new();
    let mut reader = BufReader::new(&stream);
    if reader.read_line(&mut line).is_err() { return; }
    // The rest of what was asked is read, so that closing does not cut the answer off.
    let mut rest = String::new();
    while matches!(reader.read_line(&mut rest), Ok(read) if read > 2) && rest.len() < 8192 {}
    let (status, body) = match video(&line) {
        Some(id) => ("200 OK", format!("<!doctype html><meta name=viewport content=\"width=device-width,initial-scale=1\"><body style=\"margin:0;background:#000\"><iframe src=\"https://www.youtube-nocookie.com/embed/{id}?playsinline=1\" style=\"position:fixed;inset:0;width:100%;height:100%;border:0\" referrerpolicy=\"strict-origin-when-cross-origin\" allow=\"autoplay; encrypted-media; picture-in-picture; fullscreen\" allowfullscreen></iframe>")),
        None => ("404 Not Found", String::new()),
    };
    let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nReferrer-Policy: strict-origin-when-cross-origin\r\nConnection: close\r\n\r\n{body}", body.len());
}

fn listen() -> Option<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
    let port = listener.local_addr().ok()?.port();
    std::thread::spawn(move || for stream in listener.incoming() {
        // An iPhone takes the socket away from an app it has put to sleep: the next one asked for is a new one.
        let Ok(stream) = stream else { break };
        std::thread::spawn(move || answer(stream));
    });
    Some(port)
}

/// The address the player is asked from, or nothing where the window may ask YouTube itself.
#[tauri::command]
pub fn mobile_player() -> Option<String> {
    if !cfg!(target_os = "ios") { return None; }
    let mut port = PORT.lock().ok()?;
    let alive = port.is_some_and(|port| TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), Duration::from_millis(300)).is_ok());
    if !alive { *port = listen(); }
    port.map(|port| format!("http://127.0.0.1:{port}"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_video_identifier_is_served() {
        assert_eq!(super::video("GET /dQw4w9WgXcQ HTTP/1.1"), Some("dQw4w9WgXcQ"));
        assert_eq!(super::video("GET /\"><script> HTTP/1.1"), None);
        assert_eq!(super::video("POST /dQw4w9WgXcQ HTTP/1.1"), None);
    }
}
