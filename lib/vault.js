/**
 * Read-only reader for the Obsidian vault's active task notes.
 *
 * Data source: `<vault>/50-待办/待办事项/` (Markdown notes, sub-folders included).
 * The classification mirrors the vault's own `50-待办/01-TODO总表.base`:
 *   - active  = todo_status is not one of done / replaced / dropped
 *   - quadrant = importance === "high" ? (urgency === "high" ? important-urgent
 *                : important-not-urgent) : (urgency === "high" ? not-important-urgent
 *                : not-important-not-urgent)
 * Only `readdir` and `readFile` are used here; nothing is ever written.
 *
 * @module dsh-obsidian-todos/vault
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/** Folder that holds one note per active task, relative to the vault root. */
export const TASKS_DIRECTORY = "50-待办/待办事项";

/** Task statuses that mean "no longer active" in the vault's Bases view. */
export const CLOSED_STATUSES = Object.freeze(["done", "replaced", "dropped"]);

/** The four quadrant ids, in display order (important/urgent matrix). */
export const QUADRANT_GROUPS = Object.freeze([
  "important-urgent",
  "important-not-urgent",
  "not-important-urgent",
  "not-important-not-urgent"
]);

/** Frontmatter keys this reader exposes. */
export const PROPERTY_KEYS = Object.freeze([
  "todo_status",
  "importance",
  "urgency",
  "due_at",
  "related_project"
]);

const TASK_SUFFIX = ".md";
const MAX_DEPTH = 8;

/**
 * A failure that the route can turn into a user-facing message.
 * `code` is a stable identifier; `path` is present for missing-folder errors.
 */
export class TaskSourceError extends Error {
  /**
   * @param {string} code - stable error code.
   * @param {string} message - human-readable explanation.
   * @param {string} [sourcePath] - the directory involved, when relevant.
   */
  constructor(code, message, sourcePath) {
    super(message);
    this.name = "TaskSourceError";
    this.code = code;
    if (sourcePath !== undefined) this.path = sourcePath;
  }
}

/**
 * Read every active task note from disk. No cache: each call re-lists and
 * re-reads the files, so any edit made in Obsidian is picked up immediately.
 *
 * @param {{ vaultRoot?: string }} [options] - vault root override (tests).
 * @returns {Promise<{
 *   readAt: string, vault: string, folder: string,
 *   tasks: Array<object>, counts: Record<string, number>,
 *   warnings: Array<{ file: string, message: string }>
 * }>} the fresh snapshot.
 */
export async function readActiveTodos(options = {}) {
  const configuredRoot = options !== null && typeof options === "object" ? options.vaultRoot : undefined;
  const vaultRoot = typeof configuredRoot === "string" ? configuredRoot.trim() : "";
  if (vaultRoot === "") {
    throw new TaskSourceError(
      "config_missing",
      "尚未配置 Obsidian 库路径（vaultRoot）：请在 DSH 设置中为 dsh-obsidian-todos 填写本机 vault 的绝对路径。"
    );
  }
  const tasksDir = path.join(vaultRoot, ...TASKS_DIRECTORY.split("/"));
  const files = [];
  const warnings = [];

  await collectNoteFiles(tasksDir, "", 0, files, warnings);

  const tasks = [];
  for (const file of files) {
    let source;
    try {
      source = await readFile(file.absolute, "utf8");
    } catch {
      warnings.push({ file: file.relative, message: "无法读取文件" });
      continue;
    }
    const note = parseTodoNote(source, { id: file.relative });
    if (note.closed) continue;
    tasks.push(toPublicTask(note));
  }
  tasks.sort(compareTasks);

  return {
    readAt: new Date().toISOString(),
    vault: vaultRoot,
    folder: TASKS_DIRECTORY,
    tasks,
    counts: countGroups(tasks),
    warnings
  };
}

/**
 * Walk the task folder (depth-first, deterministic order) and collect `.md`
 * files. Hidden entries and symbolic links are skipped so only regular notes
 * under the configured vault folder are read.
 */
