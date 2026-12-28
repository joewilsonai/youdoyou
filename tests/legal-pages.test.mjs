import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Render the actual routes without starting Next or loading the app's account services.
const loader = registerHooks({
  resolve(name, context, next) {
    if (name === "next/link") return next("next/link.js", context);
    if (name.startsWith("@/components/")) return next(`${name}.tsx`, context);
    return next(name, context);
  },
  load(url, context, next) {
    if (url.endsWith(".module.css")) {
      return { format: "module", shortCircuit: true, source: "export default {}" };
    }
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", shortCircuit: true, source: outputText };
  },
});
after(() => loader.deregister());

async function readPage(route, other, heading) {
  const { default: Page, metadata } = await import(`../src/app/${route}/page.tsx`);
  const html = renderToStaticMarkup(createElement(Page));
  assert.match(metadata.title, heading);
  assert.equal(metadata.openGraph?.title, metadata.title);
  assert.equal(html.match(/<h1\b/g)?.length, 1);
  assert.match(html.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1], heading);
  assert.match(html, /<main\b/);
  assert.match(html, /href="\/"/);
  assert.ok(html.includes(`href="/${other}"`));
  assert.doesNotMatch(html, /<(form|input|script|iframe)\b/);
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /draft/i);
  return text;
}

test("privacy explains storage, AI recipients, the key's path and self-service controls", async () => {
  const text = await readPage("privacy", "terms", /privacy/i);
  for (const fact of [
    /email code/i, /Google/, /Supabase/, /cookies/i, /Vercel/, /OpenRouter/, /model provider/i,
    /API key[^.]*browser[^.]*server/i, /Download my data/i, /Clear saved work/i, /Delete account/i, /Delete permanently/i,
    /résumé feedback/i, /error code/i, /daily limits/i, /site totals/i, /Google account/i,
  ]) assert.match(text, fact);
  assert.doesNotMatch(text, /never leaves your browser|zero retention|fully compliant|wipe|vault/i);
});

test("terms state who can join, what a failed run costs and when allowances reset", async () => {
  const text = await readPage("terms", "privacy", /terms/i);
  for (const fact of [
    /registration is currently closed/i, /email code/i, /first 50/i, /owner/i, /waiting list/i, /3 hosted/i, /shared daily budget/,
    /reserve one run and \$0\.18 of that budget before/i, /count[^.]*fail/i,
    /30 runs/i, /own API key/i, /midnight.*Central time/i,
    /voice/i, /extension/i, /submit/i, /12 job searches/i, /60 requests/i, /\$0\.18/,
  ]) assert.match(text, fact);
  assert.doesNotMatch(text, /unlimited|\$10 daily/i);
});
