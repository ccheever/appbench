fn main() {
    whisker_cng::run(|app| {
        app.name("BallsWhisker")
            .bundle_id("dev.appbench.balls.whisker")
            .background("#F7F7FA")
            .version("1.0.0")
            .build_number(1);

        app.ios(|i| {
            i.bundle_id("dev.appbench.balls.whisker")
                .scheme("BallsWhisker")
                .deployment_target("16.0");
        });
    });
}
