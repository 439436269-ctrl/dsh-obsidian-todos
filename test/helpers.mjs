import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Directory holding these checks. */
export const CHECKS_DIR = path.dirname(fileURLToPath(import.meta.url));
/** Package root: the repository itself. */
export const PKG_DIR = path.resolve(CHECKS_DIR, "..");

/** Published package name. */
export const PACKAGE_NAME = "dsh-obsidian-todos";

/** Folder inside the vault that holds active task notes. */
export const TASKS_DIR = "50-待办/待办事项";

/**
 * Optional local vault for the read-only smoke test. Public CI has no vault,
 * so the test is skipped unless the caller points this at a fixture vault:
 *   OBSIDIAN_VAULT_ROOT=/path/to/vault node --test "test/*.test.mjs"
 */
export const REAL_VAULT = typeof process.env.OBSIDIAN_VAULT_ROOT === "string"
  ? process.env.OBSIDIAN_VAULT_ROOT.replace(/\\/g, "/")
  : "";

/** Absolute URL of a file inside the package under test. */
export function pkgUrl(relativePath) {
  return pathToFileURL(path.join(PKG_DIR, ...relativePath.split("/"))).href;
}

/** Create a unique owned temporary directory. */
export function makeTempDir(prefix = "dsh-obsidian-todos-") {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Remove a temporary directory this suite created. */
export function cleanup(directory) {
  try {
    rmSync(directory, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

/** Write one note under the vault's task folder. */
export function writeNote(vaultRoot, relativePath, content) {
  const target = path.join(vaultRoot, ...TASKS_DIR.split("/"), ...relativePath.split("/"));
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
  return target;
}

/**
 * Build a task note's Markdown. Pass `null` for a Property to omit it.
 * Values are quoted so the fixture stays valid YAML.
 */
export function noteText({
  status = "open",
  importance = "high",
  urgency = "low",
  due = "",
  related = "",
  next = "完成这件事。",
  extraFrontmatter = "",
  body = "暂无进展。"
} = {}) {
  const lines = ["---", "record_type: todo"];
  if (status !== null) lines.push(`todo_status: ${status}`);
  if (importance !== null) lines.push(`importance: ${importance}`);
  if (urgency !== null) lines.push(`urgency: ${urgency}`);
  if (due !== null) lines.push(`due_at: ${JSON.stringify(due)}`);
  if (related !== null) lines.push(`related_project: ${JSON.stringify(related)}`);
  if (extraFrontmatter !== "") lines.push(extraFrontmatter);
  lines.push("---", "", "## 下一步");
  if (next !== null) lines.push(`- ${next}`);
  lines.push("", "## 进展与结果", body, "");
  return lines.join("\n");
}

/** Create a temporary vault from a map of relative task path → Markdown. */
export function makeVault(notes) {
  const root = makeTempDir();
  for (const [relativePath, content] of Object.entries(notes)) writeNote(root, relativePath, content);
  return root;
}
