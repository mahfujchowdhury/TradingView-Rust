# CandleCraft

**Downloads and releases:** [GitHub Releases](https://github.com/mahfujchowdhury/Candle_Craft/releases)

**An attempt at an open trading app.** CandleCraft is a free, open-source desktop charting application built for speed. It is an open-source alternative to commercial trading software, out in the open for anyone to read, run, and extend.

It is an early work in progress: some features are stubbed or partially wired. Contributions, issues, and ideas are welcome.

> **Disclaimer:** CandleCraft is an independent project, not affiliated with any commercial trading platform, broker or data provider. It is for charting and research and is **not financial advice**. Trading through a broker plugin you install sends real orders to your broker: you do it at your own risk, CandleCraft is not a broker and does not check your orders. Trading is off until you turn it on, and orders to a live account are confirmed first. Provided "as is", without warranty. See [LICENSE](LICENSE).

> [!NOTE]
> **Market data:** crypto pairs come from public exchange endpoints (no account, no API key, no token).
> Other markets need a gateway token in a build from source (see below).
>
> **Second and minute history is limited to 5 years.** Daily history goes back to 2003.

## Download

The Windows installer is built on GitHub Actions — no local build needed:

1. Open the [Test build (Windows) workflow](https://github.com/mahfujchowdhury/Candle_Craft/actions/workflows/test-build.yml).
2. Click **Run workflow** on `main` (a push to `main` also runs it automatically).
3. Download the **CandleCraft-windows-test** artifact from the finished run and run the `.exe` (or `.msi`) inside it.

That build is unsigned and needs no repository secrets: the app installs and runs, crypto charts work out of the box, and other markets stay empty without a gateway token.

The installers are not signed with a paid certificate:

- **Windows:** SmartScreen may show "Windows protected your PC". Click *More info*, then *Run anyway*.
- **macOS:** the app is ad-hoc signed. On first launch macOS blocks it. Open *System Settings > Privacy & Security* and click *Open Anyway*.

Windows is the main development platform. The macOS and Linux builds are produced by the same code but are less tested.

## Use with a coding agent

A coding agent (Claude Code, Claude Desktop, Codex, Cursor, …) can work with the running app: read your charts, add indicators, write and test scripts, run strategies, draw, screen the market and save screens, manage watchlists, alerts and layouts, read the Community, and take screenshots of the result. To report a bug, it reads the app's diagnostic info (get_diagnostics, also in Settings > About > Copy diagnostic info) for the issue. It cannot place orders or post in the Community.

1. In the app, open *Settings > Coding agents* and tick *Allow coding agents to use CandleCraft*. The app then listens on this computer only (`http://127.0.0.1:47821/mcp`), and only for requests that carry its token.
2. Copy the setup for your agent from the same page. For Claude Code it is one command:

```bash
claude mcp add --transport http candlecraft http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
```

Claude Desktop only starts servers from a command, so its setup bridges to the app with `mcp-remote` (needs Node.js). Add the `candlecraft` entry to `mcpServers` in `claude_desktop_config.json`, keeping the servers already there:

```json
{
  "mcpServers": {
    "candlecraft": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://127.0.0.1:47821/mcp", "--header", "Authorization:${OT_AUTH}"],
      "env": { "OT_AUTH": "Bearer <token>" }
    }
  }
}
```

Claude Desktop connects only when it starts: restart it once the app runs with coding agents allowed.

The agent acts on the chart tab you focused last; every change is an undo step. The app also gives the agent the guides of the scripting, indicator and drawing libraries, so you can ask in plain words, for example "write an indicator that colours the bars by RSI and add it to my chart".

## Scripting

User scripts are **Pine Script v6**. A script is compiled and executed in Rust by PineWASM, natively: the source is not translated to JavaScript and it does not run in a browser worker. The desktop app calls that Rust engine directly; the web build serves the same engine with quotas (source size, bars per run and concurrent runs) so one public server stays responsive.

The built-in indicators are unchanged: they are the JavaScript study library, running on their own worker. Only the scripts you write or edit are Pine. Legacy JavaScript scripts are archived read-only: they can be read and exported, are never converted to Pine silently, and are not the language of new or edited scripts.

PineWASM's licence and source offer are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Build from source

### Prerequisites

- Rust stable: https://rustup.rs/
- Node.js 22 or newer (npm)
- Tauri system dependencies for your OS: https://v2.tauri.app/start/prerequisites/
  (Windows: MSVC Build Tools and WebView2; Linux: `libwebkit2gtk-4.1-dev` and friends; macOS: Xcode Command Line Tools)

### Get the code

The drawing core is vendored in `vendor/lightweight-charts-drawing`, so one clone is enough:

```bash
git clone https://github.com/mahfujchowdhury/Candle_Craft.git
cd Candle_Craft
npm ci
```

### Market data

Crypto pairs need nothing: the app uses public exchange endpoints.
Lists, history and other markets go through the CandleCraft gateway, whose token is compiled into a build.
A source build without one still runs: crypto charts work, the rest is empty.
Copy `.env.example` to `.env` and set `CANDLECRAFT_GATEWAY_TOKEN` only if you need those.
`.env` is gitignored: never commit it.

### Run and build

```bash
npm run tauri dev      # opens the app with hot reload
npm run tauri build -- --no-sign   # installers under src-tauri/target/release/bundle/
```

The first run is slow (cold Rust build, a few minutes). Later runs take seconds.

`--no-sign` skips the signing of the in-app update files, which needs the project's private key. A build without it runs normally.

`src/bindings.ts` is written on each debug run of the app. For a release build from a fresh clone, generate it first with `cargo test --lib export_bindings` in `src-tauri/`. Do not edit it by hand.

## Layout

```
src/                  frontend (window/, components/, data/, styles/, assets/, agent/)
src-tauri/            backend and app config
  crates/pine/        PineWASM engine boundary (user Pine scripts)
vendor/lightweight-charts-drawing/   vendored drawing core, chart bridge and agent guide
.github/workflows/    CI, Windows test build and release builds
```

## GitHub Actions

- **[Test build (Windows)](.github/workflows/test-build.yml)** — builds the unsigned Windows installer (`.exe` / `.msi`) and uploads it as the `CandleCraft-windows-test` artifact. Runs on every push to `main` and from the Actions tab ("Run workflow"). No secrets needed.
- **[CI](.github/workflows/ci.yml)** — Rust tests, Pine strategy sources, TypeScript type check and the unit tests.
- **[Release](.github/workflows/release.yml)** — builds Windows, macOS and Linux installers into a GitHub Release. Runs on a pushed version tag (`v*`) or from the Actions tab. Needs the repository secrets `CANDLECRAFT_GATEWAY_TOKEN` (gateway token compiled into the app), `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (update signing key; its public key is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`).
- **[Prepare release](.github/workflows/prepare-release.yml)** — manual: bumps the version, commits, tags and runs the Release workflow for the tag.

## Third-party notices

CandleCraft draws its charts with [FerroChart](https://ferrochart.com/), licensed under the Apache License 2.0.

Pine scripts run on PineWASM, licensed AGPL-3.0-only. CandleCraft's own code stays under the MIT licence in [LICENSE](LICENSE); a build that includes PineWASM carries the AGPL-3.0-only obligations for it. The pinned revision, the corresponding-source offer and what a distributor must pass on are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Market data: public exchange endpoints. The app is not affiliated with them.
