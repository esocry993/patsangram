use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};
use zeroize::{Zeroize, Zeroizing};

#[derive(Serialize, Deserialize)]
pub struct Session {
    pub api_id: i32,
    pub api_hash: String,
    pub key: String,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.api_hash.zeroize();
        self.key.zeroize();
    }
}

#[cfg(not(windows))]
#[path = "vault.rs"]
pub mod vault;
#[cfg(not(windows))]
pub(crate) use vault::protect;

#[cfg(windows)]
const FILE: &str = "session.dpapi";
#[cfg(not(windows))]
const FILE: &str = "session.sealed";

#[cfg(windows)]
pub(crate) fn protect(bytes: &mut [u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>, ()> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| ())?,
        pbData: bytes.as_mut_ptr(),
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: null_mut(),
    };
    // Both DPAPI functions allocate their output with LocalAlloc.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 {
            return Err(());
        }
        let raw = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let copy = Zeroizing::new(raw.to_vec());
        raw.zeroize();
        LocalFree(out.pbData.cast());
        Ok(copy)
    }
}

impl Session {
    pub fn new() -> Result<Self, ()> {
        let mut raw = Zeroizing::new([0u8; 32]);
        getrandom::fill(raw.as_mut()).map_err(|_| ())?;
        Ok(Self {
            api_id: 0,
            api_hash: String::new(),
            key: STANDARD.encode(raw.as_slice()),
        })
    }

    pub fn load(dir: &Path) -> Result<Self, ()> {
        let file = dir.join(FILE);
        if !file.try_exists().map_err(|_| ())? {
            if dir.join("td").try_exists().map_err(|_| ())? {
                return Err(());
            }
            return Self::new();
        }
        let mut bytes = fs::read(file).map_err(|_| ())?;
        let clear = protect(&mut bytes, false)?;
        serde_json::from_slice(&clear).map_err(|_| ())
    }

    pub fn save(&self, dir: &Path) -> Result<(), ()> {
        let mut clear = Zeroizing::new(serde_json::to_vec(self).map_err(|_| ())?);
        let encrypted = protect(&mut clear, true)?;
        fs::create_dir_all(dir).map_err(|_| ())?;
        let tmp = dir.join(format!("{FILE}.tmp"));
        fs::write(&tmp, &*encrypted).map_err(|_| ())?;
        fs::rename(tmp, dir.join(FILE)).map_err(|_| ())
    }
}

#[test]
fn sealed_roundtrip() {
    let mut plaintext = b"rustgram-session".to_vec();
    let mut sealed = protect(&mut plaintext, true).unwrap();
    assert_ne!(*sealed, plaintext);
    assert_eq!(*protect(&mut sealed, false).unwrap(), plaintext);
    sealed.truncate(5);
    assert!(protect(&mut sealed, false).is_err());
    assert_ne!(Session::new().unwrap().key, Session::new().unwrap().key);
}
