import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXT = path.join(ROOT, "chrome-extension");
const read = (name) => fs.readFileSync(path.join(EXT, name), "utf8");
const { version } = JSON.parse(read("manifest.json"));

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(ROOT, ".ydy-ext-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(EXT, path.join(dir, "chrome-extension"), { recursive: true });
  return dir;
}

const pack = (cwd, ...args) => execFileSync(process.execPath, [
  path.join(ROOT, "scripts/pack-extension.mjs"), ...args,
], { cwd });

test("the default preview package leaves no public extension, including from a previous build", (t) => {
  const dir = fixture(t);
  const zip = path.join(dir, "public/youdoyou-linkedin-clipper.zip");
  fs.mkdirSync(path.dirname(zip));
  fs.writeFileSync(zip, "old package");
  pack(dir);
  assert.equal(fs.existsSync(zip), false);
});

test("the LinkedIn queue does not advertise a public package", () => {
  const modal = fs.readFileSync(path.join(ROOT, "src/components/LinkedInImportModal.tsx"), "utf8");
  assert.doesNotMatch(modal, /youdoyou-linkedin-clipper\.zip/);
});

test("the private package holds only current runtime files and every declared script", async (t) => {
  const dir = fixture(t);
  fs.appendFileSync(path.join(dir, "chrome-extension/background.js"), "\n// new\n");

  pack(dir, "--private");
  assert.equal(fs.existsSync(path.join(dir, "public/youdoyou-linkedin-clipper.zip")), false);
  const zip = await JSZip.loadAsync(
    fs.readFileSync(path.join(dir, ".next/private/youdoyou-linkedin-clipper.zip"))
  );
  const packed = Object.values(zip.files).filter((f) => !f.dir);
  const source = fs
    .readdirSync(path.join(dir, "chrome-extension"), {
      recursive: true,
      withFileTypes: true,
    })
    .filter((f) => f.isFile() && !f.name.startsWith("."))
    .map((f) =>
      path
        .relative(path.join(dir, "chrome-extension"), path.join(f.parentPath, f.name))
        .replaceAll(path.sep, "/")
    ).filter(name => !name.startsWith("tests/") && name !== "README.md");

  const manifest = JSON.parse(read("manifest.json"));
  const runtime = [
    manifest.background.service_worker, manifest.action.default_popup, manifest.side_panel.default_path,
    ...manifest.content_scripts.flatMap(script => script.js),
  ];
  for (const name of [...runtime]) {
    if (!name.endsWith(".html")) continue;
    for (const match of read(name).matchAll(/<script[^>]+src="([^"]+)"/g)) runtime.push(match[1]);
  }
  for (const name of runtime) assert.ok(zip.file("youdoyou-linkedin-clipper/" + name), name);

  assert.deepEqual(
    packed.map((f) => f.name).sort(),
    source.map((name) => `youdoyou-linkedin-clipper/${name}`).sort()
  );
  for (const name of source) {
    assert.deepEqual(
      await zip.file(`youdoyou-linkedin-clipper/${name}`).async("nodebuffer"),
      fs.readFileSync(path.join(dir, "chrome-extension", name)),
      name
    );
  }
});

test("every version written in the extension matches its manifest", () => {
  const copies = {
    "content-ats.js": /const VERSION = "([^"]+)"/,
    "content-linkedin.js": /const VERSION = "([^"]+)"/,
    "content-youdoyou.js": /const VERSION = "([^"]+)"/,
    "popup.html": /class="ver-pill">v([^<]+)</,
    "popup.js": /\bversion: "([^"]+)"/,
  };
  for (const [name, pattern] of Object.entries(copies)) {
    assert.equal(read(name).match(pattern)?.[1], version, `chrome-extension/${name}`);
  }
});

test("the store zip is deterministic and includes only declared runtime files at the root", async t => {
  const dir = fixture(t);
  const file = path.join(dir, ".next/private/youdoyou-store.zip");
  for (const junk of ["credential.txt", "secret.js", "icons/unrelated.png"]) {
    fs.writeFileSync(path.join(dir, "chrome-extension", junk), "private fixture");
  }
  pack(dir, "--store");
  const first = fs.readFileSync(file);
  pack(dir, "--store");
  assert.deepEqual(first, fs.readFileSync(file));
  const zip = await JSZip.loadAsync(first, { checkCRC32: true });
  const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
  assert.deepEqual(manifest, JSON.parse(read("manifest.json")));
  assert.equal(manifest.action.default_icon["32"], "icons/icon32.png");
  for (const [size, icon] of Object.entries(manifest.icons)) {
    const data = await zip.file(icon).async("nodebuffer");
    assert.equal(data.readUInt32BE(16), Number(size));
    assert.equal(data.readUInt32BE(20), Number(size));
  }
  assert.equal(zip.file("background.js")?.name, "background.js");
  assert.doesNotMatch(Object.keys(zip.files).join(" "), /credential|secret|unrelated|README|tests/);
  assert.equal(fs.existsSync(path.join(dir, "public/youdoyou-store.zip")), false);
});

test("store permissions cover only the two exact Studio sites and LinkedIn, with temporary access to other pages", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "scripting", "sidePanel", "storage"]);
  const studios = manifest.content_scripts.find(script => script.js.includes("content-youdoyou.js"));
  assert.deepEqual(studios.matches, ["https://getyoudoyou.com/*", "https://youdoyou.joewilson.ai/*"]);
  assert.deepEqual(manifest.host_permissions.sort(),
    [...studios.matches, "https://linkedin.com/*", "https://www.linkedin.com/*"].sort());
  assert.deepEqual(manifest.content_scripts.flatMap(s => s.matches).sort(), manifest.host_permissions);
  for (const file of ["popup.html", "popup.js", "background.js", "content-youdoyou.js"]) {
    assert.doesNotMatch(read(file), /localhost|getyoudoyou\.com|youdoyou\.joewilson\.ai/);
  }
});
