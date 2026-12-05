//! MT5 binary framing and the schema-driven record parser.

use std::fmt;

pub const CMD_AUTH: u16 = 0;
pub const CMD_LOGOUT: u16 = 2;
pub const CMD_ACCOUNT: u16 = 3;
pub const CMD_POSITIONS: u16 = 4;
pub const CMD_DEALS: u16 = 5;
pub const CMD_SUBSCRIBE: u16 = 7;
pub const CMD_QUOTES: u16 = 8;
pub const CMD_RATES: u16 = 11;
pub const CMD_TRADE: u16 = 12;
pub const CMD_ACCT_UPDATE: u16 = 14;
pub const CMD_SYSTEM: u16 = 15;
pub const CMD_SYMBOL_SPEC: u16 = 17;
pub const CMD_SPEC_INFO: u16 = 18;
pub const CMD_TRADE_EVENT: u16 = 19;
pub const CMD_POS_UPDATE: u16 = 22;
pub const CMD_LOGIN: u16 = 28;
pub const CMD_SYMBOLS: u16 = 34;
pub const CMD_NOTIFY: u16 = 42;
pub const CMD_HEARTBEAT: u16 = 51;

pub const TRADE_REQUEST: u32 = 1;
pub const TRADE_INSTANT: u32 = 2;
pub const TRADE_MARKET: u32 = 3;
pub const TRADE_EXCHANGE: u32 = 4;
pub const TRADE_PENDING: u32 = 5;
pub const TRADE_MODIFY: u32 = 6;
pub const TRADE_MODIFY_ORDER: u32 = 7;
pub const TRADE_CANCEL: u32 = 8;

pub const FILL_FOK: u32 = 0;
pub const FILL_IOC: u32 = 1;
pub const FILL_RETURN: u32 = 2;

pub const TIME_GTC: u32 = 0;
pub const TIME_DAY: u32 = 1;
pub const TIME_SPECIFIED: u32 = 2;

pub const LOT_MULTIPLIER: f64 = 100_000_000.0;

pub fn lots_to_volume(lots: f64) -> u64 {
    if lots <= 0.0 {
        0
    } else {
        (lots * LOT_MULTIPLIER) as u64
    }
}

pub fn volume_to_lots(raw: u64) -> f64 {
    raw as f64 / LOT_MULTIPLIER
}

/// Wraps an encrypted payload in `[len:4 LE][version=1:4 LE][payload]`.
pub fn pack_wire(encrypted: &[u8]) -> Vec<u8> {
    let mut frame = Vec::with_capacity(8 + encrypted.len());
    frame.extend_from_slice(&(encrypted.len() as u32).to_le_bytes());
    frame.extend_from_slice(&1u32.to_le_bytes());
    frame.extend_from_slice(encrypted);
    frame
}

/// Builds `[random:2][cmd_id:2 LE][payload]`.
pub fn build_command(random: [u8; 2], cmd_id: u16, payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(4 + payload.len());
    out.push(random[0]);
    out.push(random[1]);
    out.extend_from_slice(&cmd_id.to_le_bytes());
    out.extend_from_slice(payload);
    out
}

#[derive(Clone, Debug, Default)]
pub struct Response {
    pub tag: u16,
    pub cmd_id: u16,
    pub res_code: u8,
    pub body: Vec<u8>,
}

pub fn parse_response(data: &[u8]) -> Option<Response> {
    if data.len() < 5 {
        return None;
    }
    Some(Response {
        tag: u16::from_le_bytes([data[0], data[1]]),
        cmd_id: u16::from_le_bytes([data[2], data[3]]),
        res_code: data[4],
        body: data[5..].to_vec(),
    })
}

// ── schema fields ─────────────────────────────────────────────────────────

pub const T_INT8: u8 = 1;
pub const T_INT16: u8 = 2;
pub const T_INT32: u8 = 3;
pub const T_UINT8: u8 = 4;
pub const T_UINT16: u8 = 5;
pub const T_UINT32: u8 = 6;
pub const T_FLOAT32: u8 = 7;
pub const T_FLOAT64: u8 = 8;
pub const T_STRING: u8 = 11;
pub const T_BYTES: u8 = 12;
pub const T_INT64: u8 = 17;
pub const T_UINT64: u8 = 18;

#[derive(Clone, Copy, Debug)]
pub struct Field {
    pub kind: u8,
    pub length: usize,
}

pub type Schema = [Field];

const fn fld(kind: u8) -> Field {
    Field { kind, length: 0 }
}

const fn fld_l(kind: u8, length: usize) -> Field {
    Field { kind, length }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    I8(i8),
    I16(i16),
    I32(i32),
    U8(u8),
    U16(u16),
    U32(u32),
    F32(f32),
    F64(f64),
    I64(i64),
    U64(u64),
    Str(String),
    Bytes(Vec<u8>),
    None,
}

