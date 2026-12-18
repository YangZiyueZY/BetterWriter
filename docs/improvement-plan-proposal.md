# BetterWriter 改进计划（提案，待确认）

> 状态：扫描已完成，**尚未修改任何业务源码**。本文件供确认，同意后按阶段实施。
> 扫描日期：2026-12-17；基线提交：`336b7a7`。

## 1. 扫描范围与基线

- 分工：前端（`src/`）、后端（`server/`）、架构/部署/Cloudflare Workers 适配、UI 重设计、构建与测试基线，五路并行。
- 源码与配置全程只读；`git status` 干净。仅产生构建/依赖产物：`node_modules/`（不完整）、`server/node_modules/`、`server/dist/`。
- 已实测：`server npm ci` 成功（约 30 分钟，受当前挂载盘 I/O 慢影响）；server `tsc` 构建通过；server 测试 5/6 通过（nameUniqueness、adminSecurity、loginBan、deviceAuth、deviceConcurrency）。
- 已复现失败：`server/src/tests/security.ts` 未初始化测试数据库，`mirrorUpsert` 查询 `files` 表报 `SQLITE_ERROR: no such table: files`，单次等待约 20 秒，导致 server `npm test` 第一步超时失败。
- 未完成基线：根目录 `npm ci` 在挂载盘 38 分钟未完成（已终止），根 `lint` / `build` / `vitest` 未验证；需在本地盘或 CI 重跑。

## 2. 关键发现（按优先级）

### P0 — 立即止血

| 问题 | 证据 | 影响 |
|---|---|---|
| Mermaid `securityLevel: 'loose'` + `dangerouslySetInnerHTML` 可注入 `javascript:` 链接/点击回调 | `src/components/Mermaid.tsx:61-66,113` | 配合 localStorage 中的 JWT 可导致账号接管 |
| 管理员按用户名 `=== 'admin'` 判定；开放注册且不封禁保留名 | `server/src/middleware/requireAdmin.ts:4`、`server/src/routes/auth.ts:50-66`、`server/src/index.ts:127` | 设置自定义 `ADMIN_USERNAME` 后注册 `admin` 可提权 |
| 退出登录只清 `user/token`，保留 `items/settings`；新账号服务端为空时会把上一账号文件逐个上传并合并旧 S3/WebDAV 配置 | `src/store/useStore.ts:449-465,135-145` | 跨账号文件与存储密钥泄漏 |
| 文件 upsert 以全局 `id` 为主键，只按 `{id,userId}` 查过再 `upsert`；他人同 id 可被覆盖并改写归属 | `server/src/routes/files.ts:63-118`、`server/src/models/File.ts:17-20` | 越权覆盖（需 id 泄露/碰撞） |
| 父子文件夹可成环，同步/遍历无 visited 集合 | `server/src/routes/files.ts:53-54,123-149`、`server/src/routes/storage.ts:172-196` | 单请求死循环，进程级 DoS |
| `VITE_API_BASE_URL` 运算符优先级错误，配置后恒返回 `/api`；生产默认硬编码 `http://host:3001/api` | `src/services/api.ts:6-7` | 直接阻断前后端分离/HTTPS/Workers 部署 |

### P1 — 数据可靠性与安全

