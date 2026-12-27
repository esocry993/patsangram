// Seals the session and the saved texts where there is no DPAPI. The key is random and lives
// in the keychain of the phone, so the files are useless without this very device.
use chacha20poly1305::{
    aead::{Aead, KeyInit},
    XChaCha20Poly1305, XNonce,
};
use std::{path::PathBuf, sync::OnceLock};
use zeroize::Zeroizing;

const NONCE: usize = 24;
static HOME: OnceLock<PathBuf> = OnceLock::new();
static KEY: OnceLock<Option<Zeroizing<[u8; 32]>>> = OnceLock::new();

// Where the key may lie when the system keeps no secrets for this program.
pub fn home(dir: &std::path::Path) {
    let _ = HOME.set(dir.to_owned());
}
pub fn protect(bytes: &mut [u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>, ()> {
    let key = KEY.get_or_init(|| find().ok()).as_ref().ok_or(())?;
    let cipher = XChaCha20Poly1305::new_from_slice(&key[..]).map_err(|_| ())?;
    if encrypt {
        let mut nonce = [0; NONCE];
        getrandom::fill(&mut nonce).map_err(|_| ())?;
        let sealed = cipher
            .encrypt(XNonce::from_slice(&nonce), &*bytes)
            .map_err(|_| ())?;
        return Ok(Zeroizing::new([&nonce[..], &sealed].concat()));
    }
    let (nonce, sealed) = bytes.split_at_checked(NONCE).ok_or(())?;
    cipher
        .decrypt(XNonce::from_slice(nonce), sealed)
        .map(Zeroizing::new)
        .map_err(|_| ())
}
fn fresh() -> Result<Zeroizing<[u8; 32]>, ()> {
    let mut key = Zeroizing::new([0; 32]);
    getrandom::fill(key.as_mut()).map_err(|_| ())?;
    Ok(key)
}
fn key(bytes: Vec<u8>) -> Result<Zeroizing<[u8; 32]>, ()> {
    let bytes = Zeroizing::new(bytes);
    bytes
        .as_slice()
        .try_into()
        .map(Zeroizing::new)
        .map_err(|_| ())
}

#[cfg(test)]
fn find() -> Result<Zeroizing<[u8; 32]>, ()> {
    fresh()
}
// A program installed past the App Store sometimes has no keychain of its own. Then the key
// lies in its folder, which other programs cannot read.
#[cfg(all(not(test), target_os = "ios"))]
fn find() -> Result<Zeroizing<[u8; 32]>, ()> {
    use security_framework::passwords::{get_generic_password, set_generic_password};
    const SERVICE: &str = "dev.patsangram.app";
    const NAME: &str = "key";
    if let Ok(known) = file(false) {
        return Ok(known);
    }
    // errSecItemNotFound: the first start.
    match get_generic_password(SERVICE, NAME) {
        Ok(found) => return key(found),
        Err(e) if e.code() != -25300 => return file(true),
        Err(_) => {}
    }
    let new = fresh()?;
    match set_generic_password(SERVICE, NAME, &new[..]) {
        Ok(()) => Ok(new),
        Err(_) => file(true),
    }
}
#[cfg(all(not(test), not(target_os = "ios")))]
fn find() -> Result<Zeroizing<[u8; 32]>, ()> {
    file(true)
}
#[cfg(not(test))]
fn file(create: bool) -> Result<Zeroizing<[u8; 32]>, ()> {
    let path = HOME.get().ok_or(())?.join("key");
    if let Ok(found) = std::fs::read(&path) {
        return key(found);
    }
    if !create {
        return Err(());
    }
    let new = fresh()?;
    std::fs::create_dir_all(path.parent().ok_or(())?).map_err(|_| ())?;
    std::fs::write(&path, &new[..]).map_err(|_| ())?;
    Ok(new)
}
