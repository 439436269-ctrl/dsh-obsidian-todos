# Verification — dsh-obsidian-todos 0.1.0

日期：2026-12-30（Asia/Shanghai） · DSH **0.4.0-rc.1** · Node v24.22.1 · Windows 11（ARM64） · 系统 Chrome + playwright-core 1.64.1

> 公共版本的所有测试数据都是仓库内的合成夹具（`test/fixtures/vault`）；没有引用、复制或展示任何个人 Obsidian 笔记、账号、设备名或本机目录。

## 1. 单元测试（L1）

```sh
npm install
npm test
# node --test "test/*.test.mjs"
```

结果（无环境变量）：**42 tests, 41 pass, 1 skipped, 0 fail** —— 跳过的是需要 `OBSIDIAN_VAULT_ROOT` 的本地只读冒烟。

```sh
OBSIDIAN_VAULT_ROOT=<某台机器上的真实 vault> npm test
```

本机带真实只读库再跑：**42 pass, 0 skipped, 0 fail**；读取前后该目录内容与 mtime 快照一致（只读）。

覆盖：

- **配置**：`Config` schema 默认 `{ vaultRoot: "" }`；`resolveConfig` 对 undefined/null/非字符串/空白回退为空并 trim；非法形态（数组、`vaultRoot: null` 等）不崩溃。
- **未配置**：`readActiveTodos()` 在访问文件系统之前抛 `TaskSourceError("config_missing")`；路由映射为 `400 { ok:false, code:"config_missing" }`、不带 `path`、HEAD 无 body、同样带 no-store 头。
- **解析**：YAML frontmatter 引号/注释/日期/时间戳/空值/BOM/CRLF、wikilink 别名、多链接、Markdown 链接、块标量、无关嵌套键；「下一步」小节任意标题级别、停止于下一个标题、列表/任务框/强调/代码/链接归为纯文本。
- **四象限与活跃集**：与库内 Bases 公式一致——只有字面 `high` 算高；`done` / `replaced` / `dropped` 排除，缺失/未知/大写状态保留并标警告；9 条夹具覆盖四象限与边界。
- **读取行为**：每次调用重新 readdir/readFile，编辑/新增/删除立即可见；读前后目录快照（sha256 + size + mtime）一致；隐藏文件与符号链接被跳过；子目录读取；缺失目录 → `task_dir_missing`（含路径）。
- **路由**：仅 GET / HEAD；POST/PUT/PATCH/DELETE → 405 且在碰磁盘之前；`Cache-Control: private, no-store`、`Pragma: no-cache`、`X-Content-Type-Options: nosniff`；查询参数不改变数据源；HEAD 无 body。
- **宿主入口**：`name="obsidian-todos"`、`inject=["connection"]`、`Config` 为 schemastery schema；`apply(ctx, { vaultRoot })` 只通过 `ctx.connection.fetch.register` 注册 1 条路由并在 `ctx.effect` 里释放；未配置时仍挂载路由并报告 `config_missing`。
- **客户端 bundle**：`window.__ModuleLoader__.load` 的 `id === "dsh-obsidian-todos"`；仅 require `react`；`inject=["slots","locale","layout"]`；`main.key === sidebar.panellist.id === 包名`；侧栏 `order=30`；中英文词典注册与卸载；所有用到的 `t()` / `plural()` 键在中英文词典里都存在；样式挂在 `[data-dsh-obsidian-todos]` 作用域下；卸载清理且只在拥有当前面板时切换回对话；无 `POST`、无 timer、无轮询、无 storage。
- **manifest / 打包**：`name=dsh-obsidian-todos`、semver、非 private、`publishConfig.access=public`、仅 `@deepseek-ai/schemastery` 一个运行时依赖、无 peerDependencies、无 lifecycle 脚本；`files` 覆盖全部运行时资源；`cordis.patch.yml` 只插入一行 `id/name: dsh-obsidian-todos` 且带 `config.vaultRoot: ""`；locale `meta.title`/`description` 无 HTML/链接；原始自包含 SVG 图标（855 B）。

## 2. 隐私门（P5）

```sh
python <skills>/dsh-plugin-privacy-gate/scripts/privacy_scan.py .
```

结果：**零命中（exit 0）**。

- 运行时源码无任何盘符路径 / `homedir` / `process.env` / `USERPROFILE` / `APPDATA`；`DEFAULT_VAULT_ROOT` 已移除。
- 测试与夹具只用合成的 `urgent-task` / `schedule-task` / `delegate-task` / `later-task` / `closed-task` / `子任务` 等名称；README 与示例路径均为占位（如 `D:/Obsidian/MyVault`、`/path/to/…`）。
- 包内不含截图、测试、VERIFY、CHANGELOG、脚本、任何 `.env` 或凭据。

