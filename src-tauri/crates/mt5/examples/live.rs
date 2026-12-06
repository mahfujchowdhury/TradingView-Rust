//! Read-only smoke test of the native MT5 client.
//!
//! Set MT5_LOGIN, MT5_PASSWORD and MT5_SERVER, then run:
//!   cargo run -p candlecraft-mt5 --example live
//!
//! It prints the account, resolves two symbols by base name (so it works
//! with XAUUSDm, XAUUSDc, XAUUSD, …) and prints their bid/ask for 15 s.

use candlecraft_mt5::{Client, Config};
use tokio::time::{sleep, Duration};

#[tokio::main(flavor = "current_thread")]
async fn main() -> candlecraft_mt5::Result<()> {
    let login = std::env::var("MT5_LOGIN").map_err(|_| candlecraft_mt5::Error::Other("MT5_LOGIN".into()))?;
    let password = std::env::var("MT5_PASSWORD").map_err(|_| candlecraft_mt5::Error::Other("MT5_PASSWORD".into()))?;
    let server = std::env::var("MT5_SERVER").map_err(|_| candlecraft_mt5::Error::Other("MT5_SERVER".into()))?;
    let login: u64 = login.parse().map_err(|e| candlecraft_mt5::Error::Other(format!("login: {e}")))?;

    let client = Client::connect(Config::new(login, password, server)).await?;
    let account = client.account().await?;
    println!(
        "account {} {} balance={:.2} equity={:.2} leverage={} server={}",
        account.login, account.currency, account.balance, account.equity, account.leverage, account.server
    );

    let symbols = client.symbols().await?;
    println!("symbols={}", symbols.len());
    let wanted = ["XAUUSD", "BTCUSD"];
    let mut chosen = Vec::new();
    for base in wanted {
        if let Some(symbol) = symbols
            .iter()
            .filter(|s| s.name.to_ascii_uppercase().starts_with(base))
            .min_by_key(|s| s.name.len())
        {
            println!("{} -> {} (id={} digits={})", base, symbol.name, symbol.id, symbol.digits);
            chosen.push(symbol.name.clone());
        }
    }
    if chosen.is_empty() {
        println!("no XAUUSD/BTCUSD symbol found");
        return Ok(());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    for name in &chosen {
        let daily = client
            .candles(name, candlecraft_mt5::Timeframe::D1, now - 10 * 86400, now)
            .await?;
        println!("{name} D1 bars={}", daily.len());
        if let Some(last) = daily.last() {
            println!("  last {} {} {} {} {}", last.timestamp, last.open, last.high, last.low, last.close);
        }
        let minute = client
            .candles(name, candlecraft_mt5::Timeframe::M15, now - 2 * 86400, now)
            .await?;
        println!("{name} M15 bars={}", minute.len());
    }
    client.subscribe(&chosen).await?;
    let mut quotes = client.quotes();
    let started = std::time::Instant::now();
    while started.elapsed() < Duration::from_secs(15) {
        tokio::select! {
            quote = quotes.recv() => {
                if let Ok(quote) = quote {
                    println!("{} bid={:.5} ask={:.5}", quote.symbol, quote.bid, quote.ask);
                }
            }
            _ = sleep(Duration::from_secs(1)) => {}
        }
    }
    Ok(())
}
