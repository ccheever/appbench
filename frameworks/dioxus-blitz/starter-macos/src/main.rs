use dioxus::prelude::*;

fn main() {
    dioxus_native::launch(app);
}

fn app() -> Element {
    let mut count = use_signal(|| 0);
    rsx! {
        div { style: "display:flex; flex-direction:column; padding:24px; gap:12px;",
            h1 { "Dioxus Blitz Probe" }
            button { onclick: move |_| count += 1, "Count: {count}" }
        }
    }
}
