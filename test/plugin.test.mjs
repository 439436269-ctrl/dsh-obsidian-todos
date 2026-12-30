import test from "node:test";
import assert from "node:assert/strict";

import { pkgUrl } from "./helpers.mjs";

const host = await import(pkgUrl("index.js"));

test("host entry exposes the Cordis plugin contract", () => {
  assert.equal(host.name, "obsidian-todos");
  assert.deepEqual(host.inject, ["connection"]);
  assert.equal(typeof host.apply, "function");
  assert.equal(typeof host.Config, "function", "declares the vaultRoot config schema");
  assert.equal(host.default, undefined, "uses the named apply() form, not a default-exported service");
});

test("apply registers exactly one route through connection.fetch.register and disposes it", async () => {
  const registered = [];
  const effects = [];
  let disposed = 0;
  const ctx = {
    connection: {
      fetch: {
        register(route) {
          registered.push(route);
          return async () => {
            disposed += 1;
          };
        }
      }
    },
    effect(factory, label) {
      assert.equal(typeof factory, "function");
      assert.equal(typeof label, "string");
      effects.push({ cleanup: factory(), label });
    }
  };

  host.apply(ctx, { vaultRoot: "C:/fixtures/obsidian-vault" });

  assert.equal(registered.length, 1);
  const route = registered[0];
  assert.equal(route.path, "/api/dsh-obsidian-todos");
  assert.deepEqual(route.methods, ["GET", "HEAD"]);
  assert.equal(route.requestBody, "buffered");
  assert.equal(typeof route.fetch, "function");
  assert.equal(effects.length, 1);
  assert.equal(typeof effects[0].cleanup, "function");

  await effects[0].cleanup();
  assert.equal(disposed, 1);
});

test("apply needs no tools, storage, timers or any other service", () => {
  // A ctx that only carries `connection` and `effect` is sufficient: touching
  // any undeclared service would throw a TypeError here.
  const ctx = {
    connection: { fetch: { register: () => () => {} } },
    effect: () => {}
  };
  assert.doesNotThrow(() => host.apply(ctx));
});

test("apply without vaultRoot still mounts the route and reports config_missing", async () => {
  const registered = [];
  const ctx = {
    connection: { fetch: { register: (route) => { registered.push(route); return () => {}; } } },
    effect: (factory) => { factory(); }
  };
  host.apply(ctx, {});
  assert.equal(registered.length, 1);
  const response = await registered[0].fetch(new Request("http://127.0.0.1/api/dsh-obsidian-todos"));
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, "config_missing");
});