## 3. npm 打包内容（P7 预检）

```sh
npm pack
```

`dsh-obsidian-todos-0.1.0.tgz`，**12 files**，约 23.5 kB（registry 元数据 unpackedSize = 75,366 B）：

`LICENSE  README.md  client.js  cordis.patch.yml  icon.svg  index.js  lib/config.js  lib/route.js  lib/vault.js  locale/en.json  locale/zh.json  package.json`

不含 `test/`、`scripts/`、`docs/`、`VERIFY.md`、`CHANGELOG.md`、`node_modules/`、`.github/`。

## 4. 宿主装载（L3）— 隔离临时 profile

不使用 desktop profile。新建临时 `DSH_HOME`，由 CLI 生成 `web` profile 模板，然后：

```sh
dsh plugin --profile web add file:<abs>/dsh-obsidian-todos-0.1.0.tgz   # exit 0
dsh --profile web --dump-config                                        # exit 0
```

- `dependencies` 出现 `dsh-obsidian-todos`，`dsh.profile.bundles` 自动追加 `dsh-obsidian-todos`；真实安装为 unpacked 目录（不是 link），`lib/config.js` 存在，pnpm 一并装上了 `@deepseek-ai/schemastery`。
- `--dump-config` 输出（注释行标为 profile patch 命中）：

```yaml
# == dsh-obsidian-todos, patched by <tmp>/profiles/web/cordis.patch.yml
- id: dsh-obsidian-todos
  name: dsh-obsidian-todos
  config:
    vaultRoot: <tmp>/fixture-vault
```

- 启动 `dsh --profile web --no-open --port 0`：8 秒内打印带一次性 token 的地址；**stderr 为空**。

## 5. 真机端到端（L4）— 临时 profile + 真实 Host + 无头 Chrome

脚本：`scripts/e2e-smoke.mjs`（仓库内，需本机 playwright-core 与 Chrome，不进 CI 也不进 npm 包）。
夹具：`test/fixtures/vault` 的临时副本——5 条活跃任务（2/1/1/1 四象限）+ 1 条 done + 1 条子目录任务；`vaultRoot` 通过临时 profile 的 `cordis.patch.yml` 注入。

结果：**9 / 9 PASS，exit 0**，报告 `e2e-report.json` 存于验证临时目录。摘要：

| 检查 | 结果 |
|---|---|
| 打开带 token 的地址后 shell 加载并出现 Obsidian 条目 | PASS |
| `window.__DSH_BOOT__` 的 JSON 包含客户端模块 `dsh-obsidian-todos` | PASS |
| 侧栏按钮 `Obsidian 待办` 可见 | PASS |
| 点击后主面板渲染、内容区可见、刷新按钮可用 | PASS |
| 标题 `Obsidian 待办` / `只读` 徽标 / 4 个象限标题与提示 | PASS |
| 5 条活跃任务按 2/1/1/1 分布；done 笔记不出现；子目录任务出现；来源提示的 tooltip = 配置的 `vaultRoot` | PASS |
| 卡片：标题、状态（`待办` open / `进行中` doing）、计划完成（`2027-01-05` / `未设定`）、关联对象（wikilink 别名 `示例项目卡` / `未关联`）、「下一步」纯文本 | PASS |
| 修改夹具笔记后点「刷新」：页面读到新文本（每次读盘，无缓存） | PASS |
| API：两次请求均为 `GET` → `200`、`ok:true`、`tasks:5`、`Cache-Control: private, no-store` | PASS |

其他观察：

- `console` 的 warning/error：**0**；`pageerror`：**0**；`requestfailed`：**0**。
- 截图：`docs/screenshot.png`（1440×900，zh-CN light，合成夹具数据，仅用于 README 预览）。

## 6. 未覆盖 / 已知边界

- 「未配置 vaultRoot」的完整 UI 路径只在 L1（route + 客户端 `describeError` 文本键存在）验证，没有单独再跑一遍无配置的浏览器会话。
- 未在 macOS / Linux 上实跑；CI 仅在 Ubuntu Node 22/24 跑纯单元测试（不依赖本机 DSH / Obsidian）。
- 不验证用户 Obsidian 库本身的修改：插件只读，状态变更仍由 Obsidian 负责。
- npm 发布坐标以发布后的 registry 回读为准（见下节）。

## 7. 发布记录（2026-12-30）

