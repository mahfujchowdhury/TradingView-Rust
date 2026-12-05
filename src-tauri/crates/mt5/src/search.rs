//! Broker/server directory resolution (SearchMQ, mt5.mtapi.io, search.mtapi.io).

use std::time::{SystemTime, UNIX_EPOCH};

use md5::{Digest, Md5};
use serde::{Deserialize, Deserializer};
use serde_json::Value;

use crate::errors::{Error, Result};
use crate::types::ServerInfo;

const SEARCH_MQ_URL: &str = "https://updates.metaquotes.net/public/mt5/network";
const SEARCH_URL: &str = "http://search.mtapi.io/Search";
const SEARCH_MT5_IO: &str = "https://mt5.mtapi.io/Search";
const SEARCH_USER_AGENT: &str = "MetaTrader 5 Terminal/5.5830 (Windows NT 10.0.22621; x64)";

const SEARCH_HMAC_KEY: [u8; 32] = [
    61, 123, 21, 22, 214, 234, 187, 52, 217, 214, 99, 227, 98, 62, 27, 215, 251, 220, 174, 244, 87, 59,
    223, 53, 127, 168, 207, 11, 190, 173, 146, 127,
];

#[derive(Clone, Debug)]
pub struct CompanyResults {
    pub company: String,
    pub results: Vec<ServerInfo>,
}

#[derive(Deserialize)]
struct SearchResponse {
    #[serde(default)]
    result: Vec<Company>,
}

#[derive(Deserialize)]
struct Company {
    #[serde(default)]
    company: String,
    #[serde(default)]
    results: Vec<SearchServer>,
}

#[derive(Deserialize)]
struct SearchServer {
    #[serde(default)]
    name: String,
    #[serde(default)]
    site: String,
    #[serde(default)]
    access: Vec<String>,
    #[serde(default, deserialize_with = "flex_bool")]
    is_demo: bool,
}

#[derive(Deserialize)]
struct MtapiIoServer {
    #[serde(default)]
    name: String,
    #[serde(default)]
    access: Vec<String>,
}

#[derive(Deserialize)]
struct MtapiIoCompany {
    #[serde(default, rename = "companyName")]
    company_name: String,
    #[serde(default)]
    results: Vec<MtapiIoServer>,
}

fn flex_bool<'de, D: Deserializer<'de>>(deserializer: D) -> std::result::Result<bool, D::Error> {
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Bool(v) => v,
        Value::Number(v) => v.as_i64().unwrap_or(0) != 0,
        Value::String(v) => v == "true" || v == "1",
        _ => false,
    })
}

fn client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .user_agent(SEARCH_USER_AGENT)
        .build()
        .map_err(|e| Error::Connection(e.to_string()))
}

fn compute_search_signature(body: &str) -> String {
    let inner = {
        let mut h = Md5::new();
        h.update(body.as_bytes());
        h.finalize()
    };
    let mut h = Md5::new();
    h.update(inner);
    h.update(SEARCH_HMAC_KEY);
    hex::encode(h.finalize())
}

fn lcg_tid(seed: u32) -> String {
    let mut stream = [0u8; 256];
    let mut s = seed;
    for byte in &mut stream {
        s = s.wrapping_mul(214013).wrapping_add(2531011);
        *byte = ((s >> 16) & 0xFF) as u8;
    }
    let mut digest = {
        let mut h = Md5::new();
        h.update(stream);
        h.finalize()
    };
    let sum = digest[1..16].iter().fold(0u8, |a, b| a.wrapping_add(*b));
    digest[0] = sum;
    hex::encode_upper(&digest[..8])
}

fn search_cookie(now: SystemTime) -> String {
    let since = now.duration_since(UNIX_EPOCH);
    let timestamp = since.as_ref().map(|d| d.as_secs() as i64).unwrap_or(0);
    let full_nanos = since.as_ref().map(|d| d.as_nanos() as u64).unwrap_or(0);
    let ms = (full_nanos / 1_000_000) & 0x1FFFFFF;
    let val = ((timestamp - 1420070400) as u64 | (ms << 32)) | 0x4200000000000000;
    let tid = lcg_tid(full_nanos as u32);
    let age = timestamp - 86400;
    format!("_fz_uniq={val};uniq={val};age={age};tid={tid}")
}

