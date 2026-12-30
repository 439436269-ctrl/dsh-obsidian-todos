/**
 * Authenticated, read-only JSON route for the Obsidian todos page.
 *
 * Mounted under `/api` through `ctx.connection.fetch.register`, so the Host's
 * browser-trust fence (Host/Origin checks plus the session cookie check) runs
 * before this handler. The handler itself accepts GET and HEAD only and never
 * writes to disk.
 *
 * @module dsh-obsidian-todos/route
 */

import { readActiveTodos, TaskSourceError } from "./vault.js";

/** Route the host half registers; the client half fetches this exact path. */
export const ROUTE_PATH = "/api/dsh-obsidian-todos";

/** Responses carry task data and must never be cached by browser or proxies. */
const BASE_HEADERS = Object.freeze({
  "Cache-Control": "private, no-store",
  "Pragma": "no-cache",
  "X-Content-Type-Options": "nosniff"
});

/**
 * Describe the route for `ctx.connection.fetch.register`.
 *
 * @param {{ vaultRoot?: string }} [options] - vault root override (tests).
 * @returns {{ path: string, methods: string[], requestBody: "buffered", fetch: (request: Request) => Promise<Response> }}
 */
export function createRoute(options = {}) {
  const vaultRoot = options !== null && typeof options === "object" ? options.vaultRoot : undefined;
  return {
    path: ROUTE_PATH,
    methods: ["GET", "HEAD"],
    requestBody: "buffered",
    fetch: (request) => handleRequest(request, { vaultRoot })
  };
}

/**
 * Answer one request. Each GET re-reads the vault from disk.
 *
 * @param {Request} request - the request handed over by the connection bridge.
 * @param {{ vaultRoot?: string }} [options] - vault root override (tests).
 * @returns {Promise<Response>} JSON response.
 */
export async function handleRequest(request, options = {}) {
  const method = String(request?.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return jsonBody(405, { ok: false, code: "method_not_allowed", error: "只支持读取待办（GET / HEAD）" }, {
      head: false,
      extraHeaders: { "Allow": "GET, HEAD" }
    });
  }

  const vaultRoot = options !== null && typeof options === "object" ? options.vaultRoot : undefined;
  try {
    const snapshot = await readActiveTodos({ vaultRoot });
    return jsonBody(200, {
      ok: true,
      readAt: snapshot.readAt,
      vault: snapshot.vault,
      folder: snapshot.folder,
      tasks: snapshot.tasks,
      counts: snapshot.counts,
      warnings: snapshot.warnings
    }, { head: method === "HEAD" });
  } catch (error) {
    if (error instanceof TaskSourceError) {
      const status = error.code === "task_dir_missing" ? 404 : error.code === "config_missing" ? 400 : 500;
      return jsonBody(status, {
        ok: false,
        code: error.code,
        error: error.message,
        ...(typeof error.path === "string" ? { path: error.path } : {})
      }, { head: method === "HEAD" });
    }
    return jsonBody(500, {
      ok: false,
      code: "read_failed",
      error: "读取待办失败，请稍后重试。"
    }, { head: method === "HEAD" });
  }
}

/** Build one JSON response with the shared no-store headers. */
function jsonBody(status, body, { head = false, extraHeaders = {} } = {}) {
  return new Response(head ? null : JSON.stringify(body), {
    status,
    headers: {
      ...BASE_HEADERS,
      ...extraHeaders,
      "Content-Type": "application/json; charset=utf-8"
    }
  });
}
