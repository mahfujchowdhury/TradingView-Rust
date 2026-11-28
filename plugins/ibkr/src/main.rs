/*
 * The plugin process. CandleCraft starts it while the plugin is enabled and starts it again when it stops, so it
 * exits when the session ends; stdout and stderr go to the plugin's log in Settings > Plugins.
 */
fn main() {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
    let (Some(addr), Some(token)) = (env("CANDLECRAFT_PLUGIN_ADDR"), env("CANDLECRAFT_PLUGIN_TOKEN")) else {
        eprintln!("CANDLECRAFT_PLUGIN_ADDR and CANDLECRAFT_PLUGIN_TOKEN are not set: CandleCraft starts this program itself");
        std::process::exit(2);
    };
    let plugin = env("CANDLECRAFT_PLUGIN_ID").unwrap_or_else(|| "ibkr".into());
    let runtime = match tokio::runtime::Runtime::new() {
        Ok(r) => r,
        Err(e) => {
            eprintln!("Cannot start: {e}");
            std::process::exit(1);
        }
    };
    // Exit at once: the broker connection's tasks need no orderly stop.
    match runtime.block_on(candlecraft_ibkr::run_session(&addr, &plugin, &token)) {
        Ok(()) => {
            println!("[info] CandleCraft closed the connection");
            std::process::exit(0);
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
