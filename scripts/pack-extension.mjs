import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";

const source = path.resolve("chrome-extension");
const name = "youdoyou-linkedin-clipper";
const store = process.argv.includes("--store");
const privateBuild = process.argv.includes("--private");

// No download is published by dev or build. Keep the older private archive's
// wrapper folder for people who replace a previous unpacked installation.
fs.rmSync(path.resolve("public", name + ".zip"), { force: true });
if (!store && !privateBuild) process.exit(0);
if (store && privateBuild) throw new Error("Choose --store or --private, one at a time.");
const output = path.resolve(".next/private", (store ? "youdoyou-store" : name) + ".zip");

// An allowlist keeps test fixtures, local notes and unexpected files out.
const files = [
  "manifest.json", "background.js", "popup.html", "popup.js", "popup.css",
  "panel.html", "panel.js", "panel.css", "forms-policy.js", "form-plan.js",
  "content-ats.js", "content-linkedin.js", "content-youdoyou.js",
  "icons/icon16.png", "icons/icon32.png", "icons/icon48.png", "icons/icon128.png",
  "icons/wordmark.svg",
];
const zip = new JSZip();
for (const file of files.sort()) {
  const from = path.join(source, file);
  if (fs.realpathSync(from) !== fs.realpathSync(source) + path.sep + path.normalize(file) ||
      !fs.lstatSync(from).isFile()) throw new Error("Expected a regular extension file at " + file);
  const bytes = fs.readFileSync(from);
  if (!file.endsWith(".png") && /(?:-----BEGIN (?:\w+ )?PRIVATE KEY-----|sk-(?:or-v1-|proj-)?[\w-]{20,}|AIza[\w-]{35}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})/.test(bytes.toString())) {
    throw new Error("Possible credential found in " + file);
  }
  zip.file(store ? file : name + "/" + file, bytes, {
    date: new Date("2000-01-01T00:00:00Z"), createFolders: false,
  });
}
const bytes = await zip.generateAsync({
  type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 },
});
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, bytes, { mode: 0o600 });
console.log(`Packed ${files.length} extension files in ${output} (${bytes.length.toLocaleString()} bytes)`);
