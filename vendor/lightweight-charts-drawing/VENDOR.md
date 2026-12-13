# Vendored lightweight-charts-drawing

`src/` and `skills/` are the source of
[deepentropy/lightweight-charts-drawing](https://github.com/deepentropy/lightweight-charts-drawing)
at **v0.11.2** (commit `c74f3a2`), read from source by the app's aliases
(`vite.config.ts`, `vitest.config.ts`, `tsconfig.json` point
`lightweight-charts-drawing/core` and `/runtime` here). Do not edit
`src/` for app behaviour: a change to a tool belongs in this library (and in
its own `skills/`/`CHANGELOG.md`), and a host-side need belongs in
`src/window/drawings/`.

## One local backport

`SceneContext.placeholder` (for the app's "+ Add text" pill):
`scene/index.ts` passes a `cutStyle` to `sceneTrendLine`,
`sceneExtendedSegment` and `sceneInfoLine`, which use it for their label
cut-out. The host sets `placeholder` only while the empty label's pill (or its
inline editor) is shown, so a centred placeholder breaks the line instead of the
line striking through it, and an inactive drawing keeps its plain label cut.
It is a render hint only; no tool, point model or saved format changes.
