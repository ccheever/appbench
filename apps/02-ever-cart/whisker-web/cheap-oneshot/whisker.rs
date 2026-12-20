fn main() {
    whisker_cng::run(|app| {
        app.name("Whisker Hello")
            .bundle_id("rs.example.whisker_hello")
            .background("#FFFFFF")
            .version("0.1.0")
            .build_number(1);

        app.android(|a| {
            a.package("rs.example.whisker_hello")
                .application_id("rs.example.whisker_hello")
                .launcher_activity(".MainActivity")
                .min_sdk(24)
                .target_sdk(34);
        });

        app.ios(|i| {
            i.bundle_id("rs.example.whisker_hello")
                .scheme("Whisker Hello")
                .deployment_target("13.0");
        });
    });
}
