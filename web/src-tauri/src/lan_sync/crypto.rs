//! What keeps the network sync private: AES-256 in counter mode, with an
//! HMAC-SHA-256 over everything that was sent (encrypt, then authenticate).
//! Keys come from the pairing code through PBKDF2 and HKDF. Each direction of
//! a connection has its own keys and counts its messages, so a message cannot
//! be replayed, reordered or sent back to the computer that wrote it.

use aes::Aes256;
use aes::cipher::{BlockEncrypt, KeyInit};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

const IV: usize = 16;
const TAG: usize = 32;

pub fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| "This computer could not make the random numbers that keep the sync private.".to_string())?;
    Ok(bytes)
}

pub fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        text.push(DIGITS[(byte >> 4) as usize] as char);
        text.push(DIGITS[(byte & 15) as usize] as char);
    }
    text
}

pub fn unhex(text: &str) -> Option<Vec<u8>> {
    let bytes = text.as_bytes();
    if bytes.len() % 2 != 0 { return None; }
    let digit = |byte: u8| match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        _ => None,
    };
    let mut out = Vec::with_capacity(bytes.len() / 2);
    for pair in bytes.chunks(2) {
        out.push(digit(pair[0])? << 4 | digit(pair[1])?);
    }
    Some(out)
}

/// Exactly 32 bytes written as 64 hex digits.
pub fn unhex32(text: &str) -> Option<[u8; 32]> {
    let bytes = unhex(text)?;
    let mut out = [0u8; 32];
    if bytes.len() != out.len() { return None; }
    out.copy_from_slice(&bytes);
    Some(out)
}

/// HKDF-SHA-256: one 32-byte key out of another, for one named purpose.
pub fn derive(key: &[u8], salt: &[u8], purpose: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    Hkdf::<Sha256>::new(Some(salt), key).expand(purpose, &mut out).expect("32 bytes is a length HKDF can give");
    out
}

/// PBKDF2-HMAC-SHA-256, 32 bytes: slows down anyone guessing a pairing code.
pub fn pbkdf2(password: &[u8], salt: &[u8], rounds: u32) -> [u8; 32] {
    let keyed = <HmacSha256 as Mac>::new_from_slice(password).expect("HMAC takes a key of any length");
    let mut mac = keyed.clone();
    mac.update(salt);
    mac.update(&1u32.to_be_bytes());
    let mut block: [u8; 32] = mac.finalize().into_bytes().into();
    let mut out = block;
    for _ in 1..rounds.max(1) {
        let mut mac = keyed.clone();
        mac.update(&block);
        block = mac.finalize().into_bytes().into();
        for (sum, byte) in out.iter_mut().zip(block.iter()) { *sum ^= byte; }
    }
    out
}

/// One direction of a connection.
pub struct Seal {
    cipher: Aes256,
    mac: HmacSha256,
    count: u64,
}

impl Seal {
    pub fn new(key: &[u8; 32], direction: &[u8]) -> Seal {
        Seal::raw(&derive(key, direction, b"comet-sync cipher"), &derive(key, direction, b"comet-sync mac"))
    }

    fn raw(cipher: &[u8; 32], mac: &[u8; 32]) -> Seal {
        Seal {
            cipher: <Aes256 as KeyInit>::new_from_slice(cipher).expect("an AES-256 key is 32 bytes"),
            mac: <HmacSha256 as Mac>::new_from_slice(mac).expect("HMAC takes a key of any length"),
            count: 0,
        }
    }

    /// Counter mode: the same call hides and reveals.
    fn stream(&self, iv: &[u8; IV], data: &mut [u8]) {
        let mut counter = u128::from_be_bytes(*iv);
        for chunk in data.chunks_mut(16) {
            let mut block = aes::Block::clone_from_slice(&counter.to_be_bytes());
            self.cipher.encrypt_block(&mut block);
            for (byte, key) in chunk.iter_mut().zip(block.iter()) { *byte ^= key; }
            counter = counter.wrapping_add(1);
        }
    }

    fn tag(&self, body: &[u8]) -> HmacSha256 {
        let mut mac = self.mac.clone();
        mac.update(&self.count.to_be_bytes());
        mac.update(body);
        mac
    }

    pub fn seal(&mut self, plain: &[u8]) -> Result<Vec<u8>, String> {
        let iv: [u8; IV] = random()?;
        let mut out = Vec::with_capacity(IV + plain.len() + TAG);
        out.extend_from_slice(&iv);
        out.extend_from_slice(plain);
        self.stream(&iv, &mut out[IV..]);
        let tag = self.tag(&out).finalize().into_bytes();
        out.extend_from_slice(&tag);
        self.count += 1;
        Ok(out)
    }

