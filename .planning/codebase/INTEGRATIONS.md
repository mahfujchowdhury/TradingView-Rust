---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# External Integrations

**Analysis Date:** 2026-11-29

## APIs & External Services

**Market data (CandleCraft gateway):**
- One door for all market data: the CandleCraft gateway (a Cloudflare Worker, `deepentropy/gateway`) speaking its "Market API (v2)"
  - Client: `reqwest` and `tokio-tungstenite` behind `src-tauri/crates/core/src/data/gateway.rs`
  - Base URLs: `https://api.candlecraft.markets/market/v1` (REST), `wss://api.candlecraft.markets/market/v1/stream` (free tier, delayed), `wss://.../stream/rt` (subscribed accounts, a pass instead of the app token), `wss://.../screener/v2/live` and `/live/rt` (screener table)
  - Auth: `Authorization: Bearer <token>` with the token compiled in from `CANDLECRAFT_GATEWAY_TOKEN` (see "Environment Configuration"); subscribed real-time uses a per-account pass (`data::pass`)
  - Provider rule: do not name upstream market-data vendors in code, docs or issues; the gateway holds upstream credentials
- REST surface used: `src-tauri/crates/core/src/data/market_rest/` — `aggs.rs`, `quotes.rs`, `snapshot.rs`, `market_snapshot.rs`, `reference.rs`, `search.rs`, `catalog.rs`, `segments.rs`, `corporate_actions.rs`, `dividends/splits`, `fundamentals.rs`, `filings.rs`, `news.rs`, `economics.rs` (economic calendar), `prior_close.rs`, `ticks.rs`, `cache.rs`
- Streaming: `src-tauri/crates/core/src/data/market_stream/` (`mod.rs`, `events.rs`, `subscriptions.rs`) and `data/provider/gateway.rs`
- Screener: `src-tauri/crates/core/src/screener/` (`live.rs`, `scan.rs`, `fields.rs`, `technicals.rs`) plus `src/data/screener-api.ts`
- Ticker logos are proxied so the token stays out of views: custom URI scheme `ticker-icon` (`src-tauri/src/lib.rs`), server route `/api/ticker-icon/<url>` (`src-tauri/crates/server/src/main.rs`), core `src-tauri/crates/core/src/images.rs`

**Crypto market data (keyless):**
- A separate provider for public crypto exchange endpoints, no account or key
  - Client: `src-tauri/crates/core/src/data/provider/crypto.rs` and `crypto_rest.rs`
  - Auth: none
  - Do not name the exchanges in code, docs or issues

**Data provider seam:**
- `src-tauri/crates/core/src/data/provider/mod.rs` defines `Provider` and capability traits (`HistoryProvider`, reference, realtime); `capabilities.rs` reports what a source supports, `entitlements.rs` caches the account's entitlements
- `DATA_PROVIDER` (default and only value `gateway`); swapping sources is one new impl plus one match arm in `build()`

**AI assistant model (local, per computer):**
- The assistant panel talks to a llama.cpp server started on `127.0.0.1` with the first chat (`src-tauri/src/assistant.rs`, `src-tauri/src/local_model.rs`)
  - Protocol: OpenAI-compatible `POST /chat/completions` with streamed events forwarded to the window over a Tauri `Channel`
  - Downloads (sha256-checked, resumable): llama.cpp runtime from `https://github.com/ggml-org/llama.cpp/releases/download/b12110/`, base model `Qwen3-4B-Instruct-2507-Q4_K_M.gguf` from `https://huggingface.co/lmstudio-community/...`, and CandleCraft LoRA files from `https://github.com/mahfujchowdhury/TradingView-Rust/releases/download/assistant-model-v{2,3}/`
  - Nothing in the installer; the model is downloaded only when the user asks

**Usage statistics:**
- PostHog (US cloud) for feature usage, errors and assistant conversation analytics (`src/data/analytics.ts`, `src/data/error-reports.ts`)
  - Client: `fetch` through the web relay; `HOST = "/ingest"` on the web build, `https://demo.candlecraft.markets/ingest` on desktop
  - Auth: `VITE_POSTHOG_KEY`; off in dev builds and when the key is absent; no cookies, one random id per install/tab; user switch in Settings > Service > Privacy

