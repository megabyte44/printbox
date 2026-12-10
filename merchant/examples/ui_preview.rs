//! Dev-only: render every app screen with fixture data to `<out_dir>/<scenario>.html`.
//! `cargo run --example ui_preview --features preview -- <out_dir>` (see `just ui-shots`).

fn main() {
    // Keep the journal/config readers away from the real data folder.
    std::env::set_var("PRINTBOX_NO_LOG", "1");
    let out = std::env::args().nth(1).unwrap_or_else(|| {
        eprintln!("usage: ui_preview <out_dir>");
        std::process::exit(2);
    });
    std::fs::create_dir_all(&out).expect("create out dir");
    for (name, sc) in printbox::ui::preview::scenarios() {
        let html = printbox::ui::preview::render_html(&sc);
        let path = std::path::Path::new(&out).join(format!("{name}.html"));
        std::fs::write(&path, html).expect("write html");
        println!("{}", path.display());
    }
}
