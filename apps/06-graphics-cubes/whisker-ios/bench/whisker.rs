fn main() {
    whisker_cng::run(|app| {
        app.name("CubesWhisker")
            .bundle_id("dev.appbench.cubes.whisker")
            .background("#0D121C")
            .version("1.0.0")
            .build_number(1);

        app.ios(|i| {
            i.bundle_id("dev.appbench.cubes.whisker")
                .scheme("CubesWhisker")
                .deployment_target("16.0");
        });
    });
}