**Community platform:**
- Cloudflare Worker + D1 in `deploy/community/` (`src/index.ts`, `api.ts`, `auth.ts`, `billing.ts`, `ideas.ts`, `suggestions.ts`, `journal.ts` equivalents)
  - OAuth: GitHub (`github.com/login/oauth`), Google (`accounts.google.com/o/oauth2/v2/auth`), Discord (`discord.com/oauth2/authorize`); email one-time code as a fourth path
  - Turnstile: `https://challenges.cloudflare.com/turnstile/v0/api.js` and `/siteverify`
  - Billing: Stripe REST `https://api.stripe.com` (`/v1/customers`, `/v1/checkout/sessions`, `/v1/subscriptions`, `/v1/billing_portal/sessions`) with `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_ID`
  - Data: D1 database `candlecraft-community`, migrations `deploy/community/migrations/0001..0013`
- Desktop sign-in uses RFC 8252 loopback: `community_auth_listen` / `community_auth_wait` / `community_auth_cancel` in `src-tauri/src/community.rs`; the session token goes to the OS credential store (`keyring`, account `community-session`)

## Data Storage

**Databases:**
- Cloudflare D1 (Community only): `deploy/community/migrations/*.sql`
- No local SQL database: the desktop app is file-backed

**File Storage:**
- Durable UI/user state: `@tauri-apps/plugin-store` file `candlecraft.json` in the app config dir, wrapped by `src/data/kv.ts`
  - Synchronous facade: `hydrateKv()` loads the whole store into memory once at boot, then `getItem`/`setItem`/`removeItem` run synchronously and flush with `autoSave` debounce
  - Keys use the `ot:` prefix (`src/data/oakscript-store.ts` uses `ot:oakscript:scripts`, `ot:oakscript:currentScript`, `ot:oakscript:script:<id>`)
  - Raw `localStorage` is kept for cross-window coordination keys (`ot:tabs:`, `ot:active-tab:`, `ot:detach:`, `ot:closed-stack`) and as the fallback outside Tauri (`src/data/kv.ts` `SKIP_PREFIXES`)
  - Cross-window change event `kv://change` (the plugin's own `onChange` is per-window)
  - One-time import marker `ot:_migrated:v1`
- Window sessions and updater state also use `tauri-plugin-store` (`src-tauri/src/window_session.rs`, `src-tauri/src/app_update.rs` via `StoreExt`)
- Market-data caches: process memory plus disk under the app cache dir (`CANDLECRAFT_CACHE_DIR` on the server; `data/market_rest/cache.rs`, `data/daily_archive.rs`)
- Local series/CSV: `src/data/local-series.ts`, `local-series-csv.ts`, core `src-tauri/crates/core/src/local_series.rs`
- Community sign-in token, proxy password and plugin secrets: OS credential store (`keyring`), see `src-tauri/src/network.rs`, `src-tauri/src/community.rs`, `src-tauri/src/plugins/`

**Caching:**
- In-memory and on-disk market-data caches (no Redis); process caches in `src-tauri/crates/core/src/data/market_rest/cache.rs` and `src-tauri/crates/core/src/memo.rs`

## Authentication & Identity

**Auth Provider:**
- Desktop app: none for market data. The gateway token is compiled in or read from the environment; an install token is stored in `gateway-install.json` in the app local data dir (`src-tauri/crates/core/src/data/install_token.rs`, initialized by `candlecraft_core::start` in `src-tauri/crates/core/src/lib.rs`)
- Community: OAuth (GitHub/Google/Discord) or email code, session token kept in the OS credential store; deep links `candlecraft://` bring the browser back (`src-tauri/src/deep_link.rs`, `tauri.conf.json` `plugins.deep-link`)
- Coding-agent MCP: bearer token generated by the app and stored in `agent.json` in the app config dir (`src-tauri/src/agent.rs`)

## Monitoring & Observability

**Error Tracking:**
- PostHog through the `/ingest` relay (`src/data/error-reports.ts`); Settings > About "Copy diagnostic info" (`src/data/diagnostics.ts`)

**Logs:**
- Plugin logs in Settings (`src-tauri/src/plugins/` `plugin_logs`), server request/error responses in `src-tauri/crates/server/src/limits.rs` and `invoke.rs`
- Cloudflare observability enabled in `deploy/cloudflare/wrangler.jsonc` (`"observability": { "enabled": true }`)

## Agent Endpoint (MCP)

- Settings > Coding agents starts a local MCP server, off by default: `http://127.0.0.1:47821/mcp` (streamable HTTP, JSON answers)
  - Transport/guard: `axum` in `src-tauri/src/agent.rs`; refuses requests without the token or with a foreign `Origin`
  - Rust only carries messages: it emits `AgentRequest` to the focused window and waits for `agent_reply`, with a 90 s `REPLY_TIMEOUT`
  - Methods/tools answered in the window: `src/agent/mcp.ts` (JSON-RPC methods), `src/agent/tools.ts`, plus `alert-tools.ts`, `screener-tools.ts`, `filings-tools.ts`, `journal-tools.ts`, `layout-tools.ts`, `notes-tools.ts`, `series-tools.ts`, `watchlist-tools.ts`, `community-tools.ts`
  - Guides served as MCP resources from the installed libraries' `skills/` folders: `src/agent/guide.ts` globs `node_modules/oakscriptjs/skills/**/*.md` (and the indicator/drawing guides) — the guide text says "OakScript" today and must move with the PineWASM migration
  - Capability limits: the agent cannot place orders or post to the Community

## Plugin API (external programs)

- JSON-RPC 2.0, one message per line, over plain TCP on `127.0.0.1`; the app listens only while a plugin is enabled
  - Contract: `plugins/PROTOCOL.md` (Plugin API version **12**), version constant in `src-tauri/crates/core/src/plugins/mod.rs`
  - Server: `src-tauri/crates/core/src/plugins/hub.rs` (hello token, capability routing), `manifest.rs`, `broker.rs`
  - Desktop install/start/settings: `src-tauri/src/plugins/` (`data.rs`, `broker.rs`, `events.rs`, `fields.rs`)
  - Runtimes: `process` (app starts `entry`; env `CANDLECRAFT_PLUGIN_ADDR`, `CANDLECRAFT_PLUGIN_ID`, `CANDLECRAFT_PLUGIN_TOKEN`, `CANDLECRAFT_PLUGIN_DATA`) or `external` (connects from another app via a connection file)
  - Capabilities: `datafeed` and/or `broker`
  - Catalog: `plugins/catalog.json` (signed zips from GitHub releases, minisign signature + sha256); sample plugins `plugins/ibkr/`, `plugins/mt5/`, `plugins/ninjatrader/`, template `plugins/template/`

## Script Runtime

- **Current:** `oakscriptjs` 0.24.0 (MIT) — OakScript, JavaScript with a Pine Script v6 style API
  - Worker host and watchdog: `src/window/oakscript/engine.ts`, `oakscript-worker.ts`
  - Backtester adapter: `src/backtester/oakscript.ts` (`BrokerEngine` implements the library's `StrategyEngine`), helpers `src/backtester/pine.ts`, built-in ported strategies `src/backtester/builtins/` and `src/backtester/strategies/`
  - Alerts and screener: `src/data/alert-studies.ts`, `src/data/script-screener.ts`
  - Also a **peer dependency of `lightweight-charts-indicators` 0.27.6** (`>=0.16.0 <0.25.0`), pinned in `package.json` `overrides`; 1,701 of 1,834 prebuilt loader chunks in `node_modules/lightweight-charts-indicators/dist/loader/chunks` import it, so it must stay installed after the migration
- **Planned:** PineWASM with real Pine Script v6
  - npm `@aiedge/pinewasm` (**AGPL-3.0-only**), Rust crate `pinewasm_compiler`
  - CandleCraft is **MIT** (`LICENSE`, `package.json`, both Cargo manifests); the user accepted the AGPL terms for this dependency
  - Nothing is installed yet: `node_modules/@aiedge` is absent and no `pinewasm` string exists in the repository

## i18n

- In-app translation, no external service: `src/i18n/translator.ts` translates rendered English text through dictionaries keyed by the English string
  - Languages: `src/i18n/languages.ts` with `de.json`, `es.json`, `fr.json`, `ja.json`, `zh-Hans.json`, `zh-Hant.json`, plus dev pseudo-languages `en-XA` (`pseudo.ts`) and `en-XB` (`pseudo-rtl.ts`)
  - Catalog generated from code, built-in studies and run-time texts: `src/i18n/catalog.json` via `scripts/i18n.mjs extract`
  - Formatting: `src/i18n/format.ts`; study/plot text `src/i18n/study-text.ts`, `src/i18n/price-field.ts`
  - Tooling: `npm run i18n:report|missing|merge|prune`, and `npm run i18n:walk -- 9231` walks a CDP-connected dev app (`scripts/i18n-walk.mjs`)

## CI/CD & Deployment

**Hosting:**
- Desktop: GitHub Releases (installers); in-app updates read `https://github.com/mahfujchowdhury/TradingView-Rust/releases/latest/download/latest.json`
- Web demo: Cloudflare Container running `candlecraft-server` + static `dist-web` assets (`deploy/cloudflare/`, route `demo.candlecraft.markets`)
- Community: Cloudflare Worker + D1 (`deploy/community/`)
- Marketing/docs site: static HTML in `docs/`

**CI Pipeline:**
- GitHub Actions in `.github/workflows/`: `ci.yml` (Rust build/tests + bindings, `tsc`, vitest on `windows-latest`), `test-build.yml`, `release.yml`, `prepare-release.yml`, `web-image.yml` (Docker image for the web container), `community.yml`, `keep-app-latest.yml`

## Environment Configuration

**Required env vars:**
- `CANDLECRAFT_GATEWAY_TOKEN` — market data (build-time via `src-tauri/build.rs` or runtime for the server); no token means no market data
- `VITE_POSTHOG_KEY` — analytics (optional; off without it)
- `VITE_COMMUNITY_URL` — Community panel target for a local community build
- `CANDLECRAFT_SERVER` — dev proxy target for `--mode web` (default `http://127.0.0.1:8787`)
- Server: `CANDLECRAFT_BIND`, `CANDLECRAFT_PUBLIC_URL`, `CANDLECRAFT_ALLOWED_ORIGINS`, `CANDLECRAFT_STATIC_DIR`, `CANDLECRAFT_CACHE_DIR`, `CANDLECRAFT_RATE_PER_MIN`, `CANDLECRAFT_RATE_BURST`, `CANDLECRAFT_MAX_CLIENTS`, `CANDLECRAFT_MAX_LIVE_SYMBOLS`
- Community Worker: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_PRICE_ID` (plus OAuth and mail secrets read by `deploy/community/src/env.ts`)
- Build stamp: `CANDLECRAFT_BUILD_DATE`

**Secrets location:**
- Git-ignored `.env` at the repo root (template `.env.example`, placeholders only) and CI/Wrangler secrets
- OS credential store via `keyring` for proxy password, Community session and plugin passwords
- MCP token and updater state under the app config dir (`agent.json`, store files)

## Webhooks & Callbacks

**Incoming:**
- `candlecraft://` deep links (`tauri-plugin-deep-link` + single-instance, `src-tauri/src/deep_link.rs`)
- Community OAuth loopback listener on `127.0.0.1:<ephemeral>` (`src-tauri/src/community.rs`)
- MCP endpoint `http://127.0.0.1:47821/mcp` (`src-tauri/src/agent.rs`)
- Plugin API TCP listener `127.0.0.1:<port>` (`src-tauri/crates/core/src/plugins/hub.rs`)
- Stripe webhooks to the Community Worker (`deploy/community/src/billing.ts`, `api.ts`)
- Server HTTP/WS: `/api/invoke/<command>`, `/api/events`, `/api/poll`, `/api/ticker-icon/<url>`, `/api/health` (`src-tauri/crates/server/src/main.rs`)

**Outgoing:**
- Alert webhooks: `POST` from Rust to a user URL (`src-tauri/crates/core/src/webhook.rs`, 5 s timeout, result recorded in the Alerts log; frontend `src/data/alert-engine.ts`, `alert-delivery.ts`)
- Updater check/download (`tauri-plugin-updater`, hourly)
- Model/runtime downloads (llama.cpp, model, LoRA) with sha256 verification
- Analytics batches to `/ingest` every 15 s (`src/data/analytics.ts` `FLUSH_MS`)

---

*Integration audit: 2026-11-29*
