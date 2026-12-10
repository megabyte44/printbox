#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

use dioxus::desktop::{Config, LogicalSize, WindowBuilder, WindowCloseBehaviour};

fn main() {
    let window = WindowBuilder::new()
        .with_title(printbox::config::APP_NAME)
        .with_window_icon(printbox::brand::window_icon())
        .with_inner_size(LogicalSize::new(1280.0, 800.0))
        .with_min_inner_size(LogicalSize::new(1100.0, 700.0));
    let cfg = Config::new()
        .with_window(window)
        .with_menu(None)
        .with_close_behaviour(WindowCloseBehaviour::WindowCloses);
    dioxus::LaunchBuilder::desktop()
        .with_cfg(cfg)
        .launch(printbox::ui::app);
}
