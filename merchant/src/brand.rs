//! Brand assets: the Printbox mark (inline SVG) and the window/app icon.

use dioxus::desktop::tao::window::Icon;

/// Logo mark, 64x64 viewBox. Same geometry as `assets/icon.png`.
pub const MARK_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#4F46E5"/><rect x="19" y="9" width="26" height="30" rx="3" fill="#fff"/><rect x="24" y="15.75" width="16" height="2.5" rx="1.25" fill="#C7D2FE"/><rect x="24" y="21.75" width="16" height="2.5" rx="1.25" fill="#C7D2FE"/><rect x="12" y="32" width="40" height="22" rx="6" fill="#3730A3"/><rect x="12" y="32" width="40" height="4" rx="2" fill="#4338CA"/></svg>"##;

const ICON_PNG: &[u8] = include_bytes!("../assets/icon.png");

/// Decode a PNG into straight RGBA8 (width, height, bytes).
pub fn decode_rgba(png_bytes: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    let mut decoder = png::Decoder::new(png_bytes);
    decoder.set_transformations(png::Transformations::EXPAND);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::Rgb => buf
            .as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        _ => return None,
    };
    Some((info.width, info.height, rgba))
}

pub fn window_icon() -> Option<Icon> {
    let (w, h, rgba) = decode_rgba(ICON_PNG)?;
    Icon::from_rgba(rgba, w, h).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn icon_decodes_to_rgba() {
        let (w, h, rgba) = decode_rgba(ICON_PNG).expect("decodes");
        assert_eq!((w, h), (256, 256));
        assert_eq!(rgba.len(), 256 * 256 * 4);
        // corner is transparent (rounded square), centre is opaque
        assert_eq!(rgba[3], 0);
        let c = ((128 * 256 + 128) * 4 + 3) as usize;
        assert_eq!(rgba[c], 255);
        assert!(window_icon().is_some());
    }

    #[test]
    fn mark_is_svg() {
        assert!(MARK_SVG.starts_with("<svg") && MARK_SVG.ends_with("</svg>"));
    }
}
