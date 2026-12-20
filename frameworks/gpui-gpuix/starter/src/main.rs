use gpui::*;

struct HelloView {
    count: usize,
}

impl Render for HelloView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div()
            .flex()
            .flex_col()
            .size_full()
            .bg(rgb(0xf8fafc))
            .text_color(rgb(0x0f172a))
            .p_6()
            .gap_3()
            .child(div().text_xl().child(format!("GPUI Probe: {}", self.count)))
            .child(
                div()
                    .id("inc")
                    .px_4()
                    .py_2()
                    .bg(rgb(0x2563eb))
                    .text_color(rgb(0xffffff))
                    .rounded_md()
                    .on_click(cx.listener(|this, _ev, _w, cx| {
                        this.count += 1;
                        cx.notify();
                    }))
                    .child("Increment"),
            )
    }
}

fn main() {
    Application::new().run(|cx: &mut App| {
        cx.open_window(WindowOptions::default(), |_window, cx| {
            cx.new(|_cx| HelloView { count: 0 })
        })
        .unwrap();
    });
}
