/**
 * Configuration for the host half of dsh-obsidian-todos.
 *
 * The vault is never guessed or hard-coded: the user points the plugin at
 * their own Obsidian vault by setting `vaultRoot` (absolute path). Values are
 * kept in the DSH profile layer, not in this package.
 *
 * @module dsh-obsidian-todos/config
 */

import z from "@deepseek-ai/schemastery";

/** Code-side defaults; apply() may be called directly without the loader. */
export const DEFAULTS = Object.freeze({ vaultRoot: "" });

/** Schema rendered by the DSH plugin settings form. */
export const Config = z.object({
  vaultRoot: z
    .string()
    .default("")
    .description("Obsidian 知识库（vault）的绝对路径，例如 D:/Obsidian/MyVault 或 /path/to/Obsidian/MyVault。")
});

/**
 * Merge the caller's config with code-side defaults and trim the path.
 *
 * @param {unknown} config - raw plugin config from the Cordis entry.
 * @returns {{ vaultRoot: string }} resolved settings.
 */
export function resolveConfig(config) {
  const given = config !== null && typeof config === "object" ? config : {};
  const vaultRoot = typeof given.vaultRoot === "string" ? given.vaultRoot.trim() : "";
  return { vaultRoot: vaultRoot === "" ? DEFAULTS.vaultRoot : vaultRoot };
}
