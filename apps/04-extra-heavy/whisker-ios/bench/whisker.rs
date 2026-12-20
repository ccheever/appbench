fn main() {
    whisker_cng::run(|app| {
        app.name("XHeavyWhisker")
            .bundle_id("dev.appbench.xheavy.whisker")
            .background("#FFFFFF")
            .version("1.0.0")
            .build_number(1);

        app.ios(|i| {
            i.bundle_id("dev.appbench.xheavy.whisker")
                .scheme("XHeavyWhisker")
                .deployment_target("16.0");
        });
    });
}
