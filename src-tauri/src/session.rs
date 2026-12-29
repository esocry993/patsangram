use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::Path,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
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

pub(crate) fn dpapi(bytes: &mut [u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>, ()> {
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

// The program itself, as it is registered at Telegram: see build.rs.
pub fn program() -> Option<(i32, &'static str)> {
    Some((
        option_env!("APP_API_ID")?.parse().ok()?,
        option_env!("APP_API_HASH")?,
    ))
}

impl Session {
    // True when the session was made for another program and now belongs to this one.
    pub fn adopt(&mut self, program: Option<(i32, &str)>) -> bool {
        match program {
            Some((id, hash)) if self.api_id != id || self.api_hash != hash => {
                self.api_id = id;
                self.api_hash = hash.into();
                true
            }
            _ => false,
        }
    }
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
        let file = dir.join("session.dpapi");
        if !file.try_exists().map_err(|_| ())? {
            if dir.join("td").try_exists().map_err(|_| ())? {
                return Err(());
            }
            return Self::new();
        }
        let mut bytes = fs::read(file).map_err(|_| ())?;
        let clear = dpapi(&mut bytes, false)?;
        serde_json::from_slice(&clear).map_err(|_| ())
    }

    pub fn save(&self, dir: &Path) -> Result<(), ()> {
        let mut clear = Zeroizing::new(serde_json::to_vec(self).map_err(|_| ())?);
        let encrypted = dpapi(&mut clear, true)?;
        fs::create_dir_all(dir).map_err(|_| ())?;
        let tmp = dir.join("session.dpapi.tmp");
        fs::write(&tmp, &*encrypted).map_err(|_| ())?;
        fs::rename(tmp, dir.join("session.dpapi")).map_err(|_| ())
    }
}

#[test]
fn a_session_belongs_to_the_program() {
    let hash = "0a".repeat(16);
    let mut s = Session::new().unwrap();
    // A build without the numbers changes nothing.
    assert!(!s.adopt(None) && s.api_id == 0);
    assert!(s.adopt(Some((7, &hash))) && !s.adopt(Some((7, &hash))));
    let key = s.key.clone();
    let dir = tempfile::tempdir().unwrap();
    s.save(dir.path()).unwrap();
    let mut s = Session::load(dir.path()).unwrap();
    assert_eq!((s.api_id, &s.api_hash, &s.key), (7, &hash, &key));
    // What somebody has typed in an earlier version gives way, the key of the data stays.
    assert!(s.adopt(Some((8, &hash))) && s.api_id == 8 && s.key == key);
}
#[test]
fn windows_roundtrip() {
    let mut plaintext = b"potsangram-session".to_vec();
    let mut sealed = dpapi(&mut plaintext, true).unwrap();
    assert_ne!(*sealed, plaintext);
    assert_eq!(*dpapi(&mut sealed, false).unwrap(), plaintext);
    sealed.truncate(5);
    assert!(dpapi(&mut sealed, false).is_err());
    assert_ne!(Session::new().unwrap().key, Session::new().unwrap().key);
}