impl Value {
    pub fn as_i64(&self) -> i64 {
        match self {
            Value::I8(v) => *v as i64,
            Value::I16(v) => *v as i64,
            Value::I32(v) => *v as i64,
            Value::U8(v) => *v as i64,
            Value::U16(v) => *v as i64,
            Value::U32(v) => *v as i64,
            Value::I64(v) => *v,
            Value::U64(v) => *v as i64,
            Value::F32(v) => *v as i64,
            Value::F64(v) => *v as i64,
            _ => 0,
        }
    }

    pub fn as_u64(&self) -> u64 {
        match self {
            Value::I8(v) => *v as u64,
            Value::I16(v) => *v as u64,
            Value::I32(v) => *v as u64,
            Value::U8(v) => *v as u64,
            Value::U16(v) => *v as u64,
            Value::U32(v) => *v as u64,
            Value::I64(v) => *v as u64,
            Value::U64(v) => *v,
            Value::F32(v) => *v as u64,
            Value::F64(v) => *v as u64,
            _ => 0,
        }
    }

    pub fn as_f64(&self) -> f64 {
        match self {
            Value::F32(v) => *v as f64,
            Value::F64(v) => *v,
            Value::I8(v) => *v as f64,
            Value::I16(v) => *v as f64,
            Value::I32(v) => *v as f64,
            Value::U8(v) => *v as f64,
            Value::U16(v) => *v as f64,
            Value::U32(v) => *v as f64,
            Value::I64(v) => *v as f64,
            Value::U64(v) => *v as f64,
            _ => 0.0,
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Value::Str(v) => v,
            _ => "",
        }
    }
}

/// Parses one record of `schema` at `offset`; returns the values and the
/// offset just past the record.
pub fn parse_series(data: &[u8], schema: &Schema, mut offset: usize) -> (Vec<Value>, usize) {
    let mut values = Vec::with_capacity(schema.len());
    for field in schema {
        if offset >= data.len() {
            values.push(Value::None);
            continue;
        }
        let size = match field.kind {
            T_INT8 | T_UINT8 => 1,
            T_INT16 | T_UINT16 => 2,
            T_INT32 | T_UINT32 | T_FLOAT32 => 4,
            T_FLOAT64 | T_INT64 | T_UINT64 => 8,
            T_STRING | T_BYTES => field.length,
            _ => 0,
        };
        if size == 0 || offset + size > data.len() {
            values.push(Value::None);
            offset = data.len();
            continue;
        }
        let b = &data[offset..offset + size];
        let value = match field.kind {
            T_INT8 => Value::I8(b[0] as i8),
            T_INT16 => Value::I16(i16::from_le_bytes([b[0], b[1]])),
            T_INT32 => Value::I32(i32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            T_UINT8 => Value::U8(b[0]),
            T_UINT16 => Value::U16(u16::from_le_bytes([b[0], b[1]])),
            T_UINT32 => Value::U32(u32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            T_FLOAT32 => Value::F32(f32::from_bits(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))),
            T_FLOAT64 => Value::F64(f64::from_bits(u64_from_le(b))),
            T_INT64 => Value::I64(u64_from_le(b) as i64),
            T_UINT64 => Value::U64(u64_from_le(b)),
            T_STRING => Value::Str(decode_utf16le(b)),
            T_BYTES => Value::Bytes(b.to_vec()),
            _ => Value::None,
        };
        values.push(value);
        offset += size;
    }
    (values, offset)
}

fn u64_from_le(b: &[u8]) -> u64 {
    let mut a = [0u8; 8];
    a.copy_from_slice(&b[..8]);
    u64::from_le_bytes(a)
}

/// Encodes `s` as UTF-16LE with no terminator.
pub fn encode_utf16le(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len() * 2);
    for unit in s.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out
}

/// Decodes UTF-16LE, cutting at the first NUL.
pub fn decode_utf16le(b: &[u8]) -> String {
    let units: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    let s = String::from_utf16_lossy(&units);
    match s.find('\0') {
        Some(i) => s[..i].to_string(),
        None => s,
    }
}

pub const ACCOUNT_SCHEMA: &Schema = &[
    fld(T_UINT8),
    fld(T_INT32),
    fld(T_INT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld_l(T_STRING, 64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 256),
    fld(T_UINT16),
    fld_l(T_STRING, 128),
    fld_l(T_STRING, 256),
    fld(T_INT32),
    fld(T_INT8),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_UINT32),
];

pub const SYMBOL_SCHEMA: &Schema = &[
    fld_l(T_STRING, 64),
    fld_l(T_STRING, 128),
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 256),
    fld(T_UINT32),
    fld_l(T_STRING, 64),
    fld(T_UINT16),
];

pub const QUOTE_SCHEMA: &Schema = &[
    fld(T_UINT32),
    fld(T_INT32),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_INT64),
    fld(T_UINT32),
    fld(T_UINT16),
];

