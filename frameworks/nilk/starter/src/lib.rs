use nilk::prelude::*;

#[component]
pub fn App() -> Widget {
    ui! {
        SafeArea(child: Center(child: Text("AppBench Nilk Starter")))
    }
}

#[cfg(target_os = "android")]
nilk_android::export_app!(App);

#[cfg(target_os = "ios")]
nilk_ios::export_app!(App);
