import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  REAL_VAULT,
  TASKS_DIR,
  cleanup,
  makeTempDir,
  makeVault,
  noteText,
  pkgUrl,
  writeNote
} from "./helpers.mjs";

const vault = await import(pkgUrl("lib/vault.js"));
const {
  TaskSourceError,
  compareTasks,
  describeRelated,
  extractNextStep,
  parseTodoNote,
  quadrantOf,
  readActiveTodos
} = vault;

/** Content+metadata snapshot of a fixture tree, used to prove read-only behavior. */
function snapshotTree(directory) {
  const result = {};
  const walk = (current, prefix) => {
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = path.join(current, entry.name);
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        result[relative + "/"] = "dir";
        walk(absolute, relative);
      } else if (entry.isFile()) {
        const buffer = readFileSync(absolute);
        result[relative] = {
          sha256: createHash("sha256").update(buffer).digest("hex"),
          size: buffer.length,
          mtimeMs: statSync(absolute).mtimeMs
        };
      }
    }
  };
  walk(directory, "");
  return result;
}

test("constants: the task folder is fixed and no personal vault path is hard-coded", () => {
  assert.equal(TASKS_DIR, "50-待办/待办事项");
  assert.equal(vault.DEFAULT_VAULT_ROOT, undefined);
  assert.equal(/[A-Za-z]:[\\/]/.test(JSON.stringify(vault)), false, "no drive-letter path is exported as data");
});

test("missing configuration raises config_missing before touching the filesystem", async () => {
  for (const options of [undefined, {}, { vaultRoot: "" }, { vaultRoot: "   " }, { vaultRoot: null }]) {
    await assert.rejects(
      () => readActiveTodos(options),
      (error) => error instanceof TaskSourceError && error.code === "config_missing" && typeof error.path === "undefined"
    );
  }
});

test("optional local vault via OBSIDIAN_VAULT_ROOT is read without touching any file", async (t) => {
  if (REAL_VAULT === "") {
    t.skip("OBSIDIAN_VAULT_ROOT is not set; set it to a fixture vault to run this read-only smoke test");
    return;
  }
  const tasksDir = path.join(REAL_VAULT, ...TASKS_DIR.split("/"));
  if (!existsSync(tasksDir)) {
    t.skip("OBSIDIAN_VAULT_ROOT has no 50-待办/待办事项 folder");
    return;
  }
  const before = snapshotTree(tasksDir);
  const result = await readActiveTodos({ vaultRoot: REAL_VAULT });
  const after = snapshotTree(tasksDir);

  assert.deepEqual(after, before, "reading must not create, delete or modify any file");
  assert.equal(result.vault, REAL_VAULT);
  assert.equal(result.folder, TASKS_DIR);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.readAt.length > 10, true);
  assert.ok(Array.isArray(result.tasks));
  for (const task of result.tasks) {
    assert.equal(task.group, quadrantOf(task.importance, task.urgency));
    assert.equal(Object.prototype.hasOwnProperty.call(result.counts, task.group), true);
  }
  assert.equal(Object.values(result.counts).reduce((sum, n) => sum + n, 0), result.tasks.length);
});