async function collectNoteFiles(directory, relativeDir, depth, out, warnings) {
  if (depth > MAX_DEPTH) return;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (depth === 0) {
      throw missingOrUnreadable(error, directory);
    }
    warnings.push({ file: relativeDir === "" ? "." : relativeDir, message: "无法读取子目录" });
    return;
  }
  entries.sort((a, b) => String(a.name).localeCompare(String(b.name), "zh-Hans-CN"));
  for (const entry of entries) {
    const name = String(entry.name);
    if (name.startsWith(".")) continue;
    if (typeof entry.isSymbolicLink === "function" && entry.isSymbolicLink()) continue;
    const absolute = path.join(directory, name);
    const relative = relativeDir === "" ? name : `${relativeDir}/${name}`;
    if (typeof entry.isDirectory === "function" && entry.isDirectory()) {
      await collectNoteFiles(absolute, relative, depth + 1, out, warnings);
      continue;
    }
    if (typeof entry.isFile === "function" && entry.isFile() && name.toLowerCase().endsWith(TASK_SUFFIX)) {
      out.push({ absolute, relative });
    }
  }
}

/** Map a top-level directory error onto the plugin's stable error codes. */
function missingOrUnreadable(error, directory) {
  const code = error !== null && typeof error === "object" ? error.code : undefined;
  if (code === "ENOENT" || code === "ENOTDIR") {
    return new TaskSourceError("task_dir_missing", `找不到待办目录：${directory}`, directory);
  }
  return new TaskSourceError("source_unreadable", `待办目录暂时无法读取：${directory}`, directory);
}

/**
 * Parse one task note: frontmatter Properties + the body's "下一步" section.
 *
 * @param {string} source - raw Markdown text of the note.
 * @param {{ id?: string }} [options] - path of the note relative to the task folder.
 * @returns {object} the parsed note (including internal classification fields).
 */
export function parseTodoNote(source, options = {}) {
  const { properties, body } = splitFrontmatter(source);
  const id = typeof options.id === "string" ? options.id : "";

  const status = normalizeToken(properties.todo_status);
  const importance = scalarText(properties.importance);
  const urgency = scalarText(properties.urgency);
  const dueAt = scalarText(properties.due_at);
  const related = scalarText(properties.related_project);
  const relatedParts = describeRelated(related);
  const closed = CLOSED_STATUSES.includes(status);
  const quadrant = quadrantOf(importance, urgency);

  return {
    id,
    title: titleFromId(id),
    status,
    importance,
    urgency,
    dueAt,
    related,
    relatedLabel: relatedParts.label,
    relatedTarget: relatedParts.target,
    nextStep: extractNextStep(body),
    quadrant,
    closed,
    group: quadrant
  };
}

/** The fields sent to the browser for one active task. */
function toPublicTask(note) {
  return {
    id: note.id,
    title: note.title,
    status: note.status,
    importance: note.importance,
    urgency: note.urgency,
    dueAt: note.dueAt,
    related: note.related,
    relatedLabel: note.relatedLabel,
    nextStep: note.nextStep,
    group: note.group
  };
}

/**
 * Compute the quadrant id exactly like the vault's Bases formula: only the
 * literal value "high" counts as high; every other value (including a missing
 * or differently-cased one) falls to the low branch.
 *
 * @param {string} importance - trimmed importance value.
 * @param {string} urgency - trimmed urgency value.
 * @returns {string} one of {@link QUADRANT_GROUPS}.
 */
export function quadrantOf(importance, urgency) {
  const important = scalarText(importance) === "high";
  const urgent = scalarText(urgency) === "high";
  if (important && urgent) return "important-urgent";
  if (important) return "important-not-urgent";
  if (urgent) return "not-important-urgent";
  return "not-important-not-urgent";
}

/** Count tasks per quadrant (all four keys are always present). */
export function countGroups(tasks) {
  const counts = {};
  for (const group of QUADRANT_GROUPS) counts[group] = 0;
  for (const task of tasks) {
    if (task !== null && typeof task === "object" && Object.prototype.hasOwnProperty.call(counts, task.group)) {
      counts[task.group] += 1;
    }
  }
  return counts;
}

/**
 * Display order inside a quadrant: tasks with a planned completion date first
 * (earliest first), then by title. The same rule is mirrored in the client.
 */
export function compareTasks(a, b) {
  const dueA = typeof a?.dueAt === "string" ? a.dueAt.trim() : "";
  const dueB = typeof b?.dueAt === "string" ? b.dueAt.trim() : "";
  if (dueA !== "" && dueB !== "") {
    const byDue = dueA.localeCompare(dueB);
    if (byDue !== 0) return byDue;
  } else if (dueA !== dueB) {
    return dueA !== "" ? -1 : 1;
  }
  const titleA = String(a?.title ?? a?.id ?? "");
  const titleB = String(b?.title ?? b?.id ?? "");
  return titleA.localeCompare(titleB, "zh-Hans-CN");
}

