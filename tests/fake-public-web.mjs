// Exercise the real connection lookup with synthetic DNS and socket results.
// Test files run in separate processes. There is deliberately no network fallback.
import assert from "node:assert/strict";
import dns from "node:dns";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { Socket } from "node:net";
import { Readable } from "node:stream";
import { beforeEach, mock } from "node:test";

export function mockPublicWeb(reply) {
  const answers = new Map();
  const lookups = [];
  const connected = [];
  beforeEach(() => {
    answers.clear();
    lookups.length = 0;
    connected.length = 0;
  });

  const unexpected = () => { throw new Error("Unexpected network transport in test"); };
  mock.method(globalThis, "fetch", unexpected);
  mock.method(Socket.prototype, "connect", unexpected);
  mock.method(dns, "lookup", (host, options, done) => {
    assert.equal(options.all, true);
    lookups.push(host);
    done(null, answers.get(host) ?? [{ address: "93.184.216.34", family: 4 }]);
  });

  function get(url, options, callback) {
    const client = new EventEmitter();
    Promise.resolve().then(async () => {
      assert.equal(options.agent, false);
      assert.equal(options.autoSelectFamily, false);
      const pinned = await new Promise((resolve, reject) => {
        options.lookup(url.hostname, {}, (err, address, family) => {
          if (err) reject(err);
          else resolve({ address, family });
        });
      });
      options.signal.throwIfAborted();
      connected.push({ url: url.href, ...pinned });
      const response = await reply(url.href, options);
      const stream = response.body
        ? Readable.fromWeb(response.body, { signal: options.signal })
        : Readable.from([]);
      stream.headers = Object.fromEntries(response.headers);
      stream.statusCode = response.status;
      callback(stream);
    }).catch(error => client.emit("error", error));
    return client;
  }
  for (const transport of [http, https]) {
    mock.method(transport, "get", get);
    mock.method(transport, "request", unexpected);
  }
  return { answers, lookups, connected };
}