pub const POSITION_SCHEMA: &Schema = &[
    fld(T_INT64),
    fld(T_INT64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 64),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_UINT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_INT64),
    fld(T_INT64),
    fld_l(T_STRING, 64),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 64),
    fld(T_INT32),
    fld(T_INT32),
];

pub const DEAL_SCHEMA: &Schema = &[
    fld(T_INT64),
    fld_l(T_STRING, 64),
    fld(T_INT64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_UINT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_INT64),
    fld(T_INT64),
    fld_l(T_STRING, 64),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_INT32),
    fld(T_INT32),
    fld(T_FLOAT64),
];

pub const OP_SCHEMA: &Schema = &[
    fld(T_UINT32),
    fld(T_UINT32),
    fld_l(T_STRING, 64),
    fld(T_UINT64),
    fld(T_UINT32),
    fld(T_UINT64),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld(T_UINT32),
    fld(T_FLOAT64),
    fld(T_FLOAT64),
    fld_l(T_STRING, 64),
    fld(T_UINT64),
    fld(T_UINT64),
    fld(T_UINT32),
];

pub const OP_SIZE: usize = 248;

#[derive(Clone, Debug, Default)]
pub struct OpParams {
    pub action_id: u32,
    pub trade_action: u32,
    pub symbol: String,
    pub volume: u64,
    pub digits: u32,
    pub trade_order: u64,
    pub trade_type: u32,
    pub type_filling: u32,
    pub type_time: u32,
    pub type_flags: u32,
    pub price: f64,
    pub price_trigger: f64,
    pub sl: f64,
    pub tp: f64,
    pub price_deviation: u32,
    pub comment: String,
    pub trade_position: u64,
}

pub fn pack_op(p: &OpParams) -> Vec<u8> {
    let mut op = vec![0u8; OP_SIZE];
    put_u32(&mut op[0..4], p.action_id);
    put_u32(&mut op[4..8], p.trade_action);
    let symbol = encode_utf16le(&p.symbol);
    let n = symbol.len().min(64);
    op[8..8 + n].copy_from_slice(&symbol[..n]);
    put_u64(&mut op[72..80], p.volume);
    put_u32(&mut op[80..84], p.digits);
    put_u64(&mut op[84..92], p.trade_order);
    put_u32(&mut op[92..96], p.trade_type);
    put_u32(&mut op[96..100], p.type_filling);
    put_u32(&mut op[100..104], p.type_time);
    put_u32(&mut op[104..108], p.type_flags);
    put_u64(&mut op[112..120], p.price.to_bits());
    put_u64(&mut op[120..128], p.price_trigger.to_bits());
    put_u64(&mut op[128..136], p.sl.to_bits());
    put_u64(&mut op[136..144], p.tp.to_bits());
    put_u32(&mut op[144..148], p.price_deviation);
    let comment = encode_utf16le(&p.comment);
    let n = comment.len().min(64);
    op[164..164 + n].copy_from_slice(&comment[..n]);
    put_u64(&mut op[228..236], p.trade_position);
    op
}

fn put_u32(dst: &mut [u8], v: u32) {
    dst.copy_from_slice(&v.to_le_bytes());
}

fn put_u64(dst: &mut [u8], v: u64) {
    dst.copy_from_slice(&v.to_le_bytes());
}

pub const CANDLE_SIZE: usize = 48;

#[derive(Clone, Debug, Default)]
pub struct RawCandle {
    pub timestamp: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub tick_volume: i64,
    pub spread: i32,
}

pub fn parse_candles(body: &[u8]) -> Vec<RawCandle> {
    let mut out = Vec::with_capacity(body.len() / CANDLE_SIZE);
    for rec in body.chunks_exact(CANDLE_SIZE) {
        let timestamp = u32::from_le_bytes([rec[0], rec[1], rec[2], rec[3]]) as i32;
        out.push(RawCandle {
            timestamp: timestamp as i64,
            open: f64::from_bits(u64_from_le(&rec[4..12])),
            high: f64::from_bits(u64_from_le(&rec[12..20])),
            low: f64::from_bits(u64_from_le(&rec[20..28])),
            close: f64::from_bits(u64_from_le(&rec[28..36])),
            tick_volume: u64_from_le(&rec[36..44]) as i64,
            spread: u32::from_le_bytes([rec[44], rec[45], rec[46], rec[47]]) as i32,
        });
    }
    out
}

pub fn estimate_seconds_per_candle(tf: i32) -> i64 {
    if tf <= 30 {
        (tf as i64) * 60
    } else if tf < 16385 {
        (tf as i64) * 60
    } else if tf < 16408 {
        3600
    } else if tf < 32769 {
        86400
    } else if tf < 49153 {
        604800
    } else {
        2592000
    }
}

impl fmt::Display for Response {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Response(tag={}, cmd={}, code={}, {} bytes)", self.tag, self.cmd_id, self.res_code, self.body.len())
    }
}
