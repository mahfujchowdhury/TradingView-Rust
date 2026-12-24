import { describe, expect, it } from "vitest";
import production from "../../../../node_modules/lightweight-charts/dist/lightweight-charts.production.mjs?raw";
import development from "../../../../node_modules/lightweight-charts/dist/lightweight-charts.development.mjs?raw";
import ferroCompat from "../../../../node_modules/@ferrochart/core/lightweight-charts.js?raw";

// scripts/patch-chart-library.mjs (postinstall): ending a price-axis drag that never started leaves a chart drag's
// price-range snapshot alone (else every later chart drag throws "Value is null"); FerroChart's compat layer passes
// `maxBarSpacing` through so custom chart types (footprint cells) can zoom in past its 50 px cap.
describe("chart library fix", () => {
  it("FerroChart takes maxBarSpacing from chart options", () => {
    expect(ferroCompat).toContain("if (typeof o.maxBarSpacing === 'number' && Number.isFinite(o.maxBarSpacing)) look.maxBarSpacing = o.maxBarSpacing;");
  });

  it("FerroChart takes an explicit renderer from chart options", () => {
    expect(ferroCompat).toContain("if (typeof o.renderer === 'string') look.renderer = o.renderer;");
  });

  it("is in the release build", () => {
    expect(production).toContain("c_(){this.qe()||this.Oo()||null===this.Co||(this.Co=null,this._o=null)}");
  });

  it("is in the development build", () => {
    expect(development).toMatch(/_internal_endScale\(\) \{[^}]*\}\s*if \(this\._private__scaleStartPoint === null\) \{\s*return;/);
  });
});
