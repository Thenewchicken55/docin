use tauri::{Builder, Runtime};

pub fn add_driver<R: Runtime>(builder: Builder<R>) -> Builder<R> {
  builder.plugin(tauri_plugin_wdio_webdriver::init())
}
