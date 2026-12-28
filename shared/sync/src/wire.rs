//! How two computers talk: messages with a length in front, sealed once the
//! two sides have a key. A message is a small JSON head and, after it, bytes.

use super::crypto::{self, Seal};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::net::TcpStream;

/// The largest message either side accepts.
pub const MAX_FRAME: usize = 64 * 1024 * 1024;
/// The first messages, before there is a key, are small.
pub const MAX_GREETING: usize = 4096;
/// A file travels in pieces of this size.
pub const PIECE: usize = 1024 * 1024;

const GONE: &str = "The other computer stopped answering.";

pub fn write_frame<W: Write>(to: &mut W, body: &[u8]) -> Result<(), String> {
    if body.len() > MAX_FRAME + 64 { return Err("That is too much to send at once.".into()); }
    to.write_all(&(body.len() as u32).to_be_bytes()).map_err(|_| GONE.to_string())?;
    to.write_all(body).map_err(|_| GONE.to_string())?;
    to.flush().map_err(|_| GONE.to_string())
}

pub fn read_frame<R: Read>(from: &mut R, max: usize) -> Result<Vec<u8>, String> {
    let mut length = [0u8; 4];
    from.read_exact(&mut length).map_err(|_| GONE.to_string())?;
    let length = u32::from_be_bytes(length) as usize;
    if length > max { return Err("The other computer sent more than Comet accepts at once.".into()); }
    let mut body = vec![0u8; length];
    from.read_exact(&mut body).map_err(|_| GONE.to_string())?;
    Ok(body)
}

pub fn write_greeting(stream: &mut TcpStream, value: &Value) -> Result<(), String> {
    write_frame(stream, &serde_json::to_vec(value).map_err(|error| error.to_string())?)
}

pub fn read_greeting(stream: &mut TcpStream) -> Result<Value, String> {
    serde_json::from_slice(&read_frame(stream, MAX_GREETING)?).map_err(|_| "The other computer is not speaking Comet's sync.".to_string())
}

/// The key of one connection, from what the two sides share and a fresh
/// number from each, so no two connections ever use the same key.
pub fn session_key(shared: &[u8; 32], client: &[u8; 32], server: &[u8; 32]) -> [u8; 32] {
    let mut salt = [0u8; 64];
    salt[..32].copy_from_slice(client);
    salt[32..].copy_from_slice(server);
    crypto::derive(shared, &salt, b"comet-sync session v1")
}

pub struct Channel {
    stream: TcpStream,
    out: Seal,
    inn: Seal,
}

impl Channel {
    /// The side that connected.
    pub fn client(stream: TcpStream, session: &[u8; 32]) -> Channel {
        Channel { stream, out: Seal::new(session, b"client"), inn: Seal::new(session, b"server") }
    }

    /// The side that answered.
    pub fn server(stream: TcpStream, session: &[u8; 32]) -> Channel {
        Channel { stream, out: Seal::new(session, b"server"), inn: Seal::new(session, b"client") }
    }

    /// How long to wait for the other side's next message from now on.
    pub fn patience(&self, wait: std::time::Duration) {
        let _ = self.stream.set_read_timeout(Some(wait));
    }

    pub fn send(&mut self, head: &Value, data: &[u8]) -> Result<(), String> {
        let head = serde_json::to_vec(head).map_err(|error| error.to_string())?;
        if head.len() + data.len() + 4 > MAX_FRAME { return Err("That is too much to send at once.".into()); }
        let mut plain = Vec::with_capacity(4 + head.len() + data.len());
        plain.extend_from_slice(&(head.len() as u32).to_be_bytes());
        plain.extend_from_slice(&head);
        plain.extend_from_slice(data);
        let sealed = self.out.seal(&plain)?;
        write_frame(&mut self.stream, &sealed)
    }

    pub fn recv(&mut self) -> Result<(Value, Vec<u8>), String> {
        let sealed = read_frame(&mut self.stream, MAX_FRAME + 64)?;
        let plain = self.inn.open(&sealed)?;
        if plain.len() < 4 { return Err("The other computer sent something that can't be read.".into()); }
        let length = u32::from_be_bytes([plain[0], plain[1], plain[2], plain[3]]) as usize;
        if plain.len() - 4 < length { return Err("The other computer sent something that can't be read.".into()); }
        let head: Value = serde_json::from_slice(&plain[4..4 + length]).map_err(|_| "The other computer sent something that can't be read.".to_string())?;
        Ok((head, plain[4 + length..].to_vec()))
    }

    /// One question, one answer.
    pub fn ask(&mut self, head: &Value, data: &[u8]) -> Result<(Value, Vec<u8>), String> {
        self.send(head, data)?;
        self.recv()
    }

    pub fn refuse(&mut self, reason: &str) -> Result<(), String> {
        self.send(&json!({ "ok": false, "reason": reason }), &[])
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn frames_carry_their_length_and_refuse_too_much() {
        let mut wire = Vec::new();
        write_frame(&mut wire, b"hello").unwrap();
        write_frame(&mut wire, b"").unwrap();
        assert_eq!(&wire[..4], &[0, 0, 0, 5]);
        let mut reader = &wire[..];
        assert_eq!(read_frame(&mut reader, 16).unwrap(), b"hello");
        assert_eq!(read_frame(&mut reader, 16).unwrap(), b"");
        assert!(read_frame(&mut reader, 16).is_err());
        let mut large = &wire[..];
        assert!(read_frame(&mut large, 4).is_err());
    }

    #[test]
    fn a_channel_carries_heads_and_bytes_both_ways() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let session = session_key(&[3u8; 32], &[1u8; 32], &[2u8; 32]);
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut channel = Channel::server(stream, &session);
            let (head, data) = channel.recv().unwrap();
            assert_eq!(head["op"], "echo");
            channel.send(&json!({ "ok": true, "size": data.len() }), &data).unwrap();
            // a second question, answered with a refusal
            channel.recv().unwrap();
            channel.refuse("busy").unwrap();
        });
        let mut channel = Channel::client(TcpStream::connect(address).unwrap(), &session);
        let bytes: Vec<u8> = (0..70_000u32).map(|n| (n % 251) as u8).collect();
        let (head, data) = channel.ask(&json!({ "op": "echo" }), &bytes).unwrap();
        assert_eq!(head["ok"], true);
        assert_eq!(head["size"], 70_000);
        assert_eq!(data, bytes);
        let (head, _) = channel.ask(&json!({ "op": "again" }), &[]).unwrap();
        assert_eq!(head["ok"], false);
        assert_eq!(head["reason"], "busy");
        server.join().unwrap();
    }

    #[test]
    fn two_sides_with_different_keys_cannot_read_each_other() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut channel = Channel::server(stream, &[9u8; 32]);
            assert!(channel.recv().is_err());
        });
        let mut channel = Channel::client(TcpStream::connect(address).unwrap(), &[8u8; 32]);
        channel.send(&json!({ "op": "pair" }), &[]).unwrap();
        server.join().unwrap();
    }

    #[test]
    fn every_connection_gets_its_own_key() {
        let shared = [5u8; 32];
        assert_ne!(session_key(&shared, &[1u8; 32], &[2u8; 32]), session_key(&shared, &[1u8; 32], &[3u8; 32]));
        assert_ne!(session_key(&shared, &[1u8; 32], &[2u8; 32]), session_key(&shared, &[2u8; 32], &[1u8; 32]));
        assert_ne!(session_key(&shared, &[1u8; 32], &[2u8; 32]), session_key(&[6u8; 32], &[1u8; 32], &[2u8; 32]));
    }
}
