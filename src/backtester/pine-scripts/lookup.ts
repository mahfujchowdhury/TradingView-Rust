/**
 * Lookup of the converted Pine v6 sources by catalog key.
 *
 * `PINE_SCRIPTS` is the one list of sources: a catalog strategy whose key is
 * there runs that source on PineWASM instead of its PineScript / TypeScript
 * body. The map is built once, so a key added to the list is picked up without
 * changing the catalog entries.
 */
import { PINE_SCRIPTS, type PineScriptSource } from "./index";

const BY_KEY = new Map<string, PineScriptSource>(
  PINE_SCRIPTS.map((script): [string, PineScriptSource] => [script.key, script]),
);

/** The converted Pine source of a catalog strategy key (undefined: it has none). */
export function pineStrategyScript(key: string): PineScriptSource | undefined {
  return BY_KEY.get(key);
}

/** The Pine v6 source a catalog strategy key runs on PineWASM (undefined: its legacy body runs). */
export function pineStrategySource(key: string): string | undefined {
  return BY_KEY.get(key)?.source;
}
