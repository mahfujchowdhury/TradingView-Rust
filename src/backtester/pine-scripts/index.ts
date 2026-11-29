/**
 * Pine Script v6 sources of five built-in strategies.
 *
 * Pilot conversion for the PineWASM engine: the sources are bundled as text
 * through Vite's `?raw` imports (no filesystem at runtime), so the same strings
 * can be sent to `candlecraft_pine::run_source`. They are not in the strategy
 * catalog yet. The Rust integration test embeds the same files with
 * `include_str!` and runs them on the engine.
 */
import barUpDnSource from './bar-up-dn.pine?raw';
import bollingerBandsSource from './bollinger-bands.pine?raw';
import ma2CrossSource from './ma2-cross.pine?raw';
import rsiSource from './rsi.pine?raw';
import supertrendSource from './supertrend.pine?raw';

export interface PineScriptSource {
  /** Stable id of the corresponding TypeScript built-in. */
  key: string;
  /** The strategy() title, as the script declares it. */
  title: string;
  /** The Pine v6 source, bundled at build time. */
  source: string;
}

export const PINE_SCRIPTS: readonly PineScriptSource[] = [
  { key: 'bar-up-dn', title: 'Bar up/down strategy', source: barUpDnSource },
  { key: 'ma2-cross', title: 'Two moving averages crossover', source: ma2CrossSource },
  { key: 'rsi', title: 'RSI strategy', source: rsiSource },
  { key: 'bollinger-bands', title: 'Bollinger Bands strategy', source: bollingerBandsSource },
  { key: 'supertrend', title: 'Supertrend strategy', source: supertrendSource },
];
