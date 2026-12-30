# dsh-obsidian-todos

[![npm](https://img.shields.io/npm/v/dsh-obsidian-todos.svg)](https://www.npmjs.com/package/dsh-obsidian-todos)
[![ci](https://github.com/439436269-ctrl/dsh-obsidian-todos/actions/workflows/ci.yml/badge.svg)](https://github.com/439436269-ctrl/dsh-obsidian-todos/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Obsidian 待办**：DeepSeek Harness（DSH）的左侧栏常驻入口。点开后是一个**只读**的四象限任务页，读取你指定的 Obsidian 库里 `50-待办/待办事项/` 下的活跃任务笔记。

> 一条待办 = 一篇 Markdown 笔记，Properties 是状态唯一来源。这个插件只展示，不修改任何笔记。

![Obsidian 待办页面（合成测试数据）](https://raw.githubusercontent.com/439436269-ctrl/dsh-obsidian-todos/main/docs/screenshot.png)

## 功能

- 左侧栏常驻「Obsidian 待办」入口，任何会话都能打开。
- 按 **重要 / 紧急** 四象限分组：重要·紧急、重要·不紧急、不重要·紧急、不重要·不紧急。
- 每张任务卡展示：标题（笔记文件名）、状态（`open` → 待办，`doing` → 进行中）、计划完成（`due_at`）、关联对象（`related_project`，wikilink 优先显示别名）和正文「下一步」小节的纯文本。
- 每次打开或点「刷新」都会重新从磁盘读取；页面上显示最近的读取时间。
- 中英文界面跟随主机语言，明暗主题使用宿主样式变量。
- 没有助手工具、没有后台轮询、没有网络请求、没有任何写操作。

## 安装

在 DSH 的「插件」页安装并启用 `dsh-obsidian-todos`，或在命令行：

```sh
dsh plugin --profile <profile> add dsh-obsidian-todos@0.1.0
```

要求 DSH `^0.4.0-rc.1`、Node `>=22`。

## 配置

必须填写 **`vaultRoot`**：你的 Obsidian 库（vault）的绝对路径。插件不会猜测、也没有内置的个人路径。

- 在 DSH 的插件设置里找到 `dsh-obsidian-todos`，填入 `vaultRoot`；或
- 在该 profile 的 `cordis.patch.yml` 里覆盖（`config` 是**整块替换**，当前只有这一个键）：

```yaml
- id: dsh-obsidian-todos
  config:
    vaultRoot: D:/Obsidian/MyVault
```

| 键 | 默认值 | 说明 |
|---|---|---|
| `vaultRoot` | `""` | Obsidian 库的绝对路径；配置前页面会提示尚未配置 |

配置后插件只读取 `<vaultRoot>/50-待办/待办事项/`（含子目录）。提示「找不到待办目录」时，页面会显示实际寻找的路径。

## 数据约定

数据来源是每条任务笔记的 Properties 与正文，规则与库内 `50-待办/01-TODO总表.base` 的活跃任务视图一致。

| 字段 | 取值 | 页面表现 |
|---|---|---|
| `todo_status` | `open` / `doing` / `done` / `replaced` / `dropped` | `open` 显示「待办」，`doing` 显示「进行中」；`done`、`replaced`、`dropped` 不展示；其余或缺省显示警告色的「未知状态 / 未填写状态」，但仍算活跃 |
| `importance` | `high` / `low` | 与 `urgency` 一起决定象限；只有字面值 `high` 算高 |
| `urgency` | `high` / `low` | 同上 |
| `due_at` | 日期或留空 | 原值显示，空值显示「未设定」；不推断期限、不提示逾期 |
| `related_project` | wikilink 或普通文本 | 显示别名或目标最后一段；空值显示「未关联」；悬停可看原始值 |

**活跃任务**：`todo_status` 不是 `done` / `replaced` / `dropped` 的笔记。

**四象限**：`importance=high && urgency=high` → 重要·紧急；`importance=high` → 重要·不紧急；`urgency=high` → 不重要·紧急；其余 → 不重要·不紧急。

**「下一步」**：取正文中标题为「下一步」的小节（任意级别标题、可带冒号），直到下一个标题为止；去掉列表符号、任务勾选框和 Markdown 强调标记，按纯文本逐行显示。没有该小节时显示「未填写下一步」。

象限内排序：有 `due_at` 的在前（按日期升序），再按标题排序。

### 目录结构示例

```text
<vaultRoot>/
└── 50-待办/
    └── 待办事项/
        ├── 任务甲.md
        └── 子目录/任务乙.md
```

一篇最小任务笔记：

```markdown
---
todo_status: open
importance: high
urgency: high
due_at: 2027-01-15
related_project: "[[20-项目/示例/项目卡|示例项目]]"
---

# 任务甲

## 下一步
- 把第一件具体行动写在这里。
```

## 只读与隐私

- 宿主半只调用 `readdir` 与 `readFile`；没有任何写文件、修改、移动或删除笔记的接口或按钮，也不会改 Obsidian 配置。
- 唯一的宿主接口是需要登录态的路由 `GET /api/dsh-obsidian-todos`（只接受 `GET` / `HEAD`，响应带 `Cache-Control: private, no-store`）。它挂在 DSH 的 `/api` 认证围栏后面。
- 每次打开页面或点「刷新」重新读取磁盘，不缓存结果；没有后台轮询或定时任务。
- 不联网、不注册助手工具、不保存任何偏好或笔记副本。
- 笔记无法读取时页面会跳过并提示；整个目录找不到时显示「找不到待办目录」与路径，可点「重试」。
- 库路径由用户自己配置，包内不包含任何个人路径、账号或数据。

## 已知限制

- 只展示 `50-待办/待办事项/` 下的 `*.md`；隐藏文件与符号链接会被跳过。
- 只展示「下一步」小节的纯文本，不渲染 Markdown，也不展示任务的其他小节、标签或迁移字段。
- 四象限只认字面值 `high`（与 Bases 公式一致）：属性缺失或大小写不一致都会落到对应的低档。
- 只读：修改状态、改期限等请在 Obsidian 中完成，然后在页面点「刷新」。

## 开发

```sh
npm install
npm test                     # 39 项，无需本机 Obsidian / DSH
```

可选的本地只读冒烟（设置 `OBSIDIAN_VAULT_ROOT` 后，会多跑一项对真实库的只读检查）：

```sh
OBSIDIAN_VAULT_ROOT=/path/to/your/vault npm test
```

端到端验证（临时 profile / 真实 DSH 宿主 / 无头 Chrome）的记录见 [VERIFY.md](VERIFY.md)。

### 结构

```text
index.js                宿主入口：注入 connection，挂载只读路由
lib/config.js           vaultRoot 的 Config schema、默认值与解析
lib/route.js            GET / HEAD 只读 JSON 路由
lib/vault.js            读取任务笔记：frontmatter、下一步、象限、排序
client.js               客户端半：左栏入口、主页面、样式（浏览器工厂形态）
cordis.patch.yml        DSH bundle patch（插入一行并带默认 config）
locale/                 插件列表的中英文标题与描述
icon.svg                插件图标
test/                   node:test 单元测试（不随 npm 包发布）
```

## License

[MIT](LICENSE)