test("active filter and quadrant rule mirror the vault Bases formulas", async () => {
  const root = makeVault({
    "a.md": noteText({ status: "open", importance: "high", urgency: "high" }),
    "b.md": noteText({ status: "doing", importance: "high", urgency: "low" }),
    "c.md": noteText({ status: "open", importance: "low", urgency: "high" }),
    "d.md": noteText({ status: "open", importance: "low", urgency: "low" }),
    "e-done.md": noteText({ status: "done", importance: "high", urgency: "high" }),
    "f-replaced.md": noteText({ status: "replaced", importance: "high", urgency: "low" }),
    "g-dropped.md": noteText({ status: "dropped", importance: "low", urgency: "high" }),
    "h-missing-status.md": noteText({ status: null, importance: "high", urgency: "low" }),
    "i-unknown-status.md": noteText({ status: "blocked", importance: "low", urgency: "low" }),
    "j-upper-status.md": noteText({ status: "OPEN", importance: "high", urgency: "high" }),
    "k-case.md": noteText({ status: "open", importance: "HIGH", urgency: "high" }),
    "l-medium.md": noteText({ status: "open", importance: "medium", urgency: "low" })
  });
  try {
    const result = await readActiveTodos({ vaultRoot: root });
    const byTitle = Object.fromEntries(result.tasks.map((task) => [task.title, task]));
    assert.equal(result.tasks.length, 9);
    assert.deepEqual(Object.keys(byTitle).sort(), ["a", "b", "c", "d", "h-missing-status", "i-unknown-status", "j-upper-status", "k-case", "l-medium"].sort());
    assert.equal(byTitle["a"].group, "important-urgent");
    assert.equal(byTitle["b"].group, "important-not-urgent");
    assert.equal(byTitle["b"].status, "doing");
    assert.equal(byTitle["c"].group, "not-important-urgent");
    assert.equal(byTitle["d"].group, "not-important-not-urgent");
    assert.equal(byTitle["e-done"], undefined);
    assert.equal(byTitle["f-replaced"], undefined);
    assert.equal(byTitle["g-dropped"], undefined);
    // Missing status is not one of the three closed values, so the Bases view keeps it active.
    assert.equal(byTitle["h-missing-status"].group, "important-not-urgent");
    assert.equal(byTitle["h-missing-status"].status, "");
    assert.equal(byTitle["i-unknown-status"].group, "not-important-not-urgent");
    assert.equal(byTitle["i-unknown-status"].status, "blocked");
    assert.equal(byTitle["j-upper-status"].status, "open");
    assert.equal(byTitle["j-upper-status"].group, "important-urgent");
    // Bases only counts the literal "high"; "HIGH" and "medium" fall to the low branch.
    assert.equal(byTitle["k-case"].importance, "HIGH");
    assert.equal(byTitle["k-case"].group, "not-important-urgent");
    assert.equal(byTitle["l-medium"].group, "not-important-not-urgent");
    assert.deepEqual(result.counts, {
      "important-urgent": 2,
      "important-not-urgent": 2,
      "not-important-urgent": 2,
      "not-important-not-urgent": 3
    });
  } finally {
    cleanup(root);
  }
});

test("scalar Properties: quotes, dates, inline comments, null-ish values and BOM/CRLF", () => {
  const raw = [
    "\uFEFF---",
    "todo_status: \"doing\"",
    "importance: high",
    "urgency: high # inline comment",
    "due_at: 2026-12-31",
    "related_project: \"[[20-项目/A/B/项目卡|别名]]\"",
    "---",
    "## 下一步",
    "- 做",
    ""
  ].join("\r\n");
  const parsed = parseTodoNote(raw, { id: "task.md" });
  assert.equal(parsed.title, "task");
  assert.equal(parsed.status, "doing");
  assert.equal(parsed.importance, "high");
  assert.equal(parsed.urgency, "high");
  assert.equal(parsed.dueAt, "2026-12-31");
  assert.equal(parsed.relatedLabel, "别名");
  assert.equal(parsed.related, "[[20-项目/A/B/项目卡|别名]]");
  assert.equal(parsed.nextStep, "做");
  assert.equal(parsed.group, "important-urgent");
  assert.equal(parsed.closed, false);

  const dueCases = [
    ["due_at: 2026-12-31", "2026-12-31"],
    ['due_at: "2026-12-31"', "2026-12-31"],
    ["due_at: '2027-01-02'", "2027-01-02"],
    ["due_at: 2026-03-01 # 计划完成", "2026-03-01"],
    ['due_at: ""', ""],
    ["due_at:", ""],
    ["due_at: ~", ""],
    ["due_at: null", ""],
    ["due_at: 2026-12-25T16:40:00+08:00", "2026-12-25T16:40:00+08:00"]
  ];
  for (const [front, expected] of dueCases) {
    const note = parseTodoNote(`---\n${front}\n---\n## 下一步\n- x\n`, { id: "x.md" });
    assert.equal(note.dueAt, expected, front);
  }

  const relatedCases = [
    ['related_project: "[[20-项目/A/B/项目卡]]"', { label: "项目卡", target: "[[20-项目/A/B/项目卡]]" }],
    ['related_project: "[[项目卡|别名]]"', { label: "别名", target: "[[项目卡|别名]]" }],
    ['related_project: "[[20-项目/A/B/项目卡#小节|带小节]]"', { label: "带小节", target: "[[20-项目/A/B/项目卡#小节|带小节]]" }],
    ['related_project: ""', { label: "", target: "" }],
    ['related_project: "项目 A"', { label: "项目 A", target: "项目 A" }],
    ['related_project: "[项目卡](20-项目/A/项目卡.md)"', { label: "项目卡", target: "20-项目/A/项目卡.md" }],
    ['related_project: "[[A|一]] 与 [[B|二]]"', { label: "一、二", target: "[[A|一]] 与 [[B|二]]" }]
  ];
  for (const [front, expected] of relatedCases) {
    const note = parseTodoNote(`---\n${front}\n---\n## 下一步\n- x\n`, { id: "x.md" });
    assert.deepEqual({ label: note.relatedLabel, target: note.relatedTarget }, expected, front);
  }

  // Escaped characters inside a double-quoted scalar.
  const escaped = parseTodoNote('---\nrelated_project: "他说 \\"你好\\" \\\\ ok"\n---\n', { id: "e.md" });
  assert.equal(escaped.related, '他说 "你好" \\ ok');
  // Empty quoted strings become "".
  assert.deepEqual(describeRelated(''), { label: "", target: "" });
  assert.deepEqual(describeRelated("   "), { label: "", target: "" });
});

