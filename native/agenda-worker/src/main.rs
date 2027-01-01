use std::io::{self, BufRead, Read, Write};
const MAX: u64 = 16 * 1024 * 1024;

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut line = Vec::new();
    loop {
        line.clear();
        let bytes = input.by_ref().take(MAX + 1).read_until(b'\n', &mut line)?;
        if bytes == 0 || bytes as u64 > MAX {
            return Ok(());
        }
        let result = serde_json::from_slice(&line)
            .ok()
            .and_then(|req| agenda_core::run(req).ok());
        serde_json::to_writer(&mut output, &result)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
}
