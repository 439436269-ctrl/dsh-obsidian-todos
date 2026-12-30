import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { PACKAGE_NAME, PKG_DIR } from "./helpers.mjs";

const manifest = JSON.parse(readFileSync(path.join(PKG_DIR, "package.json"), "utf8"));
const patchText = readFileSync(path.join(PKG_DIR, "cordis.patch.yml"), "utf8");
const runtimeSource = [
  readFileSync(path.join(PKG_DIR, "index.js"), "utf8"),
  ...readdirSync(path.join(PKG_DIR, "lib")).filter((name) => name.endsWith(".js")).map((name) => readFileSync(path.join(PKG_DIR, "lib", name), "utf8"))
].join("\n");
const clientSource = readFileSync(path.join(PKG_DIR, "client.js"), "utf8");

test("package.json: public name, version, exports and dsh manifest", () => {
  assert.equal(manifest.name, PACKAGE_NAME);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.private, undefined, "must not be private when published");
  assert.equal(manifest.type, "module");
  assert.equal(manifest.main, "index.js");
  assert.equal(manifest.license, "MIT");
  assert.equal(manifest.publishConfig.access, "public");
  assert.equal(manifest.publishConfig.registry, "https://registry.npmjs.org/");
  assert.equal(manifest.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(manifest.dsh.client.platform, "web");
  assert.equal(manifest.dsh.client.immediately, true);
  assert.equal(JSON.stringify(manifest.engines.dsh), JSON.stringify("^0.4.0-rc.1"));
  assert.equal(manifest.engines.node, ">=22");
  assert.equal(manifest.dsh.compatibility.dshReleases["0.4.0-rc.1"], "compatible");
  assert.ok(manifest.repository.url.includes("439436269-ctrl/dsh-obsidian-todos"));

  assert.equal(manifest.exports["."], "./index.js");
  assert.equal(manifest.exports["./client"], "./client.js");
  assert.equal(manifest.exports["./package.json"], "./package.json");
  assert.equal(manifest.exports["./locale/*.json"], "./locale/*.json");
  assert.equal(manifest.exports["./icon"], "./icon.svg");
  for (const [key, target] of Object.entries(manifest.exports)) {
    if (target.includes("*")) continue;
    assert.equal(key.startsWith("."), true);
    assert.equal(target.startsWith("./"), true, key);
    assert.equal(target.includes(".."), false, key);
    assert.equal(existsSync(path.join(PKG_DIR, target)), true, `${key} → ${target} must exist`);
  }
  // Only the config schema library is a runtime dependency; the host resolves
  // React and the connection service itself.
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), ["@deepseek-ai/schemastery"]);
  assert.equal(manifest.peerDependencies, undefined);
  assert.equal(manifest.scripts.test, 'node --test "test/*.test.mjs"');
  assert.equal(/install|prepack|prepare/.test(Object.keys(manifest.scripts).join(",")), false, "no lifecycle scripts");
});

test("files whitelist ships every runtime resource and no dev-only files", () => {
  const files = manifest.files;
  assert.ok(Array.isArray(files));
  for (const required of [
    "index.js", "client.js", "lib/**/*.js", "cordis.patch.yml", "locale/*.json", "icon.svg", "README.md", "LICENSE"
  ]) {
    assert.equal(files.includes(required), true, `files should include ${required}`);
  }
  for (const entry of files) {
    assert.equal(typeof entry, "string");
    assert.equal(entry.startsWith("/"), false);
    assert.equal(entry.includes(".."), false);
    assert.equal(/^[A-Za-z]:/.test(entry), false);
  }
  // Every runtime resource that is not package.json must be covered by files.
  const runtimeEntries = [
    "index.js", "client.js", "cordis.patch.yml", "icon.svg", "README.md", "LICENSE",
    ...readdirSync(path.join(PKG_DIR, "locale")).map((name) => `locale/${name}`),
    ...readdirSync(path.join(PKG_DIR, "lib")).filter((name) => name.endsWith(".js")).map((name) => `lib/${name}`)
  ];
  for (const relative of runtimeEntries) {
    assert.equal(existsSync(path.join(PKG_DIR, ...relative.split("/"))), true, `${relative} exists`);
    const shipped = files.some((pattern) => matchesFilesPattern(pattern, relative));
    assert.equal(shipped, true, `${relative} is not covered by the files whitelist`);
  }
  assert.deepEqual(
    runtimeEntries.filter((relative) => relative.startsWith("lib/")).sort(),
    ["lib/config.js", "lib/route.js", "lib/vault.js"]
  );
  // Dev-only material is in the repo but never in the npm tarball.
  for (const devOnly of [
    "test/vault.test.mjs", "VERIFY.md", "CHANGELOG.md", ".github/workflows/ci.yml",
    "package-lock.json", "node_modules/foo/index.js", "scripts/e2e.mjs", "AGENTS.md"
  ]) {
    assert.equal(files.some((pattern) => matchesFilesPattern(pattern, devOnly)), false, `${devOnly} must not ship`);
  }
});