- 自动保存/同步多处覆盖与静默失败：`syncFile` 用回显覆盖请求期间的新输入、409/网络错误被吞、切换文件不 flush、工具栏插入/撤销不触发保存、轮询在途响应覆盖输入、短暂网络失败卸载编辑器、刷新后不拉文件列表、404 自动复活已删文件。证据集中在 `src/store/useStore.ts:151-233,281-287`、`src/components/Editor.tsx:68-79,151-183,239-256`、`src/services/api.ts:40-68`。
- 禁用用户旧 token 仍可用最长 7 天：`server/src/middleware/authenticateToken.ts:32-54` 不检查 `user.status`。
- 删除用户事务内先删 `StorageConfig`，随后清云端时查不到配置直接返回，远端数据不删除；本地 mirror 目录也不清理：`server/src/routes/admin.ts:157-183`。
- 初始管理员密码明文写入日志与 stdout（`server/src/index.ts:143-144`，`logger` 落盘）；`.admin-credentials` 默认 0644。
- 登录封禁可被自己的成功登录清零：`server/src/routes/auth.ts:208` 清理整个 IP 计数；`change-password` 无认证、无封禁、禁用用户也可调用。
- 上传允许 SVG 且 `/uploads` 同源无鉴权公开托管，可形成存储型 XSS 窃取 localStorage token：`server/src/routes/upload.ts:34-43`、`server/src/index.ts:93`。
- SSRF 防护可被 IPv4-mapped IPv6/DNS 重绑定绕过，且 IPv6 字面量被误拒：`server/src/lib/ssrf.ts:20-49`。
- 删除/移动文件夹不级联子文件，DB、mirror、云端不一致：`server/src/routes/files.ts:150-184`。
- 云同步调度器每 20 秒对每个云存储用户全量重传并做全量 List，无单飞锁：`server/src/services/cloudSyncScheduler.ts:9-21`、`server/src/services/cloudReconciler.ts:53-132`。
- 单文件同步绕过队列、`.then(cloudSync).catch(忽略)`，失败即跳过云端同步且无重试：`server/src/routes/files.ts:119-160`。
- 性能：每次按键持久化全量 `items` 到 localStorage、全量 store 订阅、整篇 Markdown 重解析（`src/store/useStore.ts:281-287,467-494`、`src/components/MarkdownPreview.tsx`）；生产构建依赖 Vite 8 beta 且与 plugin-react/vitest 版本范围冲突；`package.json` 无 `engines`，文档写 Node 18+ 但实际需要 20.19+/22.12+。

### P2/P3 — 工程与体验

- 幽灵/未声明依赖：server 导入 `uuid` 未声明；前端导入 `hast-util-*`/`unist-util-visit-parents` 未声明；前端残留未使用且用固定弱密钥解密的 S3/WebDAV 适配器与相关大依赖。
- 动态监听/遍历/全量读日志/`ps` 子进程指标等实现开销大，且与 Workers 不兼容。
- 文档与脚本漂移：Node 版本、Vite 版本、Mobile 能力、日志路径、两个相互矛盾的部署方案、失效的 `file:///e:/...` 文档链接。
- `run.sh`：systemd `ReadWritePaths=server` 但数据库/镜像在项目根导致只读；非 root `start` 写 `/var/run` 失败并留下孤儿进程。

## 3. 分阶段改进路线

估算单位：人日（1 名熟悉代码的开发者 × 1 天）。

### Phase 0 — 立即止血（P0，2–4 人日）

1. Mermaid 改 `securityLevel: 'strict'`，并对 SVG 做白名单净化；限制上传 SVG，上传文件加 `nosniff` + 独立域名/下载处置。
2. 管理员角色化：`users.role` 列 + 迁移 + `requireAdmin` 查角色；注册拒绝保留名；禁用用户时 bump `tokenVersion` 并撤销设备；认证中间件校验 `user.status`。
3. 登出彻底清理按用户维度的状态（`items`/`activeFileId`/存储密钥），登录切换用户时按 owner 隔离；`fetchFiles` 不再隐式上传本地数据。
4. 文件写入校验 id 归属（他人 id 返回 403/409）；`parentId` 校验归属/类型/自引用/成环；所有树遍历加 visited + 上限。
5. 修复 `API_URL` 表达式与生产默认等价逻辑；补单测。

**退出标准**：上述 P0 均有回归测试/复现脚本；不再存在已知提权、跨账号泄漏、存储型 XSS 与成环 DoS。

### Phase 1 — 数据可靠性与安全加固（P1，6–10 人日）

1. 重做保存/同步状态机：服务端签发版本（不使用客户端时间戳作为冲突基线）；响应只在本地内容未变时合并；切换文件/失焦/卸载 flush；自动保存失败可见、可重试；409 走冲突解决而非静默覆盖；404 明确“服务端已删除”。
2. 统一变更管线（输入、工具栏、撤销重做、上传占位符），去掉全量 store 订阅与每键全量 localStorage 写入，预览延迟/缓存渲染。
3. 删除/移动文件夹子树事务化；同步全部走持久 outbox/队列（按用户串行、幂等、退避）；调度器增量 + 单飞；修复目录/云端残留。
4. 清理管理员删除用户链路（先取配置再清云端、清 mirror/关联表、清云端 Cookie/头像），取消管理员密码日志输出，统一数据路径到可配 `DATA_DIR`。
5. 修登录封禁（按 `(IP, 用户名)` 计数、成功登录只清对应项、持久化）、改密接口认证、上传配额与类型/魔数校验、SSRF 修复、zod/schema 输入校验、全局 JSON 错误处理、SQLite WAL/`busy_timeout`/外键/迁移事务、索引与唯一约束。
6. 修 `security.ts` 测试初始化并补 P0/P1 回归测试（supertest + 临时 DB）。