fn companies_from(response: SearchResponse) -> Vec<CompanyResults> {
    response
        .result
        .into_iter()
        .map(|c| CompanyResults {
            company: c.company.clone(),
            results: c
                .results
                .into_iter()
                .map(|s| ServerInfo {
                    company: c.company.clone(),
                    name: s.name,
                    site: s.site,
                    access: s.access,
                    is_demo: s.is_demo,
                })
                .collect(),
        })
        .collect()
}

pub async fn search_mq(company: &str) -> Result<Vec<CompanyResults>> {
    let body = format!("company={company}&code=mt5");
    let full = format!("{body}&signature={}&ver=2", compute_search_signature(&body));
    let response = client()?
        .post(SEARCH_MQ_URL)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "*/*")
        .header("Accept-Language", "en")
        .header("Cookie", search_cookie(SystemTime::now()))
        .body(full)
        .send()
        .await
        .map_err(|e| Error::Connection(e.to_string()))?;
    if !response.status().is_success() {
        return Err(Error::Connection(format!("SearchMQ returned HTTP {}", response.status())));
    }
    let text = response.text().await.map_err(|e| Error::Connection(e.to_string()))?;
    let start = text.find('{').ok_or_else(|| Error::Protocol("no JSON in SearchMQ response".into()))?;
    let parsed: SearchResponse =
        serde_json::from_str(&text[start..]).map_err(|e| Error::Protocol(format!("decode SearchMQ: {e}")))?;
    Ok(companies_from(parsed))
}

pub async fn search_mt5_io(company: &str) -> Result<Vec<CompanyResults>> {
    let mut url = reqwest::Url::parse(SEARCH_MT5_IO).map_err(|e| Error::Protocol(e.to_string()))?;
    url.query_pairs_mut().append_pair("company", company);
    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(|e| Error::Connection(e.to_string()))?;
    if !response.status().is_success() {
        return Err(Error::Connection(format!("mt5.mtapi.io returned HTTP {}", response.status())));
    }
    let parsed: Vec<MtapiIoCompany> = response.json().await.map_err(|e| Error::Protocol(format!("decode mt5.mtapi.io: {e}")))?;
    Ok(parsed
        .into_iter()
        .map(|c| CompanyResults {
            company: c.company_name.clone(),
            results: c
                .results
                .into_iter()
                .map(|s| ServerInfo {
                    company: c.company_name.clone(),
                    name: s.name,
                    site: String::new(),
                    access: s.access,
                    is_demo: false,
                })
                .collect(),
        })
        .collect())
}

pub async fn search_fallback(company: &str) -> Result<Vec<CompanyResults>> {
    let mut url = reqwest::Url::parse(SEARCH_URL).map_err(|e| Error::Protocol(e.to_string()))?;
    url.query_pairs_mut().append_pair("company", company).append_pair("mt5", "true");
    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(|e| Error::Connection(e.to_string()))?;
    if !response.status().is_success() {
        return Err(Error::Connection(format!("search.mtapi.io returned HTTP {}", response.status())));
    }
    let parsed: SearchResponse = response.json().await.map_err(|e| Error::Protocol(format!("decode search: {e}")))?;
    Ok(companies_from(parsed))
}

/// Resolves a server name to its access points, trying SearchMQ, mt5.mtapi.io,
/// then the fallback mirror.
pub async fn find_server(name: &str) -> Result<ServerInfo> {
    let mut last_err: Option<Error> = None;
    for result in [
        search_mq(name).await,
        search_mt5_io(name).await,
        search_fallback(name).await,
    ] {
        match result {
            Ok(companies) => {
                for company in companies {
                    for server in company.results {
                        if server.name.eq_ignore_ascii_case(name) {
                            return Ok(server);
                        }
                    }
                }
            }
            Err(e) => last_err = Some(e),
        }
    }
    match last_err {
        Some(e) => Err(Error::ServerNotFound(format!("{name}: {e}"))),
        None => Err(Error::ServerNotFound(name.to_string())),
    }
}

pub async fn find_server_ips(name: &str) -> Result<Vec<String>> {
    Ok(find_server(name).await?.access)
}

