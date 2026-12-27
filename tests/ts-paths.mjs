// Lets node run the app's own TypeScript in tests: "@/x" and imports without an ending.
import { registerHooks } from "node:module";

const SRC = new URL("../src/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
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
