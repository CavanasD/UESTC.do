use std::error::Error;
use std::io::{self, Read, Write};
use windows::{
    Security::Credentials::UI::{
        UserConsentVerificationResult, UserConsentVerifier, UserConsentVerifierAvailability,
    },
    Win32::{
        Foundation::{HLOCAL, HWND, LocalFree},
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
        System::WinRT::{
            IUserConsentVerifierInterop, RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize,
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, IsWindowVisible},
    },
    core::{HSTRING, PCWSTR, factory},
};
use windows_future::IAsyncOperation;
use zeroize::{Zeroize, Zeroizing};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const MAX_INPUT: usize = 32 + 16_384;

pub fn run() -> Result<u8> {
    unsafe { RoInitialize(RO_INIT_MULTITHREADED)? };
    let outcome = process();
    unsafe { RoUninitialize() };
    outcome
}

fn process() -> Result<u8> {
    let mut args = std::env::args().skip(1);
    let op = args.next().ok_or("operation")?;
    let verifier = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()?;
    if UserConsentVerifier::CheckAvailabilityAsync()?.join()?
        != UserConsentVerifierAvailability::Available
    {
        return Err("unavailable".into());
    }
    if op == "check" {
        return Ok(0);
    }
    let (recover, reason) = match op.as_str() {
        "enable" => (false, "为 UESTC.do 密码库开启 Windows Hello"),
        "unlock" => (true, "解锁 UESTC.do 密码库"),
        "fill" => (true, "在 UESTC.do 中填充本次登录信息"),
        // Only protects a fresh key after the user entered their master password.
        "prepare" => (false, ""),
        _ => return Err("operation".into()),
    };
    let handle = usize::from_str_radix(&args.next().ok_or("window")?, 16)?;
    let pid = args.next().ok_or("owner")?.parse::<u32>()?;
    let owner = HWND(handle as *mut _);
    let mut input = Zeroizing::new(Vec::with_capacity(MAX_INPUT + 1));
    io::stdin()
        .take((MAX_INPUT + 1) as u64)
        .read_to_end(&mut input)?;
    if input.len() > MAX_INPUT || (recover && input.len() <= 64) || (!recover && input.len() != 64)
    {
        return Err("size".into());
    }
    let mut actual_pid = 0;
    unsafe {
        if GetWindowThreadProcessId(owner, Some(&mut actual_pid)) == 0
            || actual_pid != pid
            || !IsWindowVisible(owner).as_bool()
            || GetForegroundWindow() != owner
        {
            return Err("inactive".into());
        }
    }
    if !reason.is_empty() {
        let request: IAsyncOperation<UserConsentVerificationResult> =
            unsafe { verifier.RequestVerificationForWindowAsync(owner, &HSTRING::from(reason))? };
        if request.join()? != UserConsentVerificationResult::Verified {
            return Ok(2);
        }
    }
    let (entropy, data) = input.split_at_mut(32);
    protect_or_recover(recover, entropy, data)?;
    Ok(0)
}

fn blob(data: &mut [u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_mut_ptr(),
    }
}

// The parent keeps the protected blob and its per-session entropy in memory
// only. Neither is part of the vault database or any renderer message.
fn protect_or_recover(recover: bool, scope: &mut [u8], payload: &mut [u8]) -> Result<()> {
    let data = blob(payload);
    let entropy = blob(scope);
    let mut out = CRYPT_INTEGER_BLOB::default();
    let flags = CRYPTPROTECT_UI_FORBIDDEN;
    unsafe {
        if recover {
            CryptUnprotectData(&data, None, Some(&entropy), None, None, flags, &mut out)?;
        } else {
            CryptProtectData(
                &data,
                PCWSTR::null(),
                Some(&entropy),
                None,
                None,
                flags,
                &mut out,
            )?;
        }
        if out.pbData.is_null() {
            return Err("output".into());
        }
        let bytes = std::slice::from_raw_parts_mut(out.pbData, out.cbData as usize);
        let valid = if recover {
            bytes.len() == 32
        } else {
            (33..=16_384).contains(&bytes.len())
        };
        let result = if valid {
            io::stdout().lock().write_all(bytes)
        } else {
            Err(io::ErrorKind::InvalidData.into())
        };
        bytes.zeroize();
        let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        result?;
    }
    Ok(())
}
