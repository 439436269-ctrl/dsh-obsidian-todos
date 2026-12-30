import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";

import { TASKS_DIR, cleanup, makeTempDir, makeVault, noteText, pkgUrl, writeNote } from "./helpers.mjs";

const route = await import(pkgUrl("lib/route.js"));
const { ROUTE_PATH, createRoute, handleRequest } = route;

const REQUEST_URL = "http://127.0.0.1:3080/api/dsh-obsidian-todos";

function getRequest(method = "GET", url = REQUEST_URL) {
  return new Request(url, { method, headers: { accept: "application/json" } });
}

test("createRoute describes the authenticated read-only route", () => {
  assert.equal(ROUTE_PATH, "/api/dsh-obsidian-todos");
  assert.equal(ROUTE_PATH.startsWith("/api/"), true, "must stay under /api so the connection auth fence applies");
  const created = createRoute();
  assert.equal(created.path, ROUTE_PATH);
  assert.deepEqual(created.methods, ["GET", "HEAD"]);
  assert.equal(created.requestBody, "buffered");
  assert.equal(typeof created.fetch, "function");
  assert.equal(Object.prototype.hasOwnProperty.call(created, "handler"), false, "uses the fetch route shape, not a raw webServer route");
});

test("GET returns the fresh active-task snapshot with no-store headers", async () => {
  const root = makeVault({
    "a.md": noteText({ status: "open", importance: "high", urgency: "high", due: "2026-12-31", next: "先做 A" }),
    "b.md": noteText({ status: "doing", importance: "low", urgency: "high", related: "[[20-项目/X/项目卡|项目卡]]", next: "推进 B" }),
    "c.md": noteText({ status: "done", next: "已结束" })
  });
  try {
    const response = await handleRequest(getRequest("GET"), { vaultRoot: root });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("pragma"), "no-cache");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");

    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.vault, root);
    assert.equal(body.folder, TASKS_DIR);
    assert.equal(Number.isNaN(new Date(body.readAt).getTime()), false);
    assert.equal(body.tasks.length, 2);
    assert.deepEqual(Object.keys(body.counts).sort(), [
      "important-not-urgent",
      "important-urgent",
      "not-important-not-urgent",
      "not-important-urgent"
    ]);
    assert.equal(body.counts["important-urgent"], 1);
    assert.equal(body.counts["not-important-urgent"], 1);
    assert.equal(body.counts["important-not-urgent"], 0);
    assert.equal(body.counts["not-important-not-urgent"], 0);
    assert.deepEqual(body.warnings, []);

    const byTitle = Object.fromEntries(body.tasks.map((task) => [task.title, task]));
    assert.deepEqual(Object.keys(byTitle.a).sort(), [
      "dueAt", "group", "id", "importance", "nextStep", "related", "relatedLabel", "status", "title", "urgency"
    ], "only the public task fields are exposed");
    assert.equal(byTitle.a.dueAt, "2026-12-31");
    assert.equal(byTitle.a.nextStep, "先做 A");
    assert.equal(byTitle.b.group, "not-important-urgent");
    assert.equal(byTitle.b.status, "doing");
    assert.equal(byTitle.b.relatedLabel, "项目卡");
    assert.equal(byTitle.c, undefined);
  } finally {
    cleanup(root);
  }
});

test("HEAD returns headers only; every response is non-cacheable", async () => {
  const root = makeVault({ "a.md": noteText() });
  try {
    const response = await handleRequest(getRequest("HEAD"), { vaultRoot: root });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  } finally {
    cleanup(root);
  }
});

test("only GET and HEAD are accepted; POST is refused before any disk access", async () => {
  const missingRoot = path.join(makeTempDir(), "never-created");
  try {
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const response = await handleRequest(getRequest(method), { vaultRoot: missingRoot });
      assert.equal(response.status, 405, method);
      assert.equal(response.headers.get("allow"), "GET, HEAD");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(body.code, "method_not_allowed");
    }
    // The missing folder was never touched: a 405 must win over a 404.
    assert.equal(await handleRequest(getRequest("POST"), { vaultRoot: missingRoot }).then((r) => r.status), 405);
  } finally {
    cleanup(path.dirname(missingRoot));
  }
});

test("a missing task folder becomes a 404 with a stable code and path", async () => {
  const root = makeTempDir();
  try {
    const response = await handleRequest(getRequest("GET"), { vaultRoot: root });
    assert.equal(response.status, 404);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, "task_dir_missing");
    const expectedPath = path.join(root, ...TASKS_DIR.split("/"));
    assert.equal(body.path, expectedPath);
    assert.ok(body.error.includes(expectedPath));
    assert.equal(response.headers.get("cache-control"), "private, no-store");

    const headResponse = await handleRequest(getRequest("HEAD"), { vaultRoot: root });
    assert.equal(headResponse.status, 404);
    assert.equal(await headResponse.text(), "");
  } finally {
    cleanup(root);
  }
});

test("a missing vaultRoot configuration becomes a 400 config_missing", async () => {
  for (const options of [undefined, {}, { vaultRoot: "   " }]) {
    const response = await handleRequest(getRequest("GET"), options);
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, "config_missing");
    assert.equal(body.path, undefined, "no filesystem path is touched or echoed when configuration is missing");
    assert.equal(body.error.includes("vaultRoot"), true);
    assert.equal(response.headers.get("cache-control"), "private, no-store");

    const headResponse = await handleRequest(getRequest("HEAD"), options);
    assert.equal(headResponse.status, 400);
    assert.equal(await headResponse.text(), "");
  }
});

test("each GET re-reads the notes from disk (refresh sees new files immediately)", async () => {
  const root = makeVault({ "a.md": noteText({ next: "第一版" }) });
  try {
    const first = await (await handleRequest(getRequest("GET"), { vaultRoot: root })).json();
    assert.equal(first.tasks.length, 1);
    assert.equal(first.tasks[0].nextStep, "第一版");

    writeNote(root, "b.md", noteText({ next: "新任务", importance: "low", urgency: "low" }));
    const response = await handleRequest(getRequest("GET"), { vaultRoot: root });
    const body = await response.json();
    assert.equal(body.tasks.length, 2);
    assert.equal(body.counts["not-important-not-urgent"], 1);
    assert.equal(body.tasks.some((task) => task.nextStep === "新任务"), true);
    assert.notEqual(body.readAt, first.readAt);
  } finally {
    cleanup(root);
  }
});

test("query parameters never change the data source", async () => {
  const root = makeVault({ "a.md": noteText({ next: "只读任务" }) });
  try {
    const response = await handleRequest(
      getRequest("GET", `${REQUEST_URL}?vaultRoot=${encodeURIComponent("C:/Windows")}&path=../../&refresh=1`),
      { vaultRoot: root }
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.vault, root);
    assert.equal(body.tasks.length, 1);
    assert.equal(body.tasks[0].nextStep, "只读任务");
  } finally {
    cleanup(root);
  }
});

test("the route object works end to end through fetch()", async () => {
  const root = makeVault({ "a.md": noteText({ next: "端到端" }) });
  try {
    const created = createRoute({ vaultRoot: root });
    const response = await created.fetch(getRequest("GET"));
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.tasks[0].nextStep, "端到端");

    const head = await created.fetch(getRequest("HEAD"));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  } finally {
    cleanup(root);
  }
});
