// Guard: lightweight-charts-indicators still imports oakscriptjs, so CandleCraft must keep it as a dependency.
// Removing it would break every built-in study's chunk. CI runs this after npm ci.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const libDir = path.join(root, "node_modules", "lightweight-charts-indicators");
const libPkgPath = path.join(libDir, "package.json");
if (!fs.existsSync(libPkgPath)) {
  console.error("check-indicators-dependency: lightweight-charts-indicators is not installed (run npm ci).");
  process.exit(1);
}
const lib = JSON.parse(fs.readFileSync(libPkgPath, "utf8"));

function* files(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (entry.isFile() && /\.(?:js|mjs|cjs|ts)$/.test(entry.name)) yield full;
  }
}

const imported = [];
for (const file of files(libDir)) {
  if (file.includes(`${path.sep}node_modules${path.sep}`)) continue;
  const source = fs.readFileSync(file, "utf8");
  if (/\b(?:from|require\()\s*["']oakscriptjs(?:\/[^"']*)?["']/.test(source)) imported.push(path.relative(root, file));
}

const peer = lib.peerDependencies?.oakscriptjs;
if (!peer && imported.length === 0) {
  console.log("check-indicators-dependency: the indicator library no longer imports oakscriptjs; nothing to guard.");
  process.exit(0);
}

const problems = [];
if (!pkg.dependencies?.oakscriptjs) problems.push("package.json must list oakscriptjs in dependencies");
if (!pkg.overrides?.["lightweight-charts-indicators"]?.oakscriptjs) {
  problems.push('package.json must keep overrides["lightweight-charts-indicators"].oakscriptjs pinned to $oakscriptjs');
}
if (problems.length) {
  console.error("check-indicators-dependency: oakscriptjs is still used by lightweight-charts-indicators.");
  for (const problem of problems) console.error(`  - ${problem}`);
  if (imported.length) console.error(`  first import: ${imported[0]}`);
  process.exit(1);
}
console.log(`check-indicators-dependency: ok (${imported.length} library files import oakscriptjs).`);
