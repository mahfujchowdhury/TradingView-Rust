<p align="center">
  <img src="docs/assets/logo.png" alt="CandleCraft" width="520">
</p>

# CandleCraft

**Downloads and releases:** [GitHub Releases](https://github.com/mahfujchowdhury/TradingView-Rust/releases)

**An attempt at an open trading app.** CandleCraft is a free, open-source desktop charting application built for speed. It is an open-source alternative to commercial trading software, out in the open for anyone to read, run, and extend.

It is an early work in progress: some features are stubbed or partially wired. Contributions, issues, and ideas are welcome.

![CandleCraft](docs/assets/screenshot.png)

> **Disclaimer:** CandleCraft is an independent project, not affiliated with any commercial trading platform, broker or data provider. It is for charting and research and is **not financial advice**. Trading through a broker plugin you install sends real orders to your broker: you do it at your own risk, CandleCraft is not a broker and does not check your orders. Trading is off until you turn it on, and orders to a live account are confirmed first. Provided "as is", without warranty. See [LICENSE](LICENSE).

> [!NOTE]
> **Market data:** crypto pairs come from the public Binance and Hyperliquid endpoints (no account, no API key, no token).
> Other markets need a gateway token in a build from source (see below).
>
> **Second and minute history is limited to 5 years.** Daily history goes back to 2003.

## Download

Download the installer for your system and run it. Nothing else to set up: no account, no API key, no token. Market data works out of the box.

| OS | Download |
|---|---|
| Windows | [Installer (.exe)](https://github.com/mahfujchowdhury/TradingView-Rust/releases) or [.msi](https://github.com/mahfujchowdhury/TradingView-Rust/releases) |
| macOS (Intel and Apple Silicon) | [Disk image (.dmg)](https://github.com/mahfujchowdhury/TradingView-Rust/releases) |
| Linux | [.AppImage](https://github.com/mahfujchowdhury/TradingView-Rust/releases), [.deb](https://github.com/mahfujchowdhury/TradingView-Rust/releases) or [.rpm](https://github.com/mahfujchowdhury/TradingView-Rust/releases). |

The installers' names carry their version (`CandleCraft_0.5.2_x64-setup.exe`). All versions and release notes: [GitHub Releases](https://github.com/mahfujchowdhury/TradingView-Rust/releases).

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

## Build from source

### Prerequisites

- Rust stable: https://rustup.rs/
- Node.js 22 or newer (npm)
- Tauri system dependencies for your OS: https://v2.tauri.app/start/prerequisites/
  (Windows: MSVC Build Tools and WebView2; Linux: `libwebkit2gtk-4.1-dev` and friends; macOS: Xcode Command Line Tools)

### Get the code

The drawing core is read from a sibling folder, so clone both repositories side by side:

```bash
git clone https://github.com/mahfujchowdhury/TradingView-Rust.git
git clone https://github.com/deepentropy/lightweight-charts-drawing.git
cd TradingView-Rust
npm ci
```

### Market data

Crypto pairs need nothing: the app uses the public Binance and Hyperliquid endpoints.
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
docs/assets/          README images
.github/workflows/    release build
```

## Release

1. The [Prepare release workflow](.github/workflows/prepare-release.yml) bumps `oakscriptjs`, `lightweight-charts-indicators` and the drawing core (`config.drawingRef` in `package.json`) to their latest release, bumps the app version, runs the checks, then commits, tags and pushes to `main`. It runs daily (releases only when a library has a new version) and from the Actions tab with "Run workflow" (also releases new commits since the last tag).
2. The [Release workflow](.github/workflows/release.yml) then builds Windows, macOS and Linux installers into a release for the tag, with notes from the commits, and publishes it once all three are built. A manually pushed version tag (`git tag v0.1.0 && git push origin v0.1.0`) runs the same build.
3. Installed apps (Windows and macOS) find the new version at their next start or within an hour, download it, and offer "Update the app".

The workflow needs the repository secrets `CANDLECRAFT_GATEWAY_TOKEN`, `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (update signing key; its public key is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`).

## Third-party notices

CandleCraft uses [TradingView Lightweight Charts™](https://github.com/tradingview/lightweight-charts), licensed under the Apache License 2.0:

> TradingView Lightweight Charts™  
> Copyright (с) 2025 TradingView, Inc. https://www.tradingview.com/

Emoji images: [Twemoji](https://github.com/jdecked/twemoji) graphics, Copyright 2019 Twitter, Inc and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/) (from the `@twemoji/svg` package).

## License

[MIT](LICENSE)
