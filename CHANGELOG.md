# Changelog

## 0.1.0 — 2026-12-30

首次公开发布。

- 左侧栏「Obsidian 待办」只读四象限页面（中文 / 英文，跟随宿主明暗主题）。
- 读取 `vaultRoot` 指向的 Obsidian 库内 `50-待办/待办事项/` 下的活跃任务笔记（含子目录）。
- 新增 `vaultRoot` 配置项（Config schema，默认空）；不内置任何个人库路径，未配置时由页面提示。
- 路由 `GET /api/dsh-obsidian-todos`：仅 GET / HEAD，`Cache-Control: private, no-store`，每个请求重新读盘。
- 不写回笔记、不联网、不注册助手工具、不后台轮询。
- 测试：Node 内置测试运行器，覆盖 frontmatter / 「下一步」解析、象限、路由、配置、manifest 与客户端 bundle。

仓库：<https://github.com/439436269-ctrl/dsh-obsidian-todos> · npm：<https://www.npmjs.com/package/dsh-obsidian-todos>
