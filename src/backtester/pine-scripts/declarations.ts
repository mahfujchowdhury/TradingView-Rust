/*
 * Catalog declarations of the fifty converted Pine strategies: the title, inputs, strategy() properties and drawing
 * configs the Strategy Tester, the chart legend and the Inputs tab read. Generated once from the archived JavaScript
 * bodies (see `src/backtester/__tests__/export-declarations.test.ts`) so the runtime never executes them.
 */
import raw from "./declarations.json";

export type CatalogStrategyDeclaration = {
  /** The catalog key. */
  key: string;
  family: "builtin" | "script";
  /** The catalog-facing name and author. */
  name: string;
  author: string;
  /** The strategy() title and short title. */
  title: string;
  shortTitle: string;
  overlay: boolean;
  inputConfig: unknown[];
  defaultInputs: Record<string, unknown>;
  properties: Record<string, unknown>;
  plotConfig: unknown[];
  hlineConfig?: unknown[];
  fillConfig?: unknown[];
  shapeConfig?: unknown[];
  barColorConfig?: unknown[];
  arrowConfig?: unknown[];
  candleConfig?: unknown[];
  markerDrawing?: string;
  drawingKinds?: string[];
};

const DECLARATIONS = Object.fromEntries(
  Object.entries(raw as unknown as Record<string, Omit<CatalogStrategyDeclaration, "key">>).map(([key, declaration]) => [
    key,
    { ...declaration, key },
  ]),
) as Record<string, CatalogStrategyDeclaration>;

/** The declaration of a converted catalog strategy (undefined: not a converted key). */
export function catalogDeclaration(key: string): CatalogStrategyDeclaration | undefined {
  return DECLARATIONS[key];
}

/** The converted catalog strategies of a family, in catalog order. */
export function catalogDeclarations(family: CatalogStrategyDeclaration["family"]): CatalogStrategyDeclaration[] {
  return Object.values(DECLARATIONS).filter((declaration) => declaration.family === family);
}
