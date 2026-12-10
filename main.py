"""Run CandleCraft locally against a prebuilt backend — no Rust build on this PC.

The backend (Rust) is built once on GitHub (`.github/workflows/dev-bundle.yml`)
and downloaded as `dev-runtime/candlecraft-server.exe` plus the generated
`src/bindings.ts`. This file only starts that server and opens the UI, like
`main.py` in a Python chart app.

Use it:
    python main.py                 # run the UI already built in dist-web/ (or dev-runtime/web)
    python main.py --dev           # serve src/ with Vite and reload on every edit (no build)
    python main.py --build-web     # make dist-web/ from src/ (UI bundle only, no Rust)
    python main.py --no-window     # serve only; open the URL yourself

Nothing here compiles Rust.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DEV_RUNTIME = ROOT / "dev-runtime"
BUNDLED_WEB = DEV_RUNTIME / "web"
DIST_WEB = ROOT / "dist-web"
CACHE_DIR = ROOT / ".tmp" / "cache"
WEBVIEW_PROFILE = ROOT / ".tmp" / "webview"
DEFAULT_PORT = 8787
VITE_PORT = 1430
TV_BRIDGE_PORT = 8788

# The chart symbol a local run opens on. The project default is a stock; this
# machine's server falls back to Binance/Hyperliquid, so a stock has no data.
DEFAULT_LOCAL_SYMBOL = os.environ.get("CANDLECRAFT_DEFAULT_SYMBOL", "BINANCE:BTCUSDT")

SERVER_CANDIDATES = [
    DEV_RUNTIME / "candlecraft-server.exe",
    ROOT / "candlecraft-server.exe",
    ROOT / "bin" / "candlecraft-server.exe",
    ROOT / "src-tauri" / "target" / "release" / "candlecraft-server.exe",
    ROOT / "src-tauri" / "target" / "debug" / "candlecraft-server.exe",
]


def load_env() -> None:
    """Read the repo .env (gitignored) the way the app does; real env wins."""
    env_file = ROOT / ".env"
    if not env_file.exists():
        return
    for raw in env_file.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def find_server() -> Path | None:
    for path in SERVER_CANDIDATES:
        if path.exists():
            return path
    return None


def static_dir() -> Path:
    """Where the built UI lives: the downloaded bundle first, else dist-web."""
    if (BUNDLED_WEB / "index.html").exists():
        return BUNDLED_WEB
    return DIST_WEB


def build_frontend() -> bool:
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        print("[main] npm not found: install Node.js to bundle the UI.")
        return False
    if not (ROOT / "node_modules").exists():
        print("[main] dependencies are not installed yet. Run: npm ci")
        return False
    print("[main] bundling the UI (Vite only, no Rust): npm run build:web")
    env = os.environ.copy()
    env["VITE_DEFAULT_SYMBOL"] = DEFAULT_LOCAL_SYMBOL
    env["VITE_CRYPTO_WATCHLIST"] = "1"
    proc = subprocess.run([npm, "run", "build:web"], cwd=ROOT, env=env)
    return proc.returncode == 0


def wait_for(url: str, timeout: float) -> bool:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with opener.open(url, timeout=1.5) as res:
                if res.status == 200:
                    return True
        except Exception:
            time.sleep(0.3)
    return False


def server_env(port: int) -> dict[str, str]:
    env = os.environ.copy()
    env["CANDLECRAFT_BIND"] = f"127.0.0.1:{port}"
    env["CANDLECRAFT_STATIC_DIR"] = str(static_dir())
    env["CANDLECRAFT_CACHE_DIR"] = str(CACHE_DIR)
    # A local, single-user run: none of the public-server limits apply.
    env["CANDLECRAFT_RATE_PER_MIN"] = "0"
    env["CANDLECRAFT_MAX_CLIENTS"] = "0"
    env["CANDLECRAFT_MAX_LIVE_SYMBOLS"] = "0"
    # No gateway token: the core falls back to the public Binance/Hyperliquid
    # source. An explicit DATA_PROVIDER in .env still wins.
    return env


def start_process(cmd: list[str], cwd: Path, env: dict[str, str] | None = None) -> subprocess.Popen:
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    return subprocess.Popen(cmd, cwd=cwd, env=env, creationflags=flags)


def start_bridge() -> subprocess.Popen | None:
    """The TradingView data bridge (tv_bridge.py) the dev UI reads live data from."""
    script = ROOT / "tv_bridge.py"
    if not script.exists():
        return None
    base = f"http://127.0.0.1:{TV_BRIDGE_PORT}"
    proc = start_process([sys.executable, str(script), "--port", str(TV_BRIDGE_PORT)], ROOT)
    if wait_for(f"{base}/health", timeout=20):
        print(f"[main] TradingView bridge ready on {base}")
        return proc
    print("[main] the TradingView bridge did not start; the screener, calendar and yield curves stay on demo data.")
    stop_process(proc)
    return None


def stop_process(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        proc.terminate()


def clear_web_cache(profile: Path) -> None:
    """WebView2 keeps UI assets in its HTTP cache between runs; drop only the
    caches, never Local Storage (drawings, settings, theme live there)."""
    for cache in ("Cache", "Code Cache", "GPUCache", "GrShaderCache", "ShaderCache", "Service Worker"):
        for path in profile.rglob(cache):
            shutil.rmtree(path, ignore_errors=True)


def open_window(url: str) -> None:
    try:
        import webview
    except ImportError:
        print("[main] pywebview is not installed (pip install pywebview); opening the default browser.")
        print(f"[main] app: {url}  (Ctrl+C to stop)")
        import webbrowser

        webbrowser.open(url)
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            return

    WEBVIEW_PROFILE.mkdir(parents=True, exist_ok=True)
    clear_web_cache(WEBVIEW_PROFILE)
    webview.create_window(
        "CandleCraft (local)",
        url=url,
        width=1600,
        height=980,
        min_size=(1100, 720),
        background_color="#0f1217",
    )
    webview.start(private_mode=False, storage_path=str(WEBVIEW_PROFILE))


def missing_server_help() -> None:
    print("[main] no prebuilt server found (dev-runtime/candlecraft-server.exe).")
    print("[main] One-time setup, no Rust on this PC:")
    print("        1. GitHub -> Actions -> 'Dev bundle (no local build)' -> Run workflow")
    print("        2. Download the 'candlecraft-dev' artifact (a .zip)")
    print("        3. powershell -ExecutionPolicy Bypass -File .\\install-dev-bundle.ps1 -Zip <file.zip>")
    print("[main] Then: python main.py --dev")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run CandleCraft locally against a prebuilt server (no Rust build).")
    parser.add_argument("--dev", action="store_true", help="serve src/ with Vite hot reload (no build)")
    parser.add_argument("--build-web", action="store_true", help="bundle src/ into dist-web/ (UI only)")
    parser.add_argument("--no-window", action="store_true", help="run the server only")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"server port (default {DEFAULT_PORT})")
    args = parser.parse_args()

    load_env()

    if args.build_web and not build_frontend():
        return 1

    server = find_server()
    if server is None:
        missing_server_help()
        return 1

    if not args.dev:
        built = static_dir()
        if not (built / "index.html").exists():
            print(f"[main] no UI bundle in {built}. Use: python main.py --dev")
            print("       (or make one once with: python main.py --build-web)")
            return 1

    if args.dev and not (ROOT / "node_modules").exists():
        print("[main] the dev server needs the UI dependencies. Run once: npm ci")
        return 1

    print(f"[main] server: {server}")
    base = f"http://127.0.0.1:{args.port}"
    server_proc = start_process([str(server)], ROOT, server_env(args.port))
    vite_proc = None
    bridge_proc = None
    try:
        if not wait_for(f"{base}/api/health", timeout=40):
            print("[main] the server did not answer on /api/health (see its output above).")
            return 1
        print(f"[main] server ready on {base}")

        page = base
        if args.dev:
            npm = shutil.which("npm.cmd") or shutil.which("npm")
            if not npm:
                print("[main] npm not found; cannot start the dev server.")
                return 1
            bridge_proc = start_bridge()
            env = os.environ.copy()
            env["CANDLECRAFT_SERVER"] = base
            env["VITE_DEFAULT_SYMBOL"] = DEFAULT_LOCAL_SYMBOL
            env["VITE_CRYPTO_WATCHLIST"] = "1"
            if bridge_proc:
                env["VITE_TV_BRIDGE"] = f"http://127.0.0.1:{TV_BRIDGE_PORT}"
            # Vite's default host ("localhost") resolves to ::1 only here; the
            # window loads 127.0.0.1, so bind the dev server to IPv4 explicitly.
            vite_proc = start_process([npm, "run", "dev:web", "--", "--host", "127.0.0.1"], ROOT, env)
            page = f"http://127.0.0.1:{VITE_PORT}"
            print(f"[main] waiting for Vite on {page} ...")
            if not wait_for(page, timeout=180):
                print("[main] Vite did not start; check its output above.")
                return 1
            print("[main] dev server ready: edits in src/ reload the window, no build")

        if args.no_window:
            print(f"[main] serving at {page} (Ctrl+C to stop)")
            while True:
                time.sleep(1)
        else:
            print(f"[main] opening {page}")
            open_window(page)
        return 0
    except KeyboardInterrupt:
        return 0
    finally:
        stop_process(vite_proc)
        stop_process(bridge_proc)
        stop_process(server_proc)


if __name__ == "__main__":
    sys.exit(main())
