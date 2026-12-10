//! New-order chime: a soft two-tone "ding-dong" synthesised in code (no asset files).
//! Never fatal: any audio failure is silently ignored.
//! Audio output is only compiled on Windows/macOS (Linux dev builds avoid the ALSA dev dependency).

pub const SAMPLE_RATE: u32 = 44_100;

/// One decaying sine note with a short attack, plus a quiet octave overtone for warmth.
fn note(freq: f32, secs: f32, gain: f32) -> Vec<f32> {
    let n = (secs * SAMPLE_RATE as f32) as usize;
    let attack = (0.012 * SAMPLE_RATE as f32).max(1.0);
    (0..n)
        .map(|i| {
            let t = i as f32 / SAMPLE_RATE as f32;
            let env = (i as f32 / attack).min(1.0) * (-4.5 * t / secs).exp();
            let tone = (std::f32::consts::TAU * freq * t).sin()
                + 0.25 * (std::f32::consts::TAU * freq * 2.0 * t).sin();
            tone * env * gain
        })
        .collect()
}

/// E5 then A5 (a rising fourth), about 0.75 s in total, mono.
pub fn chime_samples() -> Vec<f32> {
    let mut out = note(659.25, 0.28, 0.22);
    let second = note(880.0, 0.5, 0.22);
    out.extend(std::iter::repeat_n(
        0.0,
        (0.03 * SAMPLE_RATE as f32) as usize,
    ));
    out.extend(second);
    out
}

#[cfg(any(windows, target_os = "macos"))]
pub fn chime() {
    std::thread::spawn(|| {
        let Ok((_stream, handle)) = rodio::OutputStream::try_default() else {
            return;
        };
        let Ok(sink) = rodio::Sink::try_new(&handle) else {
            return;
        };
        sink.append(rodio::buffer::SamplesBuffer::new(
            1,
            SAMPLE_RATE,
            chime_samples(),
        ));
        sink.sleep_until_end();
    });
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn chime() {
    // Terminal bell as a best-effort dev fallback.
    use std::io::Write;
    let _ = std::io::stderr().write_all(b"\x07");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chime_is_short_quiet_and_clean() {
        let s = chime_samples();
        let secs = s.len() as f32 / SAMPLE_RATE as f32;
        assert!((0.6..1.0).contains(&secs), "{secs}");
        let peak = s.iter().fold(0.0_f32, |m, x| m.max(x.abs()));
        assert!(peak > 0.1 && peak < 0.5, "peak {peak}");
        // starts and ends silent (no clicks)
        assert!(s[0].abs() < 0.01);
        assert!(s[s.len() - 1].abs() < 0.02);
    }
}
