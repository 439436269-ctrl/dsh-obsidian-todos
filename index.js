/**
 * Host half of "Obsidian 待办": mounts the authenticated, read-only route that
 * reads active tasks from the configured Obsidian vault. The browser half
 * (`./client`) draws the sidebar entry and the four-quadrant page.
 *
 * No tools, no storage, no timers and no write operations are registered.
 *
 * @module dsh-obsidian-todos
 */

import { Config, resolveConfig } from "./lib/config.js";
import { createRoute } from "./lib/route.js";

/** Cordis plugin name. */
export const name = "obsidian-todos";

/** Only the connection service is needed (for the authenticated /api route). */
export const inject = ["connection"];

/** Configuration schema (vaultRoot). */
export { Config };

/**
 * Register the route; the connection service disposes it when this plugin
 * unloads.
 *
 * @param {object} ctx - host plugin context.
 * @param {{ vaultRoot?: string }} [config] - plugin config from the Cordis entry.
 */
export function apply(ctx, config = {}) {
  const settings = resolveConfig(config);
  ctx.effect(
    () => ctx.connection.fetch.register(createRoute({ vaultRoot: settings.vaultRoot })),
    "obsidian-todos: read-only vault route"
  );
}
