fn main() {
    whisker_cng::run(|app| {
        app.name("HeavyListWhisker")
            .bundle_id("dev.appbench.heavylist.whisker")
            .background("#FFFFFF")
            .version("1.0.0")
            .build_number(1);

        app.ios(|i| {
            i.bundle_id("dev.appbench.heavylist.whisker")
                .scheme("HeavyListWhisker")
                .deployment_target("16.0");
        });
    });
}
