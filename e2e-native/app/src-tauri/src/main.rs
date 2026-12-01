#[cfg(feature = "native-test")]
mod native_test;

fn main() {
  let builder = tauri::Builder::default();
  #[cfg(feature = "native-test")]
  let builder = native_test::add_driver(builder);

  builder
    .run(tauri::generate_context!())
    .expect("failed to run synthetic migration fixture");
}
