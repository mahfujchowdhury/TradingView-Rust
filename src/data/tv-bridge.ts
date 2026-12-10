/*
 * The local TradingView bridge (tv_bridge.py). `main.py --dev` starts it and
 * gives Vite its URL as VITE_TV_BRIDGE; without it (the desktop app, a plain
 * build) the features keep their demo data.
 */
const raw = import.meta.env.VITE_TV_BRIDGE as string | undefined;

/** Base URL of the bridge, null when the app has none. */
export const TV_BRIDGE: string | null = raw ? raw.replace(/\/+$/, "") : null;

async function read<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`tv bridge: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export const bridgeGet = <T>(path: string): Promise<T> => fetch(`${TV_BRIDGE}${path}`, { headers: { Accept: "application/json" } }).then(read<T>);

export const bridgePost = <T>(path: string, body: unknown): Promise<T> =>
  fetch(`${TV_BRIDGE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  }).then(read<T>);