test("下一步 section: extracted as plain text, list markers and inline markup removed", () => {
  const body = [
    "# 任务",
    "",
    "> [!todo] 待办",
    "",
    "## 下一步",
    "- **第一步**：打开 [[20-项目/A/项目卡|项目卡]]",
    "- [ ] 联系 [同事](https://example.com) 并确认",
    "  1. 子项 `code` 与 __重点__",
    "",
    "补充一段说明。",
    "",
    "## 进展与结果",
    "- 不应出现",
    ""
  ].join("\n");
  const note = parseTodoNote(`---\ntodo_status: open\n---\n${body}`, { id: "x.md" });
  assert.equal(
    note.nextStep,
    "第一步：打开 项目卡\n联系 同事 并确认\n子项 code 与 重点\n\n补充一段说明。"
  );

  // Heading variants and missing/empty sections.
  assert.equal(extractNextStep("## 下一步：\n- 继续\n## 其他\n- 停"), "继续");
  assert.equal(extractNextStep("### 下一步\n正文 \n### 下一节\n停"), "正文");
  assert.equal(extractNextStep("## 下一步\n\n## 进展与结果\n- 停"), "");
  assert.equal(extractNextStep("## 下一步计划\n- 不应提取"), "");
  assert.equal(extractNextStep("## 进展与结果\n- 完成"), "");
  assert.equal(extractNextStep("没有小节"), "");
});

test("folder walk: nested notes, titles, ignored files and closed notes", async () => {
  const root = makeVault({
    "root.md": noteText({ next: "根任务" }),
    "sub/child.md": noteText({ next: "子任务" }),
    "sub/deep/grand.md": noteText({ next: "孙任务" }),
    ".hidden.md": noteText({ next: "隐藏" }),
    "sub/.hidden.md": noteText({ next: "隐藏" }),
    "image.png": "not markdown",
    "readme.txt": "not markdown",
    "done.md": noteText({ status: "done", next: "已完成" })
  });
  try {
    const result = await readActiveTodos({ vaultRoot: root });
    const ids = result.tasks.map((task) => task.id).sort();
    assert.deepEqual(ids, ["root.md", "sub/child.md", "sub/deep/grand.md"]);
    const byId = Object.fromEntries(result.tasks.map((task) => [task.id, task]));
    assert.equal(byId["root.md"].title, "root");
    assert.equal(byId["sub/child.md"].title, "child");
    assert.equal(byId["sub/deep/grand.md"].title, "grand");
    assert.equal(byId["root.md"].nextStep, "根任务");
    assert.equal(byId["sub/child.md"].nextStep, "子任务");
    assert.equal(byId["sub/deep/grand.md"].nextStep, "孙任务");
    assert.deepEqual(result.warnings, []);
  } finally {
    cleanup(root);
  }
});

