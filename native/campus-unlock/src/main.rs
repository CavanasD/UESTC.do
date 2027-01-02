#[cfg(windows)]
mod hello;

fn main() -> std::process::ExitCode {
    #[cfg(windows)]
    if let Ok(code) = hello::run() {
        return code.into();
    }
    std::process::ExitCode::FAILURE
}
