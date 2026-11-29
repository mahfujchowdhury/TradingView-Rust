---
last_mapped_commit: c632299d19a5849bb2b13cef86e725b8157b8c9d
last_mapped_at: 2026-11-29
---
# Technology Stack

**Analysis Date:** 2026-11-29

## Languages

**Primary:**
- TypeScript 5.6.3 (declared `~5.6.2`) - the whole frontend (`src/**/*.ts`, `src/**/*.tsx`); `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` in `tsconfig.json`
- Rust (stable, edition 2021) - desktop shell and backend (`src-tauri/src/`), shared data crate (`src-tauri/crates/core/`), web server crate (`src-tauri/crates/server/`)

**Secondary:**
- JavaScript (ESM `.mjs`) - build and tooling scripts under `scripts/` (`scripts/i18n.mjs`, `scripts/i18n-walk.mjs`, `scripts/indicator-manifest-plugin.mjs`, `scripts/patch-chart-library.mjs`)
- CSS - Tailwind v4 through `@tailwindcss/vite`; global styles in `src/styles/` (including `src/styles/rtl.css`)
- Python / MQL5 / C# - only inside optional plugin packages (`plugins/template/plugin.py`, `plugins/mt5/*.mq5`, `plugins/ninjatrader/*.cs`); CandleCraft ships no plugin code
- SQL - Cloudflare D1 migrations for the Community site (`deploy/community/migrations/*.sql`)

## Runtime

**Environment:**
- Desktop: Tauri 2 webview (WebView2 on Windows, WKWebView on macOS, WebKitGTK on Linux)
- Frontend tooling: Node.js 22 or newer (README "Prerequisites"); CI pins Node 24 (`.github/workflows/ci.yml`)
- Web build: Docker image on a Cloudflare Container, from `src-tauri/crates/server/Dockerfile`

**Package Manager:**
- npm, lockfile committed: `package-lock.json` (`npm ci` in CI and `package.json` `check:lock`)
- Cargo workspace with one lockfile and one `target/` at `src-tauri/`

## Frameworks

**Core:**
- SolidJS 1.9.13 - UI (`src/App.tsx`, `src/window/`), aliased JSX via `jsxImportSource: "solid-js"`
- Vite 6.4.3 + `vite-plugin-solid` 2.11 - dev server and bundling (`vite.config.ts`)
- Tauri 2 (`tauri` 2, `tauri-build` 2, `@tauri-apps/cli` 2.12.3) - desktop shell; config `src-tauri/tauri.conf.json`
- Tailwind CSS 4.3.0 - styling through `@tailwindcss/vite`
- Monaco Editor 0.55.1 - the OakScript editor (`src/window/oakscript/monaco-setup.ts`, `OakScriptEditor.tsx`)

**Testing:**
- Vitest 5.0.4 - unit tests; config `vitest.config.ts`, tests in `src/**/__tests__/**/*.test.ts`
- Cargo test - Rust unit tests (`cd src-tauri && cargo test --lib`), including `export_bindings` in `src-tauri/src/lib.rs`

**Build/Dev:**
- `axum` 0.8 - the web server and the local MCP endpoint
- `specta` / `tauri-specta` 2.0.0-rc.25 + `specta-typescript` 0.0.12 - generated `src/bindings.ts`
- `esbuild` (via Vite) with `charset: "ascii"` for the large indicator chunks
- Wrangler 4.x - Cloudflare deployment (`deploy/cloudflare/wrangler.jsonc`, `deploy/community/wrangler.jsonc`)

## Key Dependencies

**Critical:**
- `lightweight-charts` 5.3.0 - aliased in `vite.config.ts`, `tsconfig.json` and `vitest.config.ts` to the FerroChart adapter `src/chart-engine/ferro/lightweight-charts.ts`; the engine itself is `@ferrochart/core` 0.6.0
- `lightweight-charts-indicators` 0.27.6 - ~1,900 built-in studies; loaded lazily through `lightweight-charts-indicators/loader` (`src/window/chart/indicators/registry.ts`, `study-worker-host.ts`)
- `oakscriptjs` 0.24.0 - current user-script engine (JavaScript OakScript with a Pine Script v6 style API); used by `src/window/oakscript/`, `src/backtester/`, `src/data/alert-studies.ts`, `src/data/script-screener.ts`
- `@ferrochart/core` 0.6.0 - chart engine behind the `lightweight-charts` adapter
- `monaco-editor` 0.55.1 - script editor
- `acorn` 8.19.0 - JavaScript parsing for script analysis/agent tooling
- `fancy-canvas` 2.1.0 - canvas utilities used by the chart engine
- `flag-icons` 7.5.0 - country flags (`src/data/country-flags.ts`)

