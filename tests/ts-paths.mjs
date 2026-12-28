// Lets node run the app's own TypeScript in tests: "@/x" and imports without an ending.
// Tests always get the in-memory database, so none can reach the real one.
import { registerHooks } from "node:module";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.YDY_PREVIEW_OPEN = "true";
process.env.YDY_DEDICATED_DB = "true";
const SRC = new URL("../src/", import.meta.url).href;
const FAKE_DB = new URL("./fake-supabase.mjs", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    if (/^(@\/lib|\.)\/supabase\/server$/.test(specifier)) return next(FAKE_DB, context);
    if (specifier === "next/server") return next("next/server.js", context);
    const target = specifier.startsWith("@/")
      ? SRC + specifier.slice(2)
      : specifier.replace(/^next\/server$/, "next/server.js");
    try {
      return next(target, context);
    } catch (err) {
      if (!/^(\.|file:)/.test(target)) throw err;
      return next(`${target}.ts`, context);
    }
  },
});
