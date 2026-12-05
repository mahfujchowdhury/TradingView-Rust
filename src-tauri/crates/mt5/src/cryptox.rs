//! AES-256-CBC (zero IV, PKCS#7) and the XOR chain cipher of the MT5
//! WebSocket protocol.

use aes::cipher::generic_array::GenericArray;
use aes::cipher::{BlockDecrypt, BlockEncrypt, KeyInit};
use aes::Aes256;

use crate::errors::{Error, Result};

/// Protects the authentication handshake (command 0).
pub const STATIC_KEY: [u8; 32] = [
    0x02, 0xde, 0x02, 0xa1, 0xa6, 0x5c, 0xc7, 0x94, 0x68, 0x4f, 0xcb, 0xea, 0x1e, 0xcb, 0x0f, 0xd7,
    0x4a, 0xe6, 0x57, 0xe4, 0x36, 0x62, 0xc1, 0x1e, 0xee, 0x88, 0x5d, 0x2f, 0xd6, 0x4f, 0x49, 0x64,
];

const XOR_KEY: [u8; 16] = [65, 182, 127, 88, 56, 12, 240, 45, 123, 57, 8, 254, 33, 187, 65, 88];

#[derive(Debug, PartialEq, Eq)]
pub struct InvalidPadding;

/// AES-256-CBC with a zero IV and PKCS#7 padding.
pub fn aes_encrypt(key: &[u8], plaintext: &[u8]) -> Result<Vec<u8>> {
    let cipher = Aes256::new_from_slice(key).map_err(|_| Error::Protocol("AES key must be 32 bytes".into()))?;
    let pad = 16 - plaintext.len() % 16;
    let mut padded = plaintext.to_vec();
    padded.extend(std::iter::repeat(pad as u8).take(pad));
    let mut prev = [0u8; 16];
    let mut out = Vec::with_capacity(padded.len());
    for chunk in padded.chunks(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        for i in 0..16 {
            block[i] ^= prev[i];
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        prev.copy_from_slice(&block);
    }
    Ok(out)
}

/// Decrypts a payload produced by [`aes_encrypt`]. If the padding is not
/// valid the plaintext is returned with [`InvalidPadding`], as the
/// reference implementation does.
pub fn aes_decrypt(key: &[u8], ciphertext: &[u8]) -> Result<(Vec<u8>, Option<InvalidPadding>)> {
    if ciphertext.is_empty() || ciphertext.len() % 16 != 0 {
        return Err(Error::Protocol("AES ciphertext is not a multiple of 16 bytes".into()));
    }
    let cipher = Aes256::new_from_slice(key).map_err(|_| Error::Protocol("AES key must be 32 bytes".into()))?;
    let mut prev = [0u8; 16];
    let mut out = Vec::with_capacity(ciphertext.len());
    for chunk in ciphertext.chunks(16) {
        let encrypted = chunk.to_vec();
        let mut block = GenericArray::clone_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        for i in 0..16 {
            out.push(block[i] ^ prev[i]);
        }
        prev.copy_from_slice(&encrypted);
    }
    let pad = *out.last().unwrap_or(&0) as usize;
    if pad < 1 || pad > 16 || out.len() < pad {
        return Ok((out, Some(InvalidPadding)));
    }
    if out[out.len() - pad..].iter().any(|b| *b as usize != pad) {
        return Ok((out, Some(InvalidPadding)));
    }
    out.truncate(out.len() - pad);
    Ok((out, None))
}

/// XOR chain cipher used by command payloads.
pub fn xor_encrypt(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut prev = 0u8;
    for (i, b) in data.iter().enumerate() {
        let v = b ^ (prev.wrapping_add(XOR_KEY[i & 0xF]));
        out.push(v);
        prev = *b;
    }
    out
}

/// Reverses [`xor_encrypt`].
pub fn xor_decrypt(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut prev = 0u8;
    for (i, b) in data.iter().enumerate() {
        let v = b ^ (prev.wrapping_add(XOR_KEY[i & 0xF]));
        out.push(v);
        prev = v;
    }
    out
}

/// Block form of the XOR chain cipher, used by servers.dat records.
pub fn xor_encrypt_block(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut prev = 0u8;
    for (i, b) in data.iter().enumerate() {
        let v = b ^ (prev.wrapping_add(XOR_KEY[i & 0xF]));
        out.push(v);
        prev = v;
    }
    out
}

/// Reverses [`xor_encrypt_block`].
pub fn xor_decrypt_block(data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut prev = 0u8;
    for (i, b) in data.iter().enumerate() {
        let v = b ^ (prev.wrapping_add(XOR_KEY[i & 0xF]));
        out.push(v);
        prev = *b;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes_round_trip() {
        let key = [7u8; 32];
        let plain = b"hello meta trader 5";
        let encrypted = aes_encrypt(&key, plain).unwrap();
        assert_eq!(encrypted.len() % 16, 0);
        let (decrypted, bad) = aes_decrypt(&key, &encrypted).unwrap();
        assert!(bad.is_none());
        assert_eq!(decrypted, plain);
    }

    #[test]
    fn xor_round_trip() {
        let data = b"the quick brown fox";
        assert_eq!(xor_decrypt(&xor_encrypt(data)), data);
        assert_eq!(xor_decrypt_block(&xor_encrypt_block(data)), data);
    }
}
