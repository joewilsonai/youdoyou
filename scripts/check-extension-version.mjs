// Fails when the extension's code changed since <base> but its version did not go up.
// People who already installed it only hear about an update through the version.
// Usage: node scripts/check-extension-version.mjs <base commit>
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const MANIFEST = "chrome-extension/manifest.json";
const base = process.argv[2] ?? "origin/main";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const changed = git(
  "diff",
  "--name-only",
  base,
  "--",
  "chrome-extension",
  ":!chrome-extension/README.md"
).trim();

if (!changed) {
  console.log("The extension's code did not change.");
  process.exit(0);
}

const before = JSON.parse(git("show", `${base}:${MANIFEST}`)).version;
const after = JSON.parse(fs.readFileSync(MANIFEST, "utf8")).version;

const isNewer = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
};

if (!isNewer(after, before)) {
  console.error(
    `The extension's code changed, but its version did not go up (${before} -> ${after}).\n` +
      `Raise "version" in ${MANIFEST}, so people who have it are told to update.\n\nChanged:\n${changed}`
  );
  process.exit(1);
}
console.log(`Extension version: ${before} -> ${after}`);
