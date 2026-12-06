//! Direct MT5 session: WebSocket transport, auth/login, request/response and
//! the datafeed surface (account, symbols, quotes, candles).

use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use flate2::read::{DeflateDecoder, ZlibDecoder};
use futures_util::{SinkExt, StreamExt};
use native_tls::TlsConnector;
use rand::RngCore;
use tokio::sync::{broadcast, oneshot};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async_tls_with_config, Connector, MaybeTlsStream, WebSocketStream};
use tokio::net::TcpStream;

use crate::cryptox;
use crate::errors::{Error, Result};
use crate::search;
use crate::types::{Account, Candle, Quote, Symbol, Timeframe};
use crate::wire::{self, Response};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[derive(Clone, Debug)]
pub struct Config {
    pub login: u64,
    pub password: String,
    pub server: String,
    /// Optional "ip:port" that skips directory resolution.
    pub host: Option<String>,
    pub timeout: Duration,
}

impl Config {
    pub fn new(login: u64, password: impl Into<String>, server: impl Into<String>) -> Self {
        Self {
            login,
            password: password.into(),
            server: server.into(),
            host: None,
            timeout: Duration::from_secs(15),
        }
    }
}

struct Inner {
    sink: tokio::sync::Mutex<
        futures_util::stream::SplitSink<Socket, Message>,
    >,
    key: [u8; 32],
    timeout: Duration,
    pending: Mutex<HashMap<u16, oneshot::Sender<Response>>>,
    request_lock: tokio::sync::Mutex<()>,
    symbols: RwLock<HashMap<String, Symbol>>,
    symbol_by_id: RwLock<HashMap<i64, String>>,
    quotes: RwLock<HashMap<String, Quote>>,
    quote_tx: broadcast::Sender<Quote>,
    closed: AtomicBool,
    login: u64,
    server: String,
}

#[derive(Clone)]
pub struct Client {
    inner: Arc<Inner>,
}

impl Client {
    /// Resolves `server` (unless `host` is set), connects, authenticates, logs
    /// in and starts the receive/heartbeat tasks.
    pub async fn connect(config: Config) -> Result<Self> {
        let timeout = if config.timeout.is_zero() {
            Duration::from_secs(15)
        } else {
            config.timeout
        };
        let addresses = match &config.host {
            Some(host) => vec![normalize_host(host)],
            None => {
                let server = search::find_server(&config.server).await?;
                if server.access.is_empty() {
                    return Err(Error::ServerNotFound(config.server.clone()));
                }
                server.access
            }
        };
        let mut last = None;
        for address in addresses {
            match Self::connect_one(&config, &address, timeout).await {
                Ok(client) => return Ok(client),
                Err(Error::Auth(message)) => return Err(Error::Auth(message)),
                Err(e) => last = Some(e),
            }
        }
        Err(last.unwrap_or_else(|| Error::Connection("no access point accepted the connection".into())))
    }

    async fn connect_one(config: &Config, address: &str, timeout: Duration) -> Result<Self> {
        let mut socket = dial_socket(address, timeout).await?;
        let key = auth_handshake(&mut socket, timeout).await?;
        login_handshake(&mut socket, &key, config, timeout).await?;
        let (sink, stream) = socket.split();
        let (quote_tx, _) = broadcast::channel(2048);
        let inner = Arc::new(Inner {
            sink: tokio::sync::Mutex::new(sink),
            key,
            timeout,
            pending: Mutex::new(HashMap::new()),
            request_lock: tokio::sync::Mutex::new(()),
            symbols: RwLock::new(HashMap::new()),
            symbol_by_id: RwLock::new(HashMap::new()),
            quotes: RwLock::new(HashMap::new()),
            quote_tx,
            closed: AtomicBool::new(false),
            login: config.login,
            server: config.server.clone(),
        });
        let client = Self { inner: inner.clone() };
        tokio::spawn(receive_loop(inner.clone(), stream));
        tokio::spawn(heartbeat_loop(inner));
        Ok(client)
    }

