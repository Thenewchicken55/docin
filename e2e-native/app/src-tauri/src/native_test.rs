use tauri::{Builder, Runtime};

pub fn add_driver<R: Runtime>(builder: Builder<R>) -> Builder<R> {
  builder.plugin(tauri_plugin_wdio_webdriver::init()).plugin(
    tauri::plugin::Builder::<R>::new("native-test-lifecycle")
      .on_event(|_, event| {
        if let tauri::RunEvent::ExitRequested {
          code: None, api, ..
        } = event
        {
          // Let WebDriver acknowledge WebView destruction before its service stops the process.
          api.prevent_exit();
        }
      })
      .build(),
  )
}
