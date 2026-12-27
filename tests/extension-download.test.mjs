import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const EXT = path.join(ROOT, "chrome-extension");
const read = (name) => fs.readFileSync(path.join(EXT, name), "utf8");
const { version } = JSON.parse(read("manifest.json"));

test("the packed download holds exactly the extension's current files", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ydy-ext-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(EXT, path.join(dir, "chrome-extension"), { recursive: true });
  fs.appendFileSync(path.join(dir, "chrome-extension/background.js"), "\n// new\n");

  execFileSync(process.execPath, [path.join(ROOT, "scripts/pack-extension.mjs")], {
    cwd: dir,
  });

  const zip = await JSZip.loadAsync(
    fs.readFileSync(path.join(dir, "public/youdoyou-linkedin-clipper.zip"))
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
    );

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