test("every call re-reads disk (no cache) and never writes, creates or deletes files", async () => {
  const root = makeTempDir();
  try {
    const first = writeNote(root, "one.md", noteText({ next: "初版" }));
    const tasksDir = path.join(root, ...TASKS_DIR.split("/"));

    const before = snapshotTree(tasksDir);
    const read1 = await readActiveTodos({ vaultRoot: root });
    assert.deepEqual(snapshotTree(tasksDir), before, "a read must leave the folder byte-for-byte unchanged");
    assert.equal(read1.tasks.length, 1);
    assert.equal(read1.tasks[0].nextStep, "初版");

    // Same reader instance, new call: edits are visible immediately.
    writeFileSync(first, noteText({ next: "第二版", due: "2026-12-31", status: "doing" }), "utf8");
    const read2 = await readActiveTodos({ vaultRoot: root });
    assert.equal(read2.tasks.length, 1);
    assert.equal(read2.tasks[0].nextStep, "第二版");
    assert.equal(read2.tasks[0].dueAt, "2026-12-31");
    assert.equal(read2.tasks[0].status, "doing");
    // Do not assert that readAt strictly differs: two reads can share the same
    // millisecond on a fast runner. The changed content above is the proof.
    assert.equal(Number.isNaN(new Date(read2.readAt).getTime()), false);
    assert.equal(new Date(read2.readAt).getTime() >= new Date(read1.readAt).getTime(), true);

    const second = writeNote(root, "two.md", noteText({ next: "新增" }));
    const read3 = await readActiveTodos({ vaultRoot: root });
    assert.equal(read3.tasks.length, 2);

    rmSync(second);
    const read4 = await readActiveTodos({ vaultRoot: root });
    assert.equal(read4.tasks.length, 1);
    assert.equal(read4.tasks[0].title, "one");
  } finally {
    cleanup(root);
  }
});

test("tasks inside a quadrant sort by planned completion date first, then title", async () => {
  const root = makeVault({
    "无期限B.md": noteText({ due: "" }),
    "无期限A.md": noteText({ due: "" }),
    "晚.md": noteText({ due: "2026-12-31" }),
    "早.md": noteText({ due: "2026-01-05" }),
    "同期限B.md": noteText({ due: "2026-06-01" }),
    "同期限A.md": noteText({ due: "2026-06-01" })
  });
  try {
    const result = await readActiveTodos({ vaultRoot: root });
    assert.equal(result.tasks.every((task) => task.group === "important-not-urgent"), true);
    assert.deepEqual(
      result.tasks.map((task) => task.title),
      ["早", "同期限A", "同期限B", "晚", "无期限A", "无期限B"]
    );
    // compareTasks is the shared comparator exported for tests.
    assert.equal(compareTasks({ dueAt: "2026-01-01", title: "b" }, { dueAt: "2026-01-02", title: "a" }) < 0, true);
    assert.equal(compareTasks({ dueAt: "", title: "a" }, { dueAt: "2026-01-02", title: "z" }) > 0, true);
  } finally {
    cleanup(root);
  }
});

