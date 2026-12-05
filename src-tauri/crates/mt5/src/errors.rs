//! Errors of the MT5 client.

use thiserror::Error;

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Error)]
pub enum Error {
    #[error("MT5 login was refused: {0}")]
    Auth(String),
    #[error("MT5 broker server {0:?} was not found")]
    ServerNotFound(String),
    #[error("MT5 connection failed: {0}")]
    Connection(String),
    #[error("MT5 request timed out")]
    Timeout,
    #[error("MT5 trade refused (retcode {code}): {message}")]
    Trade { code: i32, message: String },
    #[error("MT5 protocol error: {0}")]
    Protocol(String),
    #[error("MT5 symbol {0:?} was not found")]
    SymbolNotFound(String),
    #[error("MT5 I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("{0}")]
    Other(String),
}