    pub async fn account(&self) -> Result<Account> {
        let resp = self.request(wire::CMD_ACCOUNT, &[], wire::CMD_ACCOUNT).await?;
        let (values, _) = wire::parse_series(&resp.body, wire::ACCOUNT_SCHEMA, 0);
        Ok(Account {
            login: self.inner.login,
            balance: values.get(3).map(|v| v.as_f64()).unwrap_or(0.0),
            credit: values.get(14).map(|v| v.as_u64() as f64).unwrap_or(0.0),
            equity: values.get(4).map(|v| v.as_f64()).unwrap_or(0.0),
            currency: values.get(5).map(|v| v.as_str().to_string()).unwrap_or_default(),
            group: values.get(8).map(|v| v.as_str().to_string()).unwrap_or_default(),
            leverage: values.get(7).map(|v| v.as_i64() as i32).unwrap_or(0),
            server: values.get(10).map(|v| v.as_str().to_string()).unwrap_or_default(),
            profit: values.get(16).map(|v| v.as_f64()).unwrap_or(0.0),
            margin: values.get(17).map(|v| v.as_f64()).unwrap_or(0.0),
            ..Account::default()
        })
    }

    /// Fetches and caches the broker's symbol directory.
    pub async fn symbols(&self) -> Result<Vec<Symbol>> {
        let resp = self.request(wire::CMD_SYMBOLS, &[], wire::CMD_SYMBOLS).await?;
        if resp.body.is_empty() {
            self.inner.symbols.write().unwrap().clear();
            self.inner.symbol_by_id.write().unwrap().clear();
            return Ok(Vec::new());
        }
        let parsed = parse_symbols(&resp.body)?;
        let list: Vec<Symbol> = parsed.values().cloned().collect();
        let mut symbols = self.inner.symbols.write().unwrap();
        let mut by_id = self.inner.symbol_by_id.write().unwrap();
        symbols.clear();
        by_id.clear();
        for symbol in parsed.into_values() {
            by_id.insert(symbol.id, symbol.name.clone());
            symbols.insert(symbol.name.clone(), symbol);
        }
        Ok(list)
    }

    pub fn symbol(&self, name: &str) -> Option<Symbol> {
        self.inner.symbols.read().unwrap().get(name).cloned()
    }

    pub fn cached_symbols(&self) -> Vec<Symbol> {
        self.inner.symbols.read().unwrap().values().cloned().collect()
    }

    /// The broker's own spelling of `name`: exact first, else a
    /// case-insensitive match (older charts and watchlists uppercased
    /// XAUUSDm to XAUUSDM).
    pub fn resolve_name(&self, name: &str) -> Option<String> {
        let symbols = self.inner.symbols.read().unwrap();
        if symbols.contains_key(name) {
            return Some(name.to_string());
        }
        symbols.keys().find(|key| key.eq_ignore_ascii_case(name)).cloned()
    }

    pub async fn subscribe(&self, symbols: &[String]) -> Result<()> {
        let mut ids = Vec::new();
        {
            let known = self.inner.symbols.read().unwrap();
            for name in symbols {
                if let Some(symbol) = known.get(name) {
                    ids.push(symbol.id as u32);
                }
            }
        }
        if ids.is_empty() {
            return Ok(());
        }
        let mut payload = Vec::with_capacity(4 + 4 * ids.len());
        payload.extend_from_slice(&(ids.len() as u32).to_le_bytes());
        for id in ids {
            payload.extend_from_slice(&id.to_le_bytes());
        }
        self.send_command(wire::CMD_SUBSCRIBE, &payload).await
    }

    pub async fn candles(&self, symbol: &str, tf: Timeframe, from: i64, to: i64) -> Result<Vec<Candle>> {
        let mut payload = vec![0u8; 74];
        let name = wire::encode_utf16le(symbol);
        let n = name.len().min(64);
        payload[..n].copy_from_slice(&name[..n]);
        payload[64..66].copy_from_slice(&(tf.0 as u16).to_le_bytes());
        payload[66..70].copy_from_slice(&(from as i32).to_le_bytes());
        payload[70..74].copy_from_slice(&(to as i32).to_le_bytes());
        let resp = self.request(wire::CMD_RATES, &payload, wire::CMD_RATES).await?;
        Ok(wire::parse_candles(&resp.body)
            .into_iter()
            .map(|c| Candle {
                timestamp: c.timestamp,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close,
                tick_volume: c.tick_volume,
                spread: c.spread,
            })
            .collect())
    }