| 项 | 值 |
|---|---|
| npm 包 | `dsh-obsidian-todos@0.1.0` |
| npm 地址 | <https://www.npmjs.com/package/dsh-obsidian-todos> |
| 上线时间 | `2026-12-30T01:12:07.014Z`（publish 返回后约 75 秒 staged → latest） |
| `dist.shasum` | `fc6999dfc593a82d3f9c1729f79f6cad0594dc35` |
| `dist.integrity` | `sha512-AchTd+yt8O0d4kTX7fLHI4azBqcdacgFdIZ3lmr1beQ9cD70FdEO6heTxien8MNf7FCrtlDDtgNCfBBIqL+QsA==` |
| 回读校验 | `verify_npm_artifact.py`：下载产物 sha1 == `dist.shasum`、sha512 通过、本地 tgz 与 registry **逐字节一致**、逐文件 **一致 12 / 不同 0 / 仅包内 0** |
| GitHub 仓库 | <https://github.com/439436269-ctrl/dsh-obsidian-todos>（public，topics 含 `dsh-plugin`） |
| main commit | `a3d604cab987a3335744f067b4653ef3ba638cd7` |
| tag | `v0.1.0` |
| CI（tag 提交 `a3d604c`） | run `52649679033`：`test (22)` 与 `test (24)` 均 **success** |
| CI（测试修复 `8de9733`） | run `52652983226`：`test (22)` 与 `test (24)` 均 **success**。此前 `21e7053` 暴露一条毫秒级 `readAt` 不等断言在快 runner 上 flaky，已改为单调不减断言（内容变化仍是重读证据），运行时包未变 |
| CI（文档提交 `3661fc1`） | run `52654393022`：`test (22)` 与 `test (24)` 均 **success**。之后仅 VERIFY 措辞的文档提交同样为纯文档变更 |
| 自有索引 | `439436269-ctrl/dsh-plugins-index` commit `0b6c6bf0d5e9dab80894016b2b0a0543cacf69c9`：`packages.txt` + `meta/plugins.json` + `icons/dsh-obsidian-todos.svg` + `index.json`；本地 `npm run build` / `--validate-only` 通过；Actions run `52652601405` **success**、Pages 已部署；线上 <https://439436269-ctrl.github.io/dsh-plugins-index/index.json> 的 `plugins` 含该包（version=0.1.0，engines.dsh=`^0.4.0-rc.1`，27 个插件） |

发布使用 `vfvrpq` 的 granular token（`package:write`、`bypass_2fa=true`），只写入独立临时 npmrc，发布后立即删除；未写入仓库或全局 npmrc。

## 8. 本机 desktop profile 切换与社区市场投稿（2026-12-30 后续）

### 本机安装源切换：本地副本 → npm 包

- `dsh plugin --profile desktop remove @dsh-local/view-…`：exit 0；`dsh plugin --profile desktop add dsh-obsidian-todos@0.1.0`：exit 0。profile 的 `dependencies` 与 `dsh.profile.bundles` 已换成 `dsh-obsidian-todos`；`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 记录了 `dsh-obsidian-todos@0.1.0`（显式版本安装）。
- profile 层 `cordis.patch.yml` 新增 `- id: dsh-obsidian-todos` 并在 `config.vaultRoot` 指向本机 Obsidian 库（本机路径只存在 profile 配置里，不进仓库/包）。
- 用 desktop profile 的副本 + junction `node_modules` 跑 `--dump-config`（exit 0）：合成树中恰好一条 `id: dsh-obsidian-todos`，`config.vaultRoot` 为配置的路径；临时副本已删除。
- DSH 于 2026-12-30 13:14（Asia/Shanghai）重启后：侧栏只有**一个**「Obsidian 待办」入口（旧 `@dsh-local` 已不在依赖/bundles）；只读打开该页显示「只读」、「4 项活跃任务」与四象限（当时本机库的实时数据：重要·紧急 1、重要·不紧急 3）。即 npm 版客户端与 `vaultRoot` 配置在 desktop profile 真机生效。无认证的 `GET /api/dsh-obsidian-todos` 返回 401（路由已挂载在认证围栏之后）。
- 回滚备份：`profiles/desktop/.upgrade-backup-20261230-122124/`（package.json / pnpm-lock.yaml / cordis.patch.yml / pnpm-workspace.yaml）；原 `created-plugins/` 本地副本保留，只是不再被 profile 引用。

### 社区市场（awesome-dsh-plugin）

- 投稿 PR：[awesome-dsh-plugin#28173](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/28173)（fork 分支 `439436269-ctrl:add-dsh-obsidian-todos`，文件 commit `e22730c8b19038f1c261de1d88348ccab166db93`，`data/plugins/439436269-ctrl__dsh-obsidian-todos.yml`，+6 / -0，`category: ui`）。
- `check`：**success**（run `52684593313`）。
- `Submission gate`：**failure**，唯一原因是仓库年龄（提交时约 0.2 天，门槛 1 天）；原文说明「nothing to do: this check re-runs by itself and should clear in about 20h」，预计 2026-12-31 上午（Asia/Shanghai）前后自动转绿，无需重提/推空提交。最终合并由维护者评审决定。