/** Minimal npm `files` glob matcher for the patterns this package uses. */
function matchesFilesPattern(pattern, relative) {
  if (pattern === relative) return true;
  if (pattern.endsWith("/**/*.js")) {
    const prefix = pattern.slice(0, -"/**/*.js".length) + "/";
    return relative.startsWith(prefix) && relative.endsWith(".js");
  }
  if (pattern.includes("*")) {
    const expression = new RegExp("^" + pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*") + "$");
    return expression.test(relative);
  }
  return false;
}

test("cordis.patch.yml inserts one row whose module name is the package name and config exposes vaultRoot", () => {
  const text = patchText.replace(/\r\n/g, "\n");
  for (const forbidden of ["&", "*", "!!", "include", "group", "merge", "extends", "\t"]) {
    assert.equal(patchText.includes(forbidden), false, `patch must not contain ${JSON.stringify(forbidden)}`);
  }
  assert.equal((text.match(/^- /gm) ?? []).length, 1, "exactly one top-level array item");
  assert.equal((text.match(/- insert:/g) ?? []).length, 1);
  assert.match(text, /^    - id: dsh-obsidian-todos$/m);
  assert.match(text, /^      name: dsh-obsidian-todos$/m);
  assert.match(text, /^      config:\n        vaultRoot: ""$/m);
  assert.equal(text.includes("D:/"), false, "no personal vault path in the default config");
});

test("display metadata: localized titles/descriptions, no markup or links, README fallback present", () => {
  const zh = JSON.parse(readFileSync(path.join(PKG_DIR, "locale", "zh.json"), "utf8"));
  const en = JSON.parse(readFileSync(path.join(PKG_DIR, "locale", "en.json"), "utf8"));
  assert.equal(zh.meta.title, "Obsidian 待办");
  assert.equal(en.meta.title, "Obsidian todos");
  for (const [name, doc] of [["zh", zh], ["en", en]]) {
    for (const field of ["title", "description"]) {
      const value = doc.meta[field];
      assert.equal(typeof value, "string", `${name}.meta.${field}`);
      assert.ok(value.trim().length > 10, `${name}.meta.${field} should be meaningful`);
      assert.equal(/<[a-zA-Z/][^>]*>|https?:\/\//.test(value), false, `${name}.meta.${field} must be plain text without links/markup`);
    }
    // meta.detail is intentionally omitted, so the Plugin Manager falls back to README.md.
    assert.equal(doc.meta.detail, undefined);
    assert.ok(doc.meta.description.includes("只读") || doc.meta.description.includes("read-only"), `${name} description mentions read-only`);
    assert.ok(doc.meta.description.includes("50-待办/待办事项"), `${name} description names the data folder`);
  }
  assert.equal(existsSync(path.join(PKG_DIR, "README.md")), true);
  const readme = readFileSync(path.join(PKG_DIR, "README.md"), "utf8");
  for (const phrase of ["只读", "vaultRoot", "50-待办/待办事项", "todo_status", "importance", "urgency", "due_at", "related_project", "下一步", "刷新"]) {
    assert.ok(readme.includes(phrase), `README should document: ${phrase}`);
  }
  // README screenshots live in docs/ for GitHub/npm rendering but are never part of the npm tarball.
  assert.equal(manifest.files.includes("docs/screenshot.png"), false);
  assert.equal(manifest.files.some((pattern) => pattern.startsWith("docs")), false);
});

test("icon is an original, self-contained SVG within the size limit", () => {
  const iconPath = path.join(PKG_DIR, "icon.svg");
  const icon = readFileSync(iconPath, "utf8");
  assert.ok(icon.includes("<svg") && icon.includes("</svg>"));
  assert.ok(icon.includes('viewBox="0 0 64 64"'));
  assert.ok(icon.includes('role="img"'));
  assert.ok(statSync(iconPath).size <= 256 * 1024);
  // The SVG namespace declaration is the only URL allowed; no scripts, images,
  // foreignObject, external references or inline event handlers.
  const withoutNamespace = icon.replace('xmlns="http://www.w3.org/2000/svg"', "");
  assert.equal(/<script|<image|foreignObject|https?:\/\/|xlink:href|on[a-z]+\s*=/i.test(withoutNamespace), false);
  assert.equal(/<text/i.test(icon), false, "no font-dependent lettering");
  // Original checklist artwork uses its own purple gradient; it does not embed the Obsidian logo.
  assert.ok(icon.includes("#8B7CF6") && icon.includes("#FFFFFF"));
});

test("host imports are Node builtins / relative files / the config schema; the client requires only react", () => {
  const imports = [...runtimeSource.matchAll(/(?:from\s+|import\s*\()\s*["']([^"']+)["']/g)].map((match) => match[1]);
  assert.ok(imports.length >= 2);
  for (const specifier of imports) {
    const allowed = specifier.startsWith("node:") || specifier.startsWith("./") || specifier.startsWith("../") || specifier === "@deepseek-ai/schemastery";
    assert.equal(allowed, true, `unexpected host import: ${specifier}`);
  }
  const harnessImports = [...new Set([...runtimeSource.matchAll(/from\s+["'](@deepseek-ai\/[^"']+)["']/g)].map((match) => match[1]))];
  assert.deepEqual(harnessImports, ["@deepseek-ai/schemastery"]);
  assert.equal(/@deepseek-ai\//.test(clientSource), false, "no Harness package import on the client");
  const requires = [...clientSource.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]);
  assert.deepEqual(requires, ["react"]);
  // Node builtins actually used by the reader: read-only fs calls only.
  assert.ok(runtimeSource.includes('from "node:fs/promises"'));
  assert.ok(runtimeSource.includes("readdir") && runtimeSource.includes("readFile"));
  assert.equal(/from\s+["']node:(fs|child_process|http|https|net|worker_threads|vm)["']/.test(runtimeSource), false);
});

test("host runtime is read-only by construction: no fs write/mutation APIs, no network, no automation", () => {
  const forbidden = [
    "writeFile", "writeFileSync", "appendFile", "appendFileSync", "createWriteStream", "truncate", "ftruncate",
    "mkdir", "mkdirSync", "mkdtemp", "rmdir", "rmSync", "rename", "renameSync", "copyFile", "copyFileSync",
    "cpSync", "symlink", "symlinkSync", "linkSync", "chmod", "chmodSync", "chown", "utimes", "openSync",
    "writeSync", "createReadStream", "watchFile", "watch(", "unlink", "remove("
  ];
  for (const name of forbidden) {
    const pattern = new RegExp(`(?<![A-Za-z0-9_$])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_$])`);
    assert.equal(pattern.test(runtimeSource), false, `host runtime must not use ${name}`);
  }
  assert.equal(/(?<![A-Za-z0-9_$])(fetch|setInterval|setTimeout|XMLHttpRequest|WebSocket)\s*\(/.test(runtimeSource), false, "no network or timer calls in the host half");
  assert.equal(/eval\s*\(|new\s+Function\s*\(/.test(runtimeSource + clientSource), false);
  assert.equal(/ctx\.tools|ctx\.systemPrompt|ctx\.storage|ctx\.agents|ctx\.on\(/.test(runtimeSource), false, "no tools, prompts, storage, timers or event listeners are registered");
});

test("runtime code carries no hard-coded vault path, home-directory assumption or environment fallback", () => {
  const matches = [...runtimeSource.matchAll(/["'`]([A-Za-z]:[\\/][^"'`\n]*)["'`]/g)].map((match) => match[1]);
  assert.equal(matches.length, 0, `unexpected absolute path literal: ${matches.join(", ")}`);
  assert.equal(/DEFAULT_VAULT_ROOT/.test(runtimeSource), false);
  // No home-directory expansion or environment-driven path widening in the reader:
  // the only source of the vault path is the user-configured vaultRoot.
  assert.equal(/homedir|process\.env|USERPROFILE|APPDATA/.test(runtimeSource), false);
  assert.equal(runtimeSource.includes("vaultRoot"), true);
});