    pub fn quote(&self, symbol: &str) -> Option<Quote> {
        self.inner.quotes.read().unwrap().get(symbol).cloned()
    }

    pub fn quotes(&self) -> broadcast::Receiver<Quote> {
        self.inner.quote_tx.subscribe()
    }

    /// Closes the WebSocket; the receive and heartbeat tasks end.
    pub async fn close(&self) {
        if self.inner.closed.swap(true, Ordering::SeqCst) {
            return;
        }
        let mut sink = self.inner.sink.lock().await;
        let _ = sink.close().await;
    }

    pub fn login(&self) -> u64 {
        self.inner.login
    }

    pub fn server(&self) -> &str {
        &self.inner.server
    }

    async fn request(&self, cmd: u16, payload: &[u8], expected: u16) -> Result<Response> {
        if self.inner.closed.load(Ordering::SeqCst) {
            return Err(Error::Connection("the MT5 session is closed".into()));
        }
        let _guard = self.inner.request_lock.lock().await;
        let (tx, rx) = oneshot::channel();
        self.inner.pending.lock().unwrap().insert(expected, tx);
        if let Err(e) = self.send_command(cmd, payload).await {
            self.inner.pending.lock().unwrap().remove(&expected);
            return Err(e);
        }
        let result = tokio::time::timeout(self.inner.timeout, rx).await;
        self.inner.pending.lock().unwrap().remove(&expected);
        match result {
            Ok(Ok(response)) => Ok(response),
            Ok(Err(_)) => Err(Error::Connection("the session closed".into())),
            Err(_) => Err(Error::Timeout),
        }
    }

    async fn send_command(&self, cmd: u16, payload: &[u8]) -> Result<()> {
        if self.inner.closed.load(Ordering::SeqCst) {
            return Err(Error::Connection("the MT5 session is closed".into()));
        }
        let mut random = [0u8; 2];
        rand::thread_rng().fill_bytes(&mut random);
        let plain = wire::build_command(random, cmd, payload);
        let encrypted = cryptox::aes_encrypt(&self.inner.key, &plain)?;
        let frame = wire::pack_wire(&encrypted);
        let mut sink = self.inner.sink.lock().await;
        sink.send(Message::Binary(frame.into()))
            .await
            .map_err(|e| Error::Connection(e.to_string()))
    }
}

async fn dial_socket(address: &str, timeout: Duration) -> Result<Socket> {
    let mut request = format!("wss://{address}/terminal")
        .into_client_request()
        .map_err(|e| Error::Connection(e.to_string()))?;
    request
        .headers_mut()
        .insert("Origin", HeaderValue::from_str(&format!("https://{address}")).map_err(|e| Error::Protocol(e.to_string()))?);
    let connector = TlsConnector::builder()
        .danger_accept_invalid_certs(true)
        .build()
        .map_err(|e| Error::Connection(e.to_string()))?;
    let (socket, _) = tokio::time::timeout(
        timeout,
        connect_async_tls_with_config(request, None, false, Some(Connector::NativeTls(connector))),
    )
    .await
    .map_err(|_| Error::Timeout)?
    .map_err(|e| Error::Connection(e.to_string()))?;
    Ok(socket)
}

async fn auth_handshake(socket: &mut Socket, timeout: Duration) -> Result<[u8; 32]> {
    let mut random = [0u8; 2];
    rand::thread_rng().fill_bytes(&mut random);
    let plain = wire::build_command(random, wire::CMD_AUTH, &[0u8; 64]);
    let encrypted = cryptox::aes_encrypt(&cryptox::STATIC_KEY, &plain)?;
    socket
        .send(Message::Binary(wire::pack_wire(&encrypted).into()))
        .await
        .map_err(|e| Error::Connection(e.to_string()))?;
    let response = recv_one(socket, &cryptox::STATIC_KEY, timeout).await?;
    let response = response.ok_or_else(|| Error::Auth("auth handshake failed".into()))?;
    if response.res_code != 0 {
        return Err(Error::Auth(format!("auth response code {}", response.res_code)));
    }
    if response.body.len() < 98 {
        return Err(Error::Auth("auth response too short".into()));
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&response.body[66..98]);
    Ok(key)
}

