use dioxus::prelude::*;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

fn app() -> Element {
    let mut count = use_signal(|| 0);
    rsx! {
        div { "data-testid": "app-root",
            h1 { "Dioxus Web Probe" }
            button { "data-testid": "btn", onclick: move |_| count += 1, "Count: {count}" }
        }
    }
}
