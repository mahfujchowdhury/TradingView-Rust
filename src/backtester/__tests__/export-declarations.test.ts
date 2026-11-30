import { mkdirSync, writeFileSync } from "node:fs";
import { describe, it } from "vitest";
import { calculateTechnicalRatingsStandard } from "lightweight-charts-indicators";
import { BUILTIN_STRATEGIES } from "../builtins";
import { provideTechnicalRatings } from "../builtins/technical-ratings";
import { brokerProperties, DECLARATION_CHART, runOakScriptStrategy } from "../oakscript";
import { SCRIPT_STRATEGIES } from "../scripts";

provideTechnicalRatings(calculateTechnicalRatingsStandard);

/**
 * Captures the catalog declarations the Strategy Tester reads from the archived JavaScript strategy bodies, so the
 * runtime can keep them after those bodies leave the app. Run in CI with EXPORT_DECLARATIONS=1 and download
 * `.tmp/strategy-declarations.json`; the normal test run skips it.
 */
describe("strategy declaration export", () => {
  it.skipIf(!process.env.EXPORT_DECLARATIONS)("writes every catalog declaration", () => {
    const out: Record<string, unknown> = {};
    for (const [family, strategies] of [
      ["builtin", BUILTIN_STRATEGIES],
      ["script", SCRIPT_STRATEGIES],
    ] as const) {
      for (const strategy of strategies) {
        const { script } = runOakScriptStrategy(strategy.body, [], { chart: DECLARATION_CHART });
        const title = script.metadata.title;
        out[strategy.key] = {
          family,
          name: strategy.source.name,
          author: strategy.source.author,
          title,
          shortTitle: script.metadata.shortTitle ?? title,
          overlay: script.metadata.overlay,
          inputConfig: script.inputConfig,
          defaultInputs: script.defaultInputs,
          properties: brokerProperties(script.strategyConfig!),
          plotConfig: script.plotConfig ?? [],
          hlineConfig: script.hlineConfig,
          fillConfig: script.fillConfig,
          shapeConfig: script.shapeConfig,
          barColorConfig: script.barColorConfig,
          arrowConfig: script.arrowConfig,
          candleConfig: script.candleConfig,
          markerDrawing: script.markerDrawing,
          drawingKinds: script.drawingKinds,
        };
      }
    }
    mkdirSync(".tmp", { recursive: true });
    writeFileSync(".tmp/strategy-declarations.json", `${JSON.stringify(out, null, 2)}\n`);
  });
});
