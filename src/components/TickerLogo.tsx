/*
 * Ticker logo badge: the symbol's icon (a source URL first, then the bundled
 * logo or the TradingView bridge) or its first letter when no image loads.
 */
import { Show, createEffect, createMemo, createSignal, type JSX } from "solid-js";
import { symbolLogoUrl } from "../data/symbol-logo";

export type TickerLogoProps = {
  /** Full symbol ("NASDAQ:AAPL", "BINANCE:BTCUSDT") or a bare ticker. */
  symbol: string;
  /** Logo the data source already gave (gateway icon, country flag). */
  url?: string | null;
  /** Letter of the fallback badge; defaults to the ticker's first letter. */
  letter?: string;
  /** Badge classes (size, shape, colours). */
  class?: string;
  /** Class on the <img>, when the surface styles the image itself. */
  imgClass?: string;
  /** Class on the fallback letter, when the surface styles it itself. */
  letterClass?: string;
  style?: JSX.CSSProperties;
};

/** First letter of a symbol's ticker ("NASDAQ:AAPL" → "A"). */
export function tickerLetter(symbol: string): string {
  return (symbol.trim().split(":").pop() ?? symbol).charAt(0).toUpperCase();
}

export function TickerLogo(props: TickerLogoProps) {
  const [failed, setFailed] = createSignal(false);
  const src = createMemo(() => props.url || symbolLogoUrl(props.symbol));
  // A new symbol gets a fresh chance even if the previous image failed.
  createEffect(() => {
    src();
    setFailed(false);
  });
  const letter = () => props.letter ?? tickerLetter(props.symbol);
  return (
    <span class={props.class} style={props.style} aria-hidden="true">
      <Show
        when={failed() ? undefined : src()}
        fallback={props.letterClass ? <span class={props.letterClass}>{letter()}</span> : letter()}
      >
        {(url) => <img class={props.imgClass} src={url()} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />}
      </Show>
    </span>
  );
}
