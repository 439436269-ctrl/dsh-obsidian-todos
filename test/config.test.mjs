import test from "node:test";
import assert from "node:assert/strict";

import { pkgUrl } from "./helpers.mjs";

const { Config, DEFAULTS, resolveConfig } = await import(pkgUrl("lib/config.js"));

test("DEFAULTS: no vault path is guessed", () => {
  assert.deepEqual({ ...DEFAULTS }, { vaultRoot: "" });
});

test("resolveConfig: missing / non-string values fall back to empty; strings are trimmed", () => {
  for (const value of [undefined, null, {}, { vaultRoot: null }, { vaultRoot: 42 }, { vaultRoot: "" }, { vaultRoot: "   " }]) {
    assert.deepEqual(resolveConfig(value), { vaultRoot: "" });
  }
  assert.deepEqual(resolveConfig({ vaultRoot: "  /srv/vault  " }), { vaultRoot: "/srv/vault" });
  assert.deepEqual(resolveConfig({ vaultRoot: "D:/Obsidian/MyVault", other: true }), { vaultRoot: "D:/Obsidian/MyVault" });
});

test("Config schema: vaultRoot defaults to the empty string and accepts a path", () => {
  assert.equal(typeof Config, "function");
  assert.deepEqual(Config({}), { vaultRoot: "" });
  assert.deepEqual(Config({ vaultRoot: "/fixtures/vault" }), { vaultRoot: "/fixtures/vault" });
});