test("missing or non-directory task folder raises task_dir_missing with the path", async () => {
  const emptyRoot = makeTempDir();
  const missingRoot = path.join(makeTempDir(), "does-not-exist");
  const fileRoot = makeTempDir();
  try {
    const expectedDir = path.join(emptyRoot, "50-待办", "待办事项");
    for (const [root, expectedPath] of [[emptyRoot, expectedDir], [missingRoot, path.join(missingRoot, "50-待办", "待办事项")]]) {
      await assert.rejects(
        () => readActiveTodos({ vaultRoot: root }),
        (error) => {
          assert.ok(error instanceof TaskSourceError);
          assert.equal(error.name, "TaskSourceError");
          assert.equal(error.code, "task_dir_missing");
          assert.equal(error.path, expectedPath);
          assert.ok(error.message.includes(expectedPath));
          return true;
        }
      );
    }
    // A plain file where the task folder should be is reported the same way (ENOTDIR).
    const parent = path.join(fileRoot, "50-待办");
    writeNote(fileRoot, "placeholder.md", noteText());
    rmSync(path.join(parent, "待办事项"), { recursive: true, force: true });
    writeFileSync(path.join(parent, "待办事项"), "not a directory", "utf8");
    await assert.rejects(
      () => readActiveTodos({ vaultRoot: fileRoot }),
      (error) => error instanceof TaskSourceError && error.code === "task_dir_missing"
    );
  } finally {
    cleanup(emptyRoot);
    cleanup(fileRoot);
    cleanup(path.dirname(missingRoot));
  }
});

test("frontmatter edge cases: missing/unclosed frontmatter, unrelated keys, block scalars", () => {
  const noFront = parseTodoNote("## 下一步\n- 做\n", { id: "x.md" });
  assert.equal(noFront.status, "");
  assert.equal(noFront.nextStep, "做");
  assert.equal(noFront.group, "not-important-not-urgent");
  assert.equal(noFront.closed, false);

  const unclosed = parseTodoNote("---\ntodo_status: open\n## 下一步\n- x\n", { id: "x.md" });
  assert.equal(unclosed.status, "");
  assert.equal(unclosed.nextStep, "x");

  const withExtra = parseTodoNote(
    [
      "---",
      "tags:",
      "  - 待办/任务",
      "title: 测试",
      "todo_status: doing",
      "importance: high",
      "urgency: high",
      "due_at: 2026-12-31",
      'related_project: "[[20-项目/X/项目卡|块别名]]"',
      "outcome: >-",
      "  多行",
      "  文本",
      "source_note_id: abc",
      "---",
      "## 下一步",
      "- 继续",
      ""
    ].join("\n"),
    { id: "t.md" }
  );
  assert.equal(withExtra.status, "doing");
  assert.equal(withExtra.group, "important-urgent");
  assert.equal(withExtra.dueAt, "2026-12-31");
  assert.equal(withExtra.relatedLabel, "块别名");
  assert.equal(withExtra.nextStep, "继续");

  const block = parseTodoNote(
    ["---", "todo_status: open", "importance: high", "urgency: low", "related_project: |-", "  [[20-项目/X/项目卡|块别名]]", "due_at: 2027-02-03", "---", "## 下一步", "- 块", ""].join("\n"),
    { id: "b.md" }
  );
  assert.equal(block.related, "[[20-项目/X/项目卡|块别名]]");
  assert.equal(block.relatedLabel, "块别名");
  assert.equal(block.dueAt, "2027-02-03");
  assert.equal(block.nextStep, "块");

  for (const status of ["done", "replaced", "dropped"]) {
    assert.equal(parseTodoNote(`---\ntodo_status: ${status}\n---\n`, { id: "c.md" }).closed, true, status);
  }
  for (const status of ["open", "doing", "", "blocked"]) {
    assert.equal(parseTodoNote(status === "" ? "---\n---\n" : `---\ntodo_status: ${status}\n---\n`, { id: "c.md" }).closed, false, status);
  }
});

test("quadrantOf covers all four combinations and treats everything except literal high as low", () => {
  assert.equal(quadrantOf("high", "high"), "important-urgent");
  assert.equal(quadrantOf("high", "low"), "important-not-urgent");
  assert.equal(quadrantOf("low", "high"), "not-important-urgent");
  assert.equal(quadrantOf("low", "low"), "not-important-not-urgent");
  assert.equal(quadrantOf("", ""), "not-important-not-urgent");
  assert.equal(quadrantOf("HIGH", "high"), "not-important-urgent");
  assert.equal(quadrantOf("high", "HIGH"), "important-not-urgent");
  assert.equal(quadrantOf("medium", "urgent"), "not-important-not-urgent");
});