async fn login_handshake(socket: &mut Socket, key: &[u8], config: &Config, timeout: Duration) -> Result<()> {
    let mut payload = vec![0u8; 912];
    let password = wire::encode_utf16le(&config.password);
    let n = password.len().min(472);
    payload[4..4 + n].copy_from_slice(&password[..n]);
    let name = wire::encode_utf16le(&config.server);
    let n = name.len().min(256);
    payload[476..480].copy_from_slice(&((n / 2) as u32).to_le_bytes());
    payload[480..480 + n].copy_from_slice(&name[..n]);
    payload[736..744].copy_from_slice(&config.login.to_le_bytes());
    let mut random = [0u8; 2];
    rand::thread_rng().fill_bytes(&mut random);
    let plain = wire::build_command(random, wire::CMD_LOGIN, &payload);
    let encrypted = cryptox::aes_encrypt(key, &plain)?;
    socket
        .send(Message::Binary(wire::pack_wire(&encrypted).into()))
        .await
        .map_err(|e| Error::Connection(e.to_string()))?;
    let response = recv_one(socket, key, timeout).await?;
    match response {
        Some(response) if response.cmd_id == wire::CMD_LOGIN => Ok(()),
        _ => Err(Error::Auth("login failed".into())),
    }
}

async fn recv_one(socket: &mut Socket, key: &[u8], timeout: Duration) -> Result<Option<Response>> {
    let message = tokio::time::timeout(timeout, socket.next())
        .await
        .map_err(|_| Error::Timeout)?
        .ok_or_else(|| Error::Connection("the session closed".into()))?
        .map_err(|e| Error::Connection(e.to_string()))?;
    Ok(decode_message(&message, key))
}

fn decode_message(message: &Message, key: &[u8]) -> Option<Response> {
    let bytes = match message {
        Message::Binary(data) => data.as_ref(),
        _ => return None,
    };
    if bytes.len() <= 8 {
        return None;
    }
    let (plain, _) = cryptox::aes_decrypt(key, &bytes[8..]).ok()?;
    wire::parse_response(&plain)
}

async fn receive_loop(
    inner: Arc<Inner>,
    mut stream: futures_util::stream::SplitStream<Socket>,
) {
    while !inner.closed.load(Ordering::SeqCst) {
        let Some(message) = stream.next().await else { break };
        let message = match message {
            Ok(message) => message,
            Err(_) => break,
        };
        let response = match decode_message(&message, &inner.key) {
            Some(response) => response,
            None => continue,
        };
        let waiting = inner.pending.lock().unwrap().remove(&response.cmd_id);
        if let Some(tx) = waiting {
            let _ = tx.send(response);
            continue;
        }
        match response.cmd_id {
            wire::CMD_QUOTES => handle_quotes(&inner, &response.body),
            wire::CMD_SYMBOL_SPEC => handle_spec(&inner, &response.body),
            _ => {}
        }
    }
}

fn handle_quotes(inner: &Inner, body: &[u8]) {
    let size = schema_size(wire::QUOTE_SCHEMA);
    if size == 0 {
        return;
    }
    let mut offset = 0;
    while offset + size <= body.len() {
        let (values, next) = wire::parse_series(body, wire::QUOTE_SCHEMA, offset);
        offset = next;
        let symbol_id = values.first().map(|v| v.as_i64()).unwrap_or(0);
        let raw_bid = values.get(3).map(|v| v.as_f64() as i64).unwrap_or(0);
        let raw_ask = values.get(4).map(|v| v.as_f64() as i64).unwrap_or(0);
        let name = inner.symbol_by_id.read().unwrap().get(&symbol_id).cloned();
        let name = match name {
            Some(name) => name,
            None => continue,
        };
        let digits = inner.symbols.read().unwrap().get(&name).map(|s| s.digits).unwrap_or(5);
        let scale = 10f64.powi(digits);
        let quote = Quote {
            symbol: name.clone(),
            symbol_id,
            bid: raw_bid as f64 / scale,
            ask: raw_ask as f64 / scale,
            raw_bid,
            raw_ask,
            time_ms: now_ms(),
        };
        inner.quotes.write().unwrap().insert(name, quote.clone());
        let _ = inner.quote_tx.send(quote);
    }
}