**Infrastructure (Rust):**
- `tokio` 1.52.3 - async runtime across desktop, core and server
- `reqwest` 0.12 (core: `json`, `gzip`, `socks`; desktop: no defaults) - HTTP; `reqwest_updater` (package `reqwest` 0.13, `socks`) for updater proxy support
- `tokio-tungstenite` 0.24 with `native-tls` - market-data WebSocket; `tokio-socks` 0.5 - SOCKS5 proxy
- `serde` / `serde_json` - all serialization and the JSON-RPC protocols
- `specta` / `tauri-specta` - typed commands and events into `src/bindings.ts`
- `chrono` 0.4.44, `chrono-tz` 0.10 - dates and exchange time zones
- `axum` 0.8 - MCP endpoint (`src-tauri/src/agent.rs`) and the web server (`src-tauri/crates/server/src/main.rs`)
- `keyring` 3 - proxy password, Community session and plugin secrets in the OS credential store (`windows-native`, `apple-native`, Linux `async-secret-service`)
- `tauri-plugin-store` 2 - durable key/value storage behind `src/data/kv.ts`
- `tauri-plugin-updater` 2 + `minisign-verify` 0.2 - in-app updates (`src-tauri/src/app_update.rs`)
- `tauri-plugin-deep-link` 2 + `tauri-plugin-single-instance` 2 - `candlecraft://` links
- `sha2`, `zip`, `tar`, `flate2`, `sysinfo` 0.37 - local AI model download/verification (`src-tauri/src/local_model.rs`)
- `arboard` 3 - clipboard in the native menu (`src-tauri/src/app_menu.rs`)

## Rust Workspace Layout

`src-tauri/Cargo.toml` declares both the app package `candlecraft` (lib `candlecraft_lib`, crate-type `staticlib`, `cdylib`, `rlib`) and the workspace:

```toml
[workspace]
members = ["crates/core", "crates/server"]
```

- `src-tauri/crates/core` (`candlecraft-core`, feature `tauri`) - market data, history, screener, alerts, plugin hub, and the command bodies shared by desktop and web
- `src-tauri/crates/server` (`candlecraft-server`) - axum HTTP+WebSocket server for the web build
- The desktop crate depends on `candlecraft-core` with the `tauri` feature; the server depends on it without it (no window system)

### Command / serving pattern

- Shared command bodies and argument structs: `src-tauri/crates/core/src/commands.rs`
  - `pub const SERVED: &[&str]` lists the commands the web server answers; tests assert each is also a desktop command and that the server routes exactly that list
  - `pub mod args` holds the camelCase `Deserialize` structs as the bindings send them
- Desktop registration: `specta_builder()` in `src-tauri/src/lib.rs` with `collect_commands![...]`; the module `src-tauri/src/commands/*` (e.g. `history.rs`, `ticker.rs`, `realtime.rs`) wraps core calls as Tauri commands
- Bindings export: `cargo test --lib export_bindings` writes `src/bindings.ts` (git-ignored, generated)
- Web routing: `src-tauri/crates/server/src/invoke.rs` maps `POST /api/invoke/<command>` onto `candlecraft_core::commands`, returning core errors as 4xx/5xx
- Adding a command: implement in `src-tauri/src/`, list it in `specta_builder()`, run `cargo test --lib export_bindings`; to serve it on the web too, put the body in `candlecraft_core::commands`, add it to `SERVED` and route it in `invoke.rs`

## Script Engine Migration (planned: oakscriptjs -> PineWASM)

