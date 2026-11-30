/**
 * Pine Script v6 sources of fifty built-in and community strategies.
 *
 * Pilot conversion for the PineWASM engine: the sources are bundled as text
 * through Vite's `?raw` imports (no filesystem at runtime), so the same strings
 * can be sent to `candlecraft_pine::run_source`. They are not in the strategy
 * catalog yet. The Rust integration test embeds the same files with
 * `include_str!` and runs them on the engine.
 */
import barUpDnSource from './bar-up-dn.pine?raw';
import bbMeanReversionSource from './bb-mean-reversion.pine?raw';
import bitcoinSuperflipSource from './bitcoin-superflip.pine?raw';
import bollingerBandsSource from './bollinger-bands.pine?raw';
import btcIntradaySpotSource from './btc-intraday-spot.pine?raw';
import channelBreakoutSource from './channel-breakout.pine?raw';
import chartartBbRsiSource from './chartart-bb-rsi.pine?raw';
import consecutiveUpDownSource from './consecutive-up-down.pine?raw';
import crossingMaAdxSource from './crossing-ma-adx.pine?raw';
import emaCrossRsiAdxSource from './ema-cross-rsi-adx.pine?raw';
import emaMaCrossoverSource from './ema-ma-crossover.pine?raw';
import ewoRsiSource from './ewo-rsi.pine?raw';
import fibonacciCloudSource from './fibonacci-cloud.pine?raw';
import fourWmaTpSlSource from './four-wma-tp-sl.pine?raw';
import greedySource from './greedy.pine?raw';
import hmaCrossoverAtrSource from './hma-crossover-atr.pine?raw';
import insideBarSource from './inside-bar.pine?raw';
import keltnerChannelsSource from './keltner-channels.pine?raw';
import maCrossSource from './ma-cross.pine?raw';
import ma2CrossSource from './ma2-cross.pine?raw';
import macdSource from './macd.pine?raw';
import meanReversionVfSource from './mean-reversion-vf.pine?raw';
import momentumSource from './momentum.pine?raw';
import outsideBarSource from './outside-bar.pine?raw';
import parabolicSarSource from './parabolic-sar.pine?raw';
import pivotExtensionSource from './pivot-extension.pine?raw';
import pivotReversalSource from './pivot-reversal.pine?raw';
import priceChannelSource from './price-channel.pine?raw';
import rbAdxBreakoutSource from './rb-adx-breakout.pine?raw';
import rsiSource from './rsi.pine?raw';
import rsiMeanReversionSource from './rsi-mean-reversion.pine?raw';
import rsiVolumeMacdEmaSource from './rsi-volume-macd-ema.pine?raw';
import stochasticSlowSource from './stochastic-slow.pine?raw';
import supertrendSource from './supertrend.pine?raw';
import supertrendStrategySource from './supertrend-strategy.pine?raw';
import tRasProSource from './t-ras-pro.pine?raw';
import tomukasScaleInSource from './tomukas-scale-in.pine?raw';
import tripleEmaTrendSource from './triple-ema-trend.pine?raw';
import utBotV2Source from './ut-bot-v2.pine?raw';
import voltyExpanCloseSource from './volty-expan-close.pine?raw';
import bollingerBandsDirectedSource from './bollinger-bands-directed.pine?raw';
import technicalRatingsSource from './technical-ratings.pine?raw';
import bullishEngulfingSource from './bullish-engulfing.pine?raw';
import gaussianChannelSource from './gaussian-channel.pine?raw';
import trendStateSource from './trend-state.pine?raw';
import omegaPivotSource from './omega-pivot.pine?raw';
import pivotPointsSource from './pivot-points.pine?raw';
import kwanNrpSource from './kwan-nrp.pine?raw';
import futuresHoursRsiSource from './futures-hours-rsi.pine?raw';
import auroraKamaSource from './aurora-kama.pine?raw';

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
  { key: 'channel-breakout', title: 'Channel breakout strategy', source: channelBreakoutSource },
  { key: 'consecutive-up-down', title: 'Consecutive up/down strategy', source: consecutiveUpDownSource },
  { key: 'inside-bar', title: 'Inside bar strategy', source: insideBarSource },
  { key: 'keltner-channels', title: 'Keltner channels strategy', source: keltnerChannelsSource },
  { key: 'macd', title: 'MACD strategy', source: macdSource },
  { key: 'momentum', title: 'Momentum strategy', source: momentumSource },
  { key: 'ma-cross', title: 'Moving average crossover', source: maCrossSource },
  { key: 'outside-bar', title: 'Outside bar strategy', source: outsideBarSource },
  { key: 'price-channel', title: 'Price channel strategy', source: priceChannelSource },
  { key: 'volty-expan-close', title: 'Volatility expansion-close strategy', source: voltyExpanCloseSource },
  { key: 'rsi-mean-reversion', title: 'RSI Mean Reversion', source: rsiMeanReversionSource },
  { key: 'chartart-bb-rsi', title: 'Bollinger + RSI, Double Strategy (by ChartArt) v1.1', source: chartartBbRsiSource },
  { key: 'ema-ma-crossover', title: 'EMA & MA Crossover Strategy', source: emaMaCrossoverSource },
  { key: 't-ras-pro', title: 'Trend Reversal Alerts Strategy [4H/3M]', source: tRasProSource },
  { key: 'rsi-volume-macd-ema', title: 'RSI, Volume, MACD, EMA Combo', source: rsiVolumeMacdEmaSource },
  { key: 'stochastic-slow', title: 'Stochastic slow strategy', source: stochasticSlowSource },
  { key: 'parabolic-sar', title: 'Parabolic SAR strategy', source: parabolicSarSource },
  { key: 'pivot-extension', title: 'Pivot extension strategy', source: pivotExtensionSource },
  { key: 'pivot-reversal', title: 'Pivot reversal strategy', source: pivotReversalSource },
  { key: 'hma-crossover-atr', title: 'HMA Crossover + ATR + Curvature (Long & Short)', source: hmaCrossoverAtrSource },
  { key: 'four-wma-tp-sl', title: 'Four MA Strategy with TP and SL', source: fourWmaTpSlSource },
  { key: 'ema-cross-rsi-adx', title: 'EMA Cross + RSI + ADX - Strategy V2', source: emaCrossRsiAdxSource },
  { key: 'ewo-rsi', title: 'EWO,RSI advanced Signals Strategy - Exhaustion Filter[Pridarasx]', source: ewoRsiSource },
  { key: 'ut-bot-v2', title: 'UT Bot v2 - ATR Trailing Stop', source: utBotV2Source },
  { key: 'btc-intraday-spot', title: 'BTC Intraday Advanced Spot PRO V6', source: btcIntradaySpotSource },
  { key: 'greedy', title: 'Greedy strategy', source: greedySource },
  { key: 'rb-adx-breakout', title: 'Rob Booker - ADX breakout', source: rbAdxBreakoutSource },
  { key: 'bb-mean-reversion', title: 'Peri Bollinger Mean Reversion V2', source: bbMeanReversionSource },
  { key: 'crossing-ma-adx', title: 'Crossing Moving Averages with ADX Filter)', source: crossingMaAdxSource },
  { key: 'tomukas-scale-in', title: 'Tomukas Scale-In V2', source: tomukasScaleInSource },
  { key: 'triple-ema-trend', title: 'Triple EMA Trend', source: tripleEmaTrendSource },
  { key: 'fibonacci-cloud', title: 'Fib Confluence Scanner', source: fibonacciCloudSource },
  { key: 'bitcoin-superflip', title: 'BTCUSD Supertrend + EMA Trend Filter (1H)', source: bitcoinSuperflipSource },
  { key: 'supertrend-strategy', title: 'SuperTrend STRATEGY', source: supertrendStrategySource },
  { key: 'mean-reversion-vf', title: 'Mean Reversion V-F', source: meanReversionVfSource },
  { key: 'bollinger-bands-directed', title: 'Bollinger Bands strategy directed', source: bollingerBandsDirectedSource },
  { key: 'technical-ratings', title: 'Technical ratings strategy', source: technicalRatingsSource },
  { key: 'bullish-engulfing', title: 'Buy&Sell Bullish Engulfing Strategy [The Quant Science]', source: bullishEngulfingSource },
  { key: 'gaussian-channel', title: 'Gaussian Channel Strategy', source: gaussianChannelSource },
  { key: 'trend-state', title: 'Trend State Strategy', source: trendStateSource },
  { key: 'omega-pivot', title: 'Pivot Strategy [OmegaTools]', source: omegaPivotSource },
  { key: 'pivot-points', title: 'Pivot Points Strategy', source: pivotPointsSource },
  { key: 'kwan-nrp', title: 'Kwan NRP Backtest', source: kwanNrpSource },
  { key: 'futures-hours-rsi', title: 'Futures Trading Hours RSI Strategy', source: futuresHoursRsiSource },
  { key: 'aurora-kama', title: 'Aurora KAMA Trend', source: auroraKamaSource },
];