fn handle_spec(inner: &Inner, body: &[u8]) {
    if body.len() < 1696 {
        return;
    }
    let name = wire::decode_utf16le(&body[..64]);
    let tick_value = f64_at(body, 1376);
    let tick_size = f64_at(body, 1384);
    let contract_size = f64_at(body, 1392);
    let digits = i32_at(body, 1168);
    let point = f64_at(body, 1172);
    let spread = i32_at(body, 1368);
    let mut symbols = inner.symbols.write().unwrap();
    if let Some(symbol) = symbols.get_mut(&name) {
        symbol.tick_value = tick_value;
        symbol.tick_size = tick_size;
        symbol.contract_size = contract_size;
        symbol.point = point;
        symbol.spread = spread;
        symbol.digits = digits;
    }
}

async fn heartbeat_loop(inner: Arc<Inner>) {
    let mut ticker = tokio::time::interval(Duration::from_secs(3));
    loop {
        ticker.tick().await;
        if inner.closed.load(Ordering::SeqCst) {
            return;
        }
        let mut random = [0u8; 2];
        rand::thread_rng().fill_bytes(&mut random);
        let plain = wire::build_command(random, wire::CMD_HEARTBEAT, &[]);
        let encrypted = match cryptox::aes_encrypt(&inner.key, &plain) {
            Ok(encrypted) => encrypted,
            Err(_) => return,
        };
        let mut sink = inner.sink.lock().await;
        if sink
            .send(Message::Binary(wire::pack_wire(&encrypted).into()))
            .await
            .is_err()
        {
            return;
        }
    }
}

fn parse_symbols(body: &[u8]) -> Result<HashMap<String, Symbol>> {
    if body.len() < 4 {
        return Err(Error::Protocol("symbols response too short".into()));
    }
    let raw = inflate(&body[4..])?;
    if raw.len() < 4 {
        return Err(Error::Protocol("symbol list too short".into()));
    }
    let count = u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]) as usize;
    let size = schema_size(wire::SYMBOL_SCHEMA);
    if size == 0 {
        return Err(Error::Protocol("empty symbol schema".into()));
    }
    let mut offset = 4;
    let mut out = HashMap::with_capacity(count);
    for _ in 0..count {
        if offset + size > raw.len() {
            break;
        }
        let (values, next) = wire::parse_series(&raw, wire::SYMBOL_SCHEMA, offset);
        offset = next;
        let name = values.first().map(|v| v.as_str().to_string()).unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        out.insert(
            name.clone(),
            Symbol {
                name,
                id: values.get(3).map(|v| v.as_i64()).unwrap_or(0),
                digits: values.get(2).map(|v| v.as_i64() as i32).unwrap_or(0),
                calc_mode: values.get(5).map(|v| v.as_i64() as i32).unwrap_or(0),
                ..Symbol::default()
            },
        );
    }
    Ok(out)
}

fn inflate(data: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut zlib = ZlibDecoder::new(data);
    if zlib.read_to_end(&mut out).is_ok() {
        return Ok(out);
    }
    let mut out = Vec::new();
    DeflateDecoder::new(data)
        .read_to_end(&mut out)
        .map_err(|e| Error::Protocol(format!("decompress symbols: {e}")))?;
    Ok(out)
}

fn schema_size(schema: &wire::Schema) -> usize {
    schema
        .iter()
        .map(|field| match field.kind {
            wire::T_STRING | wire::T_BYTES => field.length,
            wire::T_INT8 | wire::T_UINT8 => 1,
            wire::T_INT16 | wire::T_UINT16 => 2,
            wire::T_INT32 | wire::T_UINT32 | wire::T_FLOAT32 => 4,
            wire::T_FLOAT64 | wire::T_INT64 | wire::T_UINT64 => 8,
            _ => 0,
        })
        .sum()
}

fn normalize_host(host: &str) -> String {
    if host.contains(':') {
        host.to_string()
    } else {
        format!("{host}:443")
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn f64_at(body: &[u8], offset: usize) -> f64 {
    if offset + 8 > body.len() {
        return 0.0;
    }
    let mut b = [0u8; 8];
    b.copy_from_slice(&body[offset..offset + 8]);
    f64::from_bits(u64::from_le_bytes(b))
}

fn i32_at(body: &[u8], offset: usize) -> i32 {
    if offset + 4 > body.len() {
        return 0;
    }
    i32::from_le_bytes([body[offset], body[offset + 1], body[offset + 2], body[offset + 3]])
}

