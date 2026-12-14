use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    saved: bool,
    environment: bool,
    persistent: bool,
}

fn ensure_main(window: &tauri::Window) -> Result<(), &'static str> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("仅允许主窗口管理 Fish Audio 密钥")
    }
}

fn environment_key() -> Option<String> {
    std::env::var("FISH_API_KEY")
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn valid_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 1024 && key.bytes().all(|c| c.is_ascii_graphic())
}

pub fn get() -> Result<String, &'static str> {
    storage::read()?
        .or_else(environment_key)
        .filter(|k| valid_key(k))
        .ok_or("请在设置中配置 Fish Audio API Key")
}

#[tauri::command]
pub fn fish_key_status(window: tauri::Window) -> Result<KeyStatus, &'static str> {
    ensure_main(&window)?;
    Ok(KeyStatus {
        saved: storage::read()?.is_some(),
        environment: environment_key().is_some_and(|k| valid_key(&k)),
        persistent: cfg!(windows),
    })
}

#[tauri::command]
pub fn set_fish_key(window: tauri::Window, key: Option<String>) -> Result<KeyStatus, &'static str> {
    ensure_main(&window)?;
    let key = key.as_deref().map(str::trim);
    if key.is_some_and(|k| !valid_key(k)) {
        return Err("请只填写 API Key，不要加 Bearer 前缀");
    }
    storage::write(key)?;
    fish_key_status(window)
}

// Only Rust reads the secret. Never serialize it with the room configuration.
#[cfg(windows)]
mod storage {
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
    use windows_sys::Win32::Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
    };

    fn target() -> Vec<u16> {
        "Bili Live Hime TTS/Fish Audio\0".encode_utf16().collect()
    }

    pub fn read() -> Result<Option<String>, &'static str> {
        let name = target();
        let mut ptr = std::ptr::null_mut();
        // SAFETY: name is NUL-terminated. A successful read owns one CredFree allocation.
        unsafe {
            if CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &mut ptr) == 0 {
                return if GetLastError() == ERROR_NOT_FOUND {
                    Ok(None)
                } else {
                    Err("无法读取 Windows 凭据管理器")
                };
            }
            let credential = &*ptr;
            let data = if credential.CredentialBlob.is_null() || credential.CredentialBlobSize == 0
            {
                None
            } else {
                let bytes = std::slice::from_raw_parts(
                    credential.CredentialBlob,
                    credential.CredentialBlobSize as usize,
                );
                std::str::from_utf8(bytes).ok().map(str::to_owned)
            };
            CredFree(ptr.cast());
            Ok(data)
        }
    }

    pub fn write(key: Option<&str>) -> Result<(), &'static str> {
        let mut name = target();
        if let Some(key) = key {
            let mut bytes = key.as_bytes().to_vec();
            let mut username: Vec<u16> = "Fish Audio\0".encode_utf16().collect();
            let entry = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: name.as_mut_ptr(),
                UserName: username.as_mut_ptr(),
                CredentialBlob: bytes.as_mut_ptr(),
                CredentialBlobSize: bytes.len() as u32,
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                ..Default::default()
            };
            // SAFETY: the three backing buffers live until CredWriteW returns.
            if unsafe { CredWriteW(&entry, 0) } == 0 {
                return Err("无法将密钥保存到 Windows 凭据管理器");
            }
        } else {
            // SAFETY: name is NUL-terminated and lives through the call.
            unsafe {
                if CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) == 0
                    && GetLastError() != ERROR_NOT_FOUND
                {
                    return Err("无法删除 Fish Audio 密钥");
                }
            }
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod storage {
    use std::sync::Mutex;
    static KEY: Mutex<Option<String>> = Mutex::new(None);
    pub fn read() -> Result<Option<String>, &'static str> {
        Ok(KEY.lock().map_err(|_| "无法读取密钥")?.clone())
    }
    pub fn write(key: Option<&str>) -> Result<(), &'static str> {
        *KEY.lock().map_err(|_| "无法设置密钥")? = key.map(str::to_owned);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reject_invalid_credentials() {
        assert!(super::valid_key("demo-key"));
        for bad in ["", "Bearer demo-key", "demo\r\nX-Test: a", "a b"] {
            assert!(!super::valid_key(bad));
        }
    }
}