    /// Fails when the message was not written with this key, was changed on
    /// the way, or is not the next one in order.
    pub fn open(&mut self, sealed: &[u8]) -> Result<Vec<u8>, String> {
        if sealed.len() < IV + TAG { return Err("The other computer sent something that can't be read.".into()); }
        let (body, tag) = sealed.split_at(sealed.len() - TAG);
        self.tag(body).verify_slice(tag).map_err(|_| "The other computer sent something that can't be read.".to_string())?;
        let mut iv = [0u8; IV];
        iv.copy_from_slice(&body[..IV]);
        let mut plain = body[IV..].to_vec();
        self.stream(&iv, &mut plain);
        self.count += 1;
        Ok(plain)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_goes_both_ways() {
        assert_eq!(hex(&[0, 1, 0xab, 0xff]), "0001abff");
        assert_eq!(unhex("0001abff"), Some(vec![0, 1, 0xab, 0xff]));
        assert_eq!(unhex("0g"), None);
        assert_eq!(unhex("abc"), None);
        assert_eq!(unhex("AB"), None);
        assert!(unhex32(&"ab".repeat(32)).is_some());
        assert!(unhex32(&"ab".repeat(31)).is_none());
    }

    // Published answers: PBKDF2-HMAC-SHA-256 for "password" / "salt".
    #[test]
    fn pbkdf2_matches_the_published_answers() {
        assert_eq!(hex(&pbkdf2(b"password", b"salt", 1)), "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b");
        assert_eq!(hex(&pbkdf2(b"password", b"salt", 4096)), "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a");
    }

    // RFC 5869, test case 1 (first 32 bytes).
    #[test]
    fn hkdf_matches_the_published_answer() {
        let key = unhex("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b").unwrap();
        let salt = unhex("000102030405060708090a0b0c").unwrap();
        let purpose = unhex("f0f1f2f3f4f5f6f7f8f9").unwrap();
        assert_eq!(hex(&derive(&key, &salt, &purpose)), "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf");
    }

    // NIST SP 800-38A, F.5.5 (AES-256 counter mode), and the counter going round past its end.
    #[test]
    fn counter_mode_matches_the_published_answers() {
        let key = unhex32("603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4").unwrap();
        let seal = Seal::raw(&key, &[0u8; 32]);
        let mut iv = [0u8; 16];
        iv.copy_from_slice(&unhex("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff").unwrap());
        let mut data = unhex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c8").unwrap();
        seal.stream(&iv, &mut data);
        assert_eq!(hex(&data), "601ec313775789a5b7a7f504bbf3d228f443e3ca4d62b59aca84e990cacaf5c52b09");
        let mut zeros = [0u8; 32];
        seal.stream(&[0xff; 16], &mut zeros);
        assert_eq!(hex(&zeros), "3b3c2921c85a24de9ac606ce6d1d60cce568f68194cf76d6174d4cc04310a854");
    }

    #[test]
    fn what_is_sealed_opens_only_with_the_same_key_in_the_same_order() {
        let key = [7u8; 32];
        let mut out = Seal::new(&key, b"client");
        let mut inn = Seal::new(&key, b"client");
        let first = out.seal(b"one").unwrap();
        let second = out.seal(b"").unwrap();
        assert_ne!(&first[IV..IV + 3], b"one");
        assert_eq!(inn.open(&first).unwrap(), b"one");
        assert_eq!(inn.open(&second).unwrap(), b"");

        // the same message a second time, or out of order
        let mut again = Seal::new(&key, b"client");
        assert!(again.open(&second).is_err());
        assert_eq!(again.open(&first).unwrap(), b"one");
        assert!(again.open(&first).is_err());

        // another key, the other direction, a changed byte, a cut message
        assert!(Seal::new(&[8u8; 32], b"client").open(&first).is_err());
        assert!(Seal::new(&key, b"server").open(&first).is_err());
        let mut changed = first.clone();
        changed[IV] ^= 1;
        assert!(Seal::new(&key, b"client").open(&changed).is_err());
        assert!(Seal::new(&key, b"client").open(&first[..first.len() - 1]).is_err());
        assert!(Seal::new(&key, b"client").open(&[0u8; 10]).is_err());
    }

    #[test]
    fn the_same_text_never_looks_the_same_twice() {
        let mut a = Seal::new(&[1u8; 32], b"client");
        let mut b = Seal::new(&[1u8; 32], b"client");
        assert_ne!(a.seal(b"hello").unwrap(), b.seal(b"hello").unwrap());
    }
}