/** Title = note file name without the `.md` suffix. */
export function titleFromId(id) {
  const base = String(id).split("/").pop() ?? "";
  return base.toLowerCase().endsWith(TASK_SUFFIX) ? base.slice(0, -TASK_SUFFIX.length) : base;
}

/** Lower-case a YAML-ish token; missing / null-ish values become "". */
function normalizeToken(value) {
  return scalarText(value).trim().toLowerCase();
}

/** Coerce a parsed scalar to trimmed text (non-strings become empty). */
function scalarText(value) {
  if (typeof value !== "string") return "";
  return value.trim();
}

/**
 * Split a note into its YAML frontmatter map and body. The frontmatter must
 * start on the first line (after an optional BOM) and close with `---` or `...`.
 */
export function splitFrontmatter(source) {
  const text = String(source ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  if (lines.length === 0 || lines[0].trim() !== "---") {
    return { properties: {}, body: text, hasFrontmatter: false };
  }
  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    const marker = lines[index].trim();
    if (marker === "---" || marker === "...") {
      closing = index;
      break;
    }
  }
  if (closing === -1) {
    // Unclosed frontmatter is not frontmatter: keep the whole note as body.
    return { properties: {}, body: text, hasFrontmatter: false };
  }
  const properties = parseFrontmatter(lines.slice(1, closing));
  return { properties, body: lines.slice(closing + 1).join("\n"), hasFrontmatter: true };
}

/**
 * Minimal top-level YAML map parser for scalar Properties. Supports plain
 * scalars, single/double-quoted scalars, inline comments and block scalars
 * (`|`, `>`). Nested maps / sequences are ignored: this plugin only reads
 * simple task Properties.
 */
