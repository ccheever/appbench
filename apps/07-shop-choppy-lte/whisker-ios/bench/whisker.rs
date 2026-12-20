fn main() {
    whisker_cng::run(|app| {
        app.name("ShopWhisker")
            .bundle_id("dev.appbench.shop.whisker")
            .background("#FFFFFF")
            .version("1.0.0")
            .build_number(1);

        app.ios(|i| {
            i.bundle_id("dev.appbench.shop.whisker")
                .scheme("ShopWhisker")
                .deployment_target("16.0");
        });
    });
}
