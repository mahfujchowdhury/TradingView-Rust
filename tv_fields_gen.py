r"""Refresh `tv_fields.json` from the tvscreener field enums.

The bridge (`tv_bridge.py`) is standard-library only: it reads the field names
from `tv_fields.json` beside it, so neither tvscreener nor pandas is imported
at runtime. Run this only when TradingView adds fields the bridge should keep
accepting, with the client installed:

    pip install -e C:\Users\Dastro\Downloads\tvscreener
    python tv_fields_gen.py
"""
from __future__ import annotations

import json
import os

from tvscreener.field.bond import BondField
from tvscreener.field.coin import CoinField
from tvscreener.field.crypto import CryptoField
from tvscreener.field.forex import ForexField
from tvscreener.field.futures import FuturesField
from tvscreener.field.stock import StockField

MARKETS = {
    "stock": StockField,
    "crypto": CryptoField,
    "forex": ForexField,
    "bond": BondField,
    "futures": FuturesField,
    "coin": CoinField,
}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tv_fields.json")


def main() -> int:
    fields = {name: sorted({f.field_name for f in enum}) for name, enum in MARKETS.items()}
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(fields, fh, separators=(",", ":"))
    print(f"[tv-fields] wrote {OUT}: " + ", ".join(f"{name}={len(names)}" for name, names in fields.items()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
