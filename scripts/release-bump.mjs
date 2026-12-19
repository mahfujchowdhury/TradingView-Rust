// Prepares a release (prepare-release.yml): bumps the app version in every
// file that carries it. Library versions stay pinned by package-lock.json and
// the vendored drawing core, so upstream library releases never change the app.
//
//   node scripts/release-bump.mjs <part>
//     part: "patch" | "minor"
//
// Releases when main has commits since the last version tag.
//
// Writes release=true|false and version=<x.y.z> to $GITHUB_OUTPUT (stdout
// without it). Files are changed only when release=true.
import { execSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const [part = "patch"] = process.argv.slice(2);
const sh = (cmd) => execSync(cmd, { encoding: "utf8" }).trim();
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");

const output = (values) => {
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
  else process.stdout.write(lines);
};

const pkg = readJson("package.json");
const current = pkg.version;

const commits = Number(sh(`git rev-list --count v${current}..HEAD`));
console.error(`commits since v${current}: ${commits}`);

if (commits === 0) {
  console.error("Nothing to release.");
  output({ release: "false", version: current });
  process.exit(0);
}

const [major, minor, patch] = current.split(".").map(Number);
const version = part === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;

const pkgNext = readJson("package.json");
pkgNext.version = version;
writeJson("package.json", pkgNext);

const lock = readJson("package-lock.json");
lock.version = version;
lock.packages[""].version = version;
writeJson("package-lock.json", lock);

const tauriConf = readJson("src-tauri/tauri.conf.json");
tauriConf.version = version;
writeJson("src-tauri/tauri.conf.json", tauriConf);

// First version line of Cargo.toml is the [package] one; in Cargo.lock the
// app's own entry is the line after name = "candlecraft".
const cargoToml = readFileSync("src-tauri/Cargo.toml", "utf8");
writeFileSync("src-tauri/Cargo.toml", cargoToml.replace(/^version = ".*"$/m, `version = "${version}"`));
const cargoLock = readFileSync("src-tauri/Cargo.lock", "utf8");
writeFileSync(
  "src-tauri/Cargo.lock",
  cargoLock.replace(/(name = "candlecraft"\r?\nversion = )".*"/, `$1"${version}"`),
);

console.error(`Release ${version}`);
output({ release: "true", version });
