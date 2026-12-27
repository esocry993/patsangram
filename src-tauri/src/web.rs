// One HTTPS request with the means of the system: no library of its own for that.
pub struct Ask<'a> {
    pub method: &'a str,
    pub host: &'a str,
    // With the query.
    pub path: &'a str,
    // Lines that end with \r\n.
    pub headers: &'a str,
    pub body: &'a [u8],
    // Only from https to https.
    pub follow: bool,
}

// Gives the parts of the answer as they come and returns the status. A part that is
// answered with false ends everything.
#[cfg(windows)]
pub fn send(ask: &Ask, part: &mut dyn FnMut(&[u8]) -> bool) -> Option<u32> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut core::ffi::c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe { WinHttpCloseHandle(self.0) };
        }
    }
    let open = |h: *mut core::ffi::c_void| (!h.is_null()).then_some(Handle(h));
    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain([0]).collect() };
    let length = u32::try_from(ask.body.len()).ok()?;
    unsafe {
        let session = open(WinHttpOpen(
            wide("Patsangram").as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            null(),
            null(),
            0,
        ))?;
        WinHttpSetTimeouts(session.0, 15_000, 15_000, 30_000, 60_000);
        let connection = open(WinHttpConnect(session.0, wide(ask.host).as_ptr(), 443, 0))?;
        let request = open(WinHttpOpenRequest(
            connection.0,
            wide(ask.method).as_ptr(),
            wide(ask.path).as_ptr(),
            null(),
            null(),
            null(),
            WINHTTP_FLAG_SECURE,
        ))?;
        let redirects = if ask.follow {
            WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP
        } else {
            WINHTTP_OPTION_REDIRECT_POLICY_NEVER
        };
        let set = WinHttpSetOption(
            request.0,
            WINHTTP_OPTION_REDIRECT_POLICY,
            (&raw const redirects).cast(),
            4,
        );
        let headers = wide(ask.headers);
        if set == 0
            || WinHttpSendRequest(
                request.0,
                headers.as_ptr(),
                u32::MAX,
                ask.body.as_ptr().cast(),
                length,
                length,
                0,
            ) == 0
            || WinHttpReceiveResponse(request.0, null_mut()) == 0
        {
            return None;
        }
        let (mut status, mut size) = (0u32, 4u32);
        if WinHttpQueryHeaders(
            request.0,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            null(),
            (&raw mut status).cast(),
            &mut size,
            null_mut(),
        ) == 0
        {
            return None;
        }
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let mut read = 0;
            if WinHttpReadData(
                request.0,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut read,
            ) == 0
            {
                return None;
            }
            if read == 0 {
                return Some(status);
            }
            if !part(&buffer[..read as usize]) {
                return None;
            }
        }
    }
}
#[cfg(not(windows))]
pub fn send(ask: &Ask, part: &mut dyn FnMut(&[u8]) -> bool) -> Option<u32> {
    use std::{io::Read, time::Duration};
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(true)
        .http_status_as_error(false)
        .max_redirects(if ask.follow { 5 } else { 0 })
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(60)))
        .user_agent("Patsangram")
        .build()
        .into();
    let mut request = ureq::http::Request::builder()
        .method(ask.method)
        .uri(format!("https://{}{}", ask.host, ask.path));
    for line in ask.headers.lines().filter(|l| !l.is_empty()) {
        let (name, value) = line.split_once(':')?;
        request = request.header(name.trim(), value.trim());
    }
    let mut answer = agent.run(request.body(ask.body).ok()?).ok()?;
    let status = answer.status().as_u16().into();
    let mut reader = answer.body_mut().as_reader();
    let mut buffer = vec![0u8; 64 * 1024];
    loop {
        match reader.read(&mut buffer).ok()? {
            0 => return Some(status),
            n if !part(&buffer[..n]) => return None,
            _ => {}
        }
    }
}