**退出标准**：已复现的丢数据/跨账号/越权场景全部有测试覆盖；保存失败可见；同步错误可观测；server 测试全绿。

### Phase 2 — 前后端分离与工程基线（4–8 人日）

1. API 基址默认同源 `/api`，仅显式 `VITE_API_BASE_URL` 跨源；`/api/uploads` 或绝对 URL；CORS/CSP 按部署显式配置并在生产启动自检；开发代理目标可由环境变量配置。
2. 升级/锁定稳定工具链：Vite 7 稳定版 + 兼容的 plugin-react/vitest，或用 Vite 8 正式版并同步升级；补 `engines`、`.nvmrc`；清理幽灵/死依赖；删除未使用的前端 S3/WebDAV 适配器与对应依赖。
3. 加 CI：`npm ci`（根与 server）→ lint → typecheck → build → test → server test；部署脚本改 `npm ci` 并校验 Node 版本；修 `run.sh` 的 systemd 可写目录/PID 路径。
4. 补集成测试与 E2E：supertest 路由/权限/冲突/删除清理；Vitest store/Editor 假定时器测试；Playwright 覆盖“输入→切换文件→回查服务端”“双端并发冲突”。
5. 同步修正 README/docs 与实现不一致处。

**退出标准**：同源反代与跨源两种部署拓扑均验证可用；CI 全绿；干净环境可复现安装/构建/测试。

### Phase 3 — UI 重设计「纸墨 / Paper & Ink」（17–25 人日）

方向与拆分见第 4 节。建议先出 2–3 张高保真方向稿（登录/编辑器/设置）确认后再大规模改组件。

### Phase 4 — Cloudflare Workers 迁移（10–20 人日 + 数据迁移）

前置：Phase 0–2 完成（尤其去进程态认证、存储/http 抽象、工具链与 CI）。

- 目标架构：Workers Static Assets/Pages 托管前端 → Worker（Hono）承接 `/api/*` → D1（SQLite 元数据）+ R2（正文/图片/头像）+ Queues（同步任务）+ Cron Triggers（对账）+ Durable Objects（按用户串行/限流/封禁）。
- 先抽接口：`FileRepository` / `ObjectStorage` / `JobQueue` / `RateLimitStore`，Node 实现保持不变并跑同一契约测试；再写 Workers 实现。
- 必改：去掉 `SERVER_SESSION_ID` 进程随机值；`sqlite3`/Sequelize → D1 + Drizzle/Kysely；multer/本地 fs/静态 `/uploads` → R2 + 预签名；chokidar/本地 mirror、`setInterval`、`geoip-lite`、`/proc`/`ps` 指标、文件日志 → R2 事件/Queues/Cron/`request.cf`/Workers Logs/Analytics；`scryptSync` 等 Node crypto → WebCrypto。
- 数据迁移：SQLite dump → D1；`server/uploads` → R2；双跑/影子验证后切流；保留回滚与 self-host 说明。
- 能力取舍：本地 mirror 与“主机监控”类面板在 Workers 不存在，需下线或改为独立自托管能力；README 需明确。

**退出标准**：Workers 预发环境接口契约测试全绿；D1/R2 数据校验一致；同源 Cookie 会话可用；切换与回滚演练通过。

## 4. UI 重设计方向

结论：当前“丑”的主因不是配色，而是**没有设计令牌与基础组件层**（`tailwind.config.js` 的 `theme.extend` 为空、约 1,887 处硬编码 slate/blue class、49 处 `backdrop-blur`、8 套手写弹窗、多个不存在的工具类），叠加护眼主题只影响背景/弹窗，编辑器/预览/Mermaid/代码块不跟随。