**Current state (2026-11-29):**
- `oakscriptjs` is a **direct dependency** of the app (`package.json` `"oakscriptjs": "^0.24.0"`) **and a peer dependency** of `lightweight-charts-indicators` (`peerDependencies: { "oakscriptjs": ">=0.16.0 <0.25.0" }`, 0.27.6). `package.json` pins the peer through `"overrides": { "lightweight-charts-indicators": { "oakscriptjs": "$oakscriptjs" } }`; the lockfile carries the peer range at `package-lock.json:2542`
- It cannot simply be deleted: the indicator library's prebuilt loader chunks import it. In `node_modules/lightweight-charts-indicators/dist/loader/chunks`, **1,701 of 1,834 chunks** mention `oakscriptjs` and every study chunk begins with `import { ta, Series, callsite, ... } from "oakscriptjs"` (verified on `1-2-3-pattern-MK7QDF7L.js`). The library externalizes it in its own build (`--external:oakscriptjs`), so the app must keep providing it
- App-side consumers: `src/window/oakscript/engine.ts` (worker host, watchdog), `src/window/oakscript/oakscript-worker.ts`, `src/backtester/oakscript.ts`, `src/backtester/pine.ts`, `src/data/oakscript-store.ts`, `src/data/alert-studies.ts`, `src/data/script-screener.ts`, `src/agent/guide.ts` (serves the library's `skills/**/*.md` as MCP resources)

**Planned state:**
- Target engine: PineWASM, real Pine Script v6
- npm package: `@aiedge/pinewasm` (not yet installed; `node_modules/@aiedge` is absent and no `pinewasm` string exists in the repo)
- Rust crate: `pinewasm_compiler` (to be added to the Cargo workspace/dependencies)
- Licensing: `@aiedge/pinewasm` is **AGPL-3.0-only** while CandleCraft is **MIT** (`LICENSE`, `package.json` `"license": "MIT"`, both Cargo manifests). The user accepted the AGPL terms for this dependency; record the obligation in release notes and keep the AGPL component separable
- Migration constraint: keep `oakscriptjs` installed for the indicator library's peer dependency and its 1,701 loader chunks until that library moves off it; PineWASM can run user scripts alongside without removing the existing engine

## Configuration

**Environment:**
- `.env.example` (contents are placeholders only): `CANDLECRAFT_GATEWAY_TOKEN`, optional `DATA_PROVIDER=gateway`
- `CANDLECRAFT_GATEWAY_TOKEN` is compiled in by `src-tauri/build.rs`/the gateway module; a build without it reads it at run time (web server) and has no market data otherwise
- Frontend build-time vars: `VITE_APP_VERSION` (from `tauri.conf.json`), `VITE_POSTHOG_KEY`, `VITE_COMMUNITY_URL`, `CANDLECRAFT_SERVER` (dev proxy target)
- Runtime build stamp: `CANDLECRAFT_BUILD_DATE` (overrides the UTC build date in `src-tauri/build.rs`)
- Server runtime: `CANDLECRAFT_BIND`, `CANDLECRAFT_PUBLIC_URL`, `CANDLECRAFT_ALLOWED_ORIGINS`, `CANDLECRAFT_STATIC_DIR`, `CANDLECRAFT_CACHE_DIR`, `CANDLECRAFT_RATE_PER_MIN`, `CANDLECRAFT_RATE_BURST`, `CANDLECRAFT_MAX_CLIENTS`, `CANDLECRAFT_MAX_LIVE_SYMBOLS` (documented in `src-tauri/crates/server/src/main.rs`)
- Secrets live in the OS credential store (`keyring`) or a git-ignored `.env`; never in the repo

**Build:**
- `src-tauri/tauri.conf.json`: `devUrl` `http://localhost:1420`, `frontendDist` `../dist`, `beforeDevCommand: npm run dev`, `beforeBuildCommand: npm run build`, `bundle.targets: "all"`, `createUpdaterArtifacts: true`
- Tauri CSP: **`"security": { "csp": null }`** in `src-tauri/tauri.conf.json` (no Content-Security-Policy is applied)
- `vite.config.ts`: three modes — default desktop, `web` (aliases `@tauri-apps/*` to `src/web/*`, `/api` proxy to `CANDLECRAFT_SERVER` default `http://127.0.0.1:8787`, `outDir: dist-web`), `community` (root `src/community-site`, `outDir deploy/community/site`)
- Path aliases: `lightweight-charts` -> FerroChart adapter, `lightweight-charts-drawing/core` and `/runtime` -> sibling checkout `../lightweight-charts-drawing/src/*` (also in `tsconfig.json` paths and `vitest.config.ts`)
- Vitest: `environment: "node"`, `testTimeout: 60_000`, includes `src/**/__tests__/**/*.test.ts`, and stubs `src/bindings.ts` when absent (`src/__tests__/bindings-stub.ts`)

## Build Commands

```bash
npm ci                                   # install (runs scripts/patch-chart-library.mjs postinstall)
npm test                                 # vitest run
npx tsc --noEmit -p tsconfig.json        # type check
cd src-tauri && cargo test --lib         # Rust tests; also regenerates src/bindings.ts
npm run tauri dev                        # desktop app with hot reload
npm run build                            # frontend bundle into dist/
npm run dev:web / build:web              # web build (dist-web/, server at 127.0.0.1:8787)
npm run dev:community / build:community  # Community panel site
npm run i18n:extract | report | prune | missing | merge | walk
```

## Platform Requirements

**Development:**
- Windows is the main development platform (CI runs `windows-latest`)
- Rust stable, Node.js 22+, Tauri system prerequisites (MSVC build tools + WebView2 on Windows, `libwebkit2gtk-4.1-dev` on Linux, Xcode CLT on macOS)
- The drawing core must be checked out as a sibling directory `../lightweight-charts-drawing` at the tag in `package.json` `config.drawingRef` (`v0.11.1`)

**Production:**
- Desktop bundles for Windows (`.exe`, `.msi`), macOS (`.dmg`, ad-hoc signed), Linux (`.AppImage`, `.deb`, `.rpm`)
- Web: `dist-web` static assets + `candlecraft-server` container on Cloudflare (`deploy/cloudflare/`, `demo.candlecraft.markets`)
- Community: Cloudflare Worker + D1 (`deploy/community/`)

---

*Stack analysis: 2026-11-29*