export function parseFrontmatter(lines) {
  const properties = {};
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    index += 1;
    if (line.trim() === "" || /^\s*#/.test(line) || /^\s/.test(line)) continue;
    const match = /^([^\s#][^:]*?)\s*:\s*(.*)$/.exec(line);
    if (match === null) continue;
    const key = match[1].trim();
    const rawValue = match[2];
    if (!PROPERTY_KEYS.includes(key)) {
      // Skip a block scalar / nested block that belongs to an unrelated key.
      if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(rawValue.trim())) {
        while (index < lines.length && (lines[index].trim() === "" || /^\s/.test(lines[index]))) index += 1;
      }
      continue;
    }
    const blockMatch = /^([|>])([+-]?)\d*\s*(?:#.*)?$/.exec(rawValue.trim());
    if (blockMatch !== null) {
      const blockLines = [];
      while (index < lines.length && (lines[index].trim() === "" || /^\s/.test(lines[index]))) {
        blockLines.push(lines[index]);
        index += 1;
      }
      properties[key] = parseBlockScalar(blockLines, blockMatch[1], blockMatch[2]);
      continue;
    }
    properties[key] = parseScalar(rawValue);
  }
  return properties;
}

/** Decode one single-line YAML scalar to a plain string. */
function parseScalar(rawValue) {
  const text = String(rawValue ?? "").trim();
  if (text === "" || text === "~" || /^null$/i.test(text)) return "";
  if (text.startsWith("\"")) {
    let out = "";
    for (let index = 1; index < text.length; index += 1) {
      const char = text[index];
      if (char === "\\") {
        const escaped = text[index + 1];
        if (escaped === undefined) break;
        const table = { n: "\n", t: "\t", r: "\r", "\"": "\"", "\\": "\\", "/": "/" };
        out += Object.prototype.hasOwnProperty.call(table, escaped) ? table[escaped] : escaped;
        index += 1;
        continue;
      }
      if (char === "\"") break;
      out += char;
    }
    return out;
  }
  if (text.startsWith("'")) {
    let out = "";
    for (let index = 1; index < text.length; index += 1) {
      const char = text[index];
      if (char === "'") {
        if (text[index + 1] === "'") {
          out += "'";
          index += 1;
          continue;
        }
        break;
      }
      out += char;
    }
    return out;
  }
  // Plain scalar: a comment starts at a `#` preceded by whitespace.
  const commentAt = text.search(/\s#/);
  return (commentAt === -1 ? text : text.slice(0, commentAt)).trim();
}

/** Join a YAML block scalar (`|` literal or `>` folded) into a string. */
function parseBlockScalar(rawLines, style, chomping) {
  const lines = rawLines.map((line) => String(line).replace(/\t/g, "    "));
  let indent = Infinity;
  for (const line of lines) {
    if (line.trim() === "") continue;
    indent = Math.min(indent, /^\s*/.exec(line)[0].length);
  }
  const stripped = lines.map((line) => (line.trim() === "" ? "" : line.slice(indent === Infinity ? 0 : indent)));
  while (stripped.length > 0 && stripped[stripped.length - 1] === "") stripped.pop();
  let text;
  if (style === ">") {
    text = "";
    for (let index = 0; index < stripped.length; index += 1) {
      const line = stripped[index];
      if (line === "") { text += "\n"; continue; }
      if (index > 0 && stripped[index - 1] !== "") text += " ";
      text += line;
    }
  } else {
    text = stripped.join("\n");
  }
  if (chomping === "-") return text.replace(/\n+$/, "");
  return text;
}

/** Turn a frontmatter value into a display label and a tooltip target. */
export function describeRelated(rawValue) {
  const value = typeof rawValue === "string" ? rawValue.trim() : "";
  if (value === "") return { label: "", target: "" };
  const wikilinks = Array.from(value.matchAll(/\[\[([^\[\]]+)\]\]/g));
  if (wikilinks.length > 0) {
    const labels = [];
    for (const match of wikilinks) {
      const inner = match[1];
      const pipe = inner.indexOf("|");
      const targetPart = pipe === -1 ? inner : inner.slice(0, pipe);
      const aliasPart = pipe === -1 ? "" : inner.slice(pipe + 1);
      const target = targetPart.split("#")[0].trim();
      const alias = aliasPart.trim();
      if (alias !== "") {
        labels.push(alias);
        continue;
      }
      const segments = target.split("/").filter((segment) => segment !== "");
      const last = segments.length > 0 ? segments[segments.length - 1] : target;
      if (last !== "") labels.push(last);
    }
    if (labels.length > 0) return { label: labels.join("、"), target: value };
  }
  const markdownLink = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(value);
  if (markdownLink !== null) {
    return { label: markdownLink[1].trim(), target: markdownLink[2].trim() };
  }
  return { label: value, target: value };
}

/**
 * Extract the body text of the note's "下一步" section (any heading level,
 * optional trailing colon). Text stops at the next Markdown heading.
 * Returns plain text: list markers, task checkboxes, emphasis markers and
 * wikilinks are reduced to their readable text.
 */
export function extractNextStep(body) {
  const lines = String(body ?? "").replace(/\r\n?/g, "\n").split("\n");
  let contentStart = -1;
  for (let index = 0; index < lines.length; index += 1) {
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(lines[index]);
    if (heading === null) continue;
    const title = heading[1].trim().replace(/[:：]\s*$/, "").trim();
    if (title === "下一步") {
      contentStart = index + 1;
      break;
    }
  }
  if (contentStart === -1) return "";

  const collected = [];
  for (let index = contentStart; index < lines.length; index += 1) {
    if (/^\s{0,3}#{1,6}\s+/.test(lines[index])) break;
    collected.push(lines[index]);
  }
  while (collected.length > 0 && collected[0].trim() === "") collected.shift();
  while (collected.length > 0 && collected[collected.length - 1].trim() === "") collected.pop();

  const out = [];
  for (const line of collected) {
    let text = line.trim();
    if (text === "") {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    text = text.replace(/^>\s?/, "");
    text = text.replace(/^(?:[-*+]|\d+[.)])\s+/, "");
    text = text.replace(/^\[[ xX]\]\s+/, "");
    text = toPlainInline(text);
    if (text === "") continue;
    out.push(text);
  }
  return out.join("\n").trim();
}

/** Reduce inline Markdown to readable plain text for the "下一步" preview. */
function toPlainInline(text) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\[\]]+)\]\]/g, (_whole, inner) => {
      const pipe = inner.indexOf("|");
      if (pipe !== -1) return inner.slice(pipe + 1).trim();
      const target = inner.split("#")[0].trim();
      const segments = target.split("/").filter((segment) => segment !== "");
      return segments.length > 0 ? segments[segments.length - 1] : target;
    })
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/`([^`]+)`/g, "$1");
}