| 方向 | 定位 | 配色/字体 | 布局 | 风险 |
|---|---|---|---|---|
| **A 纸墨 / Paper & Ink（推荐）** | 暖纸、墨字、单一强调色，安静的书桌型写作台 | 浅：暖纸底 `#FAF8F3` + 墨 `#1C1B19` + 朱砂 `#B4432F`；深：`#171614` 底 + 暖白字；UI 无衬线 + 正文宋体/黑体可选 + 等宽代码 | 240px 文件树｜正文列（约 36–40 汉字/行）｜预览；56px 顶栏；专注模式；8px 网格、发丝线、少阴影 | 易寡淡；需自动校验 8 套纸色对比度；中文字体需系统优先/子集化 |
| B 现代编辑室 | 干净、高效的现代工具感（偏 Linear/Vercel） | 近白 + 墨黑 + 钴蓝强调；全无衬线；字号阶梯 | 窄图标轨 + 文件树 + 编辑/预览切换；`⌘K` 命令面板 | 容易撞脸通用开发者工具，写作温度不足 |
| C 静室 / Night Desk | 暗色优先的专注写作台 | 深石墨 + 暖琥珀；宋体正文 | 默认单栏专注，文件树收进抽屉 | 推翻现有浅色+护眠色用户预期，改造成本最高 |

推荐 **A 纸墨**：最贴合写作内容；把现有 7 种护眼色升级为完整“纸张主题”令牌（底色、表面、墨色、分隔线、强调色一起换），自然继承旧用户习惯；“大气”靠字号阶梯、留白与排版纪律实现。

技术路线：保留 React 19 + Tailwind 3.4 + zustand + lucide-react（不迁 Tailwind 4）；引入 Radix 无样式原语（Dialog/AlertDialog/Tooltip/Tabs/Switch/Select/DropdownMenu）并自建 `src/components/ui`；令牌以 CSS 变量为唯一来源再映射到 Tailwind；`framer-motion` 仅用于弹窗/Toast 并接入 `MotionConfig reducedMotion="user"`；首屏内联主题脚本防闪白；旧 `settings` 用 persist `migrate` 自动迁移。

实施顺序：P0 令牌与主题架构 → P1 基础组件层 → P2 主题设置 → P3 主界面（登录/文件树/编辑器/预览）→ P4 弹窗与表单统一 → P5 设置/管理/设备/开发者页 → P6 移动端与响应式 → P7 对比度/键盘/视觉验收。

验收要点：业务组件零硬编码色板；8 种纸色 × 正文对比度 ≥ 4.5:1；无死类；Dialog 有焦点陷阱/ESC/ARIA；文件树键盘可操作；手机默认单栏；360/768/1280/1440 无横向滚动；`prefers-reduced-motion` 生效；旧设置迁移与现有测试通过。

## 5. 技术栈优化建议（汇总）

- 前端保留：React 19、TypeScript、Vite（改稳定版）、Tailwind 3.4、zustand、lucide-react、clsx/tailwind-merge。
- 前端新增：Radix 原语、可选 CVA；`zod` 做接口/表单校验；数据层按需 TanStack Query 或自建请求层；可选 React Router；测试补 Vitest + Testing Library + MSW + Playwright。
- 编辑器内核：先修受控 textarea + 同步状态机；长文性能成为瓶颈后再评估 CodeMirror 6（本轮不默认引入，避免与 UI 重构叠加风险）。
- 后端保留 Express（自托管）；抽 `createApp()`、controller/service/repository 分层、zod 输入校验、统一错误中间件；RBAC 角色、短期令牌/HttpOnly Cookie、持久化限流与封禁、事务化迁移、WAL/外键/索引、outbox 队列、结构化日志。
- Workers 阶段再换 Hono、D1、R2、Queues/Cron/DO；不要为了 Workers 同时重构全部业务，先抽接口。
- 不建议：迁 Tailwind 4、引入 AntD/MUI 等重 UI 库、引入新的状态库、同时上多种数据请求库；先把安全/数据正确性修好。

## 6. 需要你确认的事项

1. 是否同意以上路线与优先级（建议：Phase 0 → Phase 1 + Phase 2 → Phase 3 UI → Phase 4 Workers；UI 方向稿可在 Phase 0 后并行）。
2. UI 方向是否选 **A 纸墨 / Paper & Ink**；是否保留现有 7 种护眼色（升级为纸张主题）与自定义背景图能力。
3. 是否要求旧数据/旧账号/旧设置**无损迁移**（默认是）；可否接受新版本首次登录后重新登录（若改 Cookie 会话）。
4. 部署目标：是否先做“前端静态 + API 同源/跨源”分离并保留 Node 自托管，然后再迁 Workers；Worker 上本地 mirror、主机监控类功能是否可下线。
5. 执行方式：同意后是否按 Phase 0 先行启动（含 2–3 张 UI 高保真方向稿），Phase 0 完成后再确认是否继续 Phase 1/3 全面改造。

---

*本计划由 5 个子智能体并行扫描汇总；详细证据与逐条清单见各自报告。*
