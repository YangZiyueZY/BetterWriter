# BetterWriter 实施进度

> 更新时间：2026-12-17（Phase 0–3 完成；剩余 Phase 4 Cloudflare Workers 迁移）
> 基准计划：[improvement-plan-proposal.md](./improvement-plan-proposal.md)；UI 规范：[design/ui-design-spec.md](./design/ui-design-spec.md)

## 已完成

### Phase 0 — 立即止血（已验收）
- Mermaid `securityLevel: 'strict'`；前端管理入口按 `user.role`。
- 后端 RBAC：`users.role` + 迁移 009、保留名注册、登录/profile 返回 role、`requireAdmin` 查角色；禁用账号 403 `ACCOUNT_DISABLED` 并撤销设备/递增 tokenVersion；mobileKey 禁用检查。
- 文件安全：跨用户同 id 409 `FILE_ID_CONFLICT`；parentId 归属/类型/成环校验；遍历 visited + 深度上限；`File.update` 0 行返回 404。
- 账号隔离：logout/换账号清空 items 与存储密钥；persist v4 `ownerId` 与旧版保守迁移；fetchFiles 以服务端为准且不隐式上传；API 基址默认同源 `/api`、显式 `VITE_API_BASE_URL` 生效；403 禁用清理会话。

### Phase 1 — 数据可靠性与安全加固（已验收）
- 前端保存/同步：按文件串行队列 + 快照合并；409 不覆盖本地且明确提示；失败可见/重试；切换/unmount/blur flush；工具栏/撤销重做/上传占位符统一变更管线；轮询快照比较 + AbortSignal；404 不复活；乐观更新回滚；本地遍历 visited。
- 未同步保护：persist v5 `dirtyFileIds`/`tombstoneIds`；fetchFiles 保留 dirty 内容并合并元数据；删除与保存在同一队列（墓碑防复活）。
- 后端安全：删除用户先快照 StorageConfig 再事务删关联表/用户、事务后清云端/mirror/uploads；初始管理员密码不再入日志且凭据 0600、日志脱敏；登录封禁按 (IP,用户名)、成功只清对应项；改密鉴权+封禁+≥8 位；上传禁 SVG + 魔数校验 + 安全响应头 + 异步读取；SSRF 修复（IPv6 映射/保留段、安全 lookup/Agent、WebDAV 逐跳校验）；路由级 body limit、全局 JSON/Multer 错误处理、/api/user 限流。
- 后端同步：文件夹删除级联、移动/重命名旧路径清理、命名规范化碰撞处理；队列按用户串行、mirror/cloud 独立失败、持久 outbox（DATA_DIR/sync-outbox.json）与失败回补；reconcile 单飞增量、调度器单飞降频、失败不推进 lastReconciledAt；DATA_DIR/MIRROR_BASE_DIR/日志目录可配。

### Phase 2 — 前后端分离与工程基线（已验收）
- 工具链：Vite 7.3.8 稳定版（移除 beta overrides）、radix 9 包 + CVA 预装、清理根未使用依赖与前端死代码、server lock 同步、engines `^20.19.0 || >=22.12.0`、`.nvmrc`=22、`typecheck` 脚本。
- Lint/CI：`npm run lint` exit 0（0 errors / 592 warnings）；eslint 拆分前后端配置；CI 覆盖根 lint/typecheck/build/test 与 server build/test；server test 改为编译后运行。
- 部署解耦：`/api/uploads` 规范路径 + `/uploads` 兼容、`PUBLIC_BASE_URL` 绝对 URL、头像路径规范化、CORS/CSP 显式配置、vite dev/preview 代理可配、run.sh PID/可写 DATA_DIR/systemd 修正、deploy 脚本 npm ci/Node 校验/防火墙 private、README/.env.example/docs/deployment.md 更新。
- 测试：新增 p2Security（SSRF IPv6/WebDAV 重定向真实阻断、上传/CORS/CSP/头像）、p2Sync（outbox 持久化/重启回补、重试/死信、reconcile 增量单飞）；server 11 套测试全通过；根测试 20 文件 / 182 项通过。

### Phase 3 — UI 重设计「纸墨 / Paper & Ink」（已验收）
- 方向稿：docs/design/paper-ink-mockups.html、ui-design-spec.md、check-contrast.mjs（8 套纸张 192 项对比度全 PASS）。
- 令牌与主题：src/styles/tokens.css 8 套纸张主题；Tailwind 语义映射；ThemeProvider/useTheme；index.html 首屏脚本防闪白；settings persist v6 迁移与旧护眼色映射；p3Theme 22 项测试通过。
- 基础组件：src/components/ui 22+ 组件（Button/IconButton/Input/Textarea/Field/SegmentedControl/Switch/Checkbox/Select/Dialog/ConfirmDialog/Tooltip/Tabs/DropdownMenu/Toast/Banner/Badge/Skeleton/EmptyState/Spinner/Kbd/ScrollArea），uiPrimitives 36 项测试通过。
- 主界面：登录页（两栏纸墨）、侧栏文件树（role=tree、键盘、…菜单、移动端关闭）、编辑器（56px 顶栏、保存四态、视图 SegmentedControl、专注模式、660px 正文列 font-body、移动端单栏）、预览（同纸面/标题阶梯/令牌）、CodeBlock/Mermaid/KaTeX/Graphviz 跟随主题；保留 Phase 1 逻辑。
- 设置与弹窗：SettingsModal 左导航 + 外观分区（模式/8 纸张色卡/字体/字号/列宽/背景图/减少动效），保留存储/账户/安全/管理/开发者；ConfirmModal/InputModal/FileCreationModal/MoveModal 统一 Dialog/Field/Input；PasswordInput/Tooltip 兼容包装；焦点归还/ARIA/ESC/IME。
- 管理后台：AdminUsersTab（表格/移动卡片/角色徽标/分页/批量/受保护 admin UX/重置密码三步 Dialog）、DeviceManagementPanel（筛选/提醒/卡片/密码确认/撤销）、DeveloperModeTab（指标/日志/导出/可见性轮询）；新增 3 测试文件 23 项。
- 最终验证：`npm run lint` exit 0（0 errors / 592 warnings）；`tsc -b --pretty false` exit 0；全量 vitest **20 文件 / 182 项全部通过**；`npm run build`（vite 7.3.8）成功；`cd server && npm test` 全 11 套通过；`node docs/design/check-contrast.mjs` 192 项通过。

## 已知限制 / 后续
- 409 冲突仅提示并可重试，无冲突合并/覆盖选择 UI；离线队列未实现；dirty 仅覆盖内容变更；删除失败重试仅在下一次 fetchFiles/再次操作。
- 部分后端新安全行为依赖测试 stub（真实 S3/WebDAV 集成未跑）；管理员禁用保护仍仅前端 UX（服务端 bulk-status 未拒绝 admin）。
- lint 仍有 592 warnings（历史 no-explicit-any/unused 等），未清本体。
- PowerShell 部署脚本仅静态审查；Playwright E2E 尚未加入。
- 剩余阶段：**Phase 4 Cloudflare Workers 迁移**（p4-arch 抽象层 → p4-worker Hono/D1/R2/Queues/Cron/DO → p4-migrate 数据迁移双跑 → p4-verify）。

### 补充修复 — Markdown 语法扩展与图表可读性（2026-12-18）

- Markdown 渲染：新增 rehype-raw + rehype-sanitize 安全渲染原始 HTML（details/summary/kbd/abbr/sub/sup/u/del/ins/small/figure 等），frontmatter 元数据卡片，GitHub Alerts / Obsidian callout，Docusaurus/VuePress ::: 容器与 MkDocs !!!/??? 容器，\(...\)/\[...\]/equation/label/eqref 数学分隔符，KaTeX mhchem \ce 化学式，上标/下标，emoji shortcode，代码块 info（{python}、行号、title），TOC/abbr/定义列表/标题锚点与属性清理。PlantUML/D2/Wavedrom/Vega-Lite/ECharts/Nomnoml/MDX 无渲染器时保持代码块展示。
- 图表可读性：Mermaid SVG 按自身 viewBox 自然尺寸渲染（不再被 380px 分屏预览等比缩小），字号 16px，外层可横向滚动；Graphviz 不再缩小并支持横向滚动；Markdown 全量测试 fixture（1605 行用户测试文档）回归通过。
- 图标顺带放大：IconButton xs/md/lg = 28/36/44px，工具栏按钮 36px + 20px 图标，文件树/顶栏/菜单/复选框等图标统一放大。
- 验证：`npm run lint` 0 errors；`tsc -b` 通过；markdownSyntax 16/16（含 fixture）、markdownPreview 9/9、mermaidErrorHandling 2/2、p0MermaidStrict 1/1、p1Editor 14/14、p1StoreSync 29/29 等通过；`npm run build` 成功；已重启 3001 预览服务。

### 追加修复 — Mermaid 新图表兼容（2026-12-18 深夜）
- 升级 `mermaid` 11.12.2 → 11.17.2：quadrantChart、architecture-beta、venn-beta、ishikawa-beta、treeView-beta、swimlane-beta、wardley-beta 等新图表可用；安装并注册 `@mermaid-js/mermaid-zenuml`（ZenUML）；在 Vite 中拆出独立 `zenuml` 懒加载 chunk。
- 新增 `src/lib/mermaidNormalize.ts`：kanban Markdown 任务列表 `[ ]/[x]/[!]` 转为 `id[label]`；sankey 丢弃非 CSV 行；eventmodeling-beta 关键字与非标准 tf/ev 写法归一化；解析失败时把非 ASCII 标签替换为 ASCII token，渲染后在 SVG 中还原（解决 sankey/radar/requirement/wardley 等 Mermaid 词法器不接受中文的问题）。
- Mermaid 失败时显示具体错误并回退展示源码；Graphviz 改用 `@viz-js/viz` 的 `instance()` API，修复“m is not a function”。
- 实测：用 headless Chromium 加载 1605 行用户测试文档，32 个 Mermaid 块全部渲染为 SVG（32/32，0 个错误提示，无占位符残留），Graphviz DOT 图渲染成功；新增 mermaidNormalize 6 项测试通过，markdownPreview 9 项、mermaidErrorHandling 2 项、p0MermaidStrict 1 项、markdownSyntax 16 项通过；`npm run lint` 0 errors、`tsc -b` 通过、`npm run build` 成功。

### 布局修复 — 移动端适配 / 分屏预览 / 侧边栏折叠（2026-12-18）
- 桌面分屏：移除预览栏 `hidden xl:flex` 限制（原先小于 1280px 时预览被隐藏）；768px 以上分屏左右各占 `flex-1`，桌面所有宽度都能看到右侧预览。
- 侧边栏折叠：`App` 初始化按视口决定侧边栏开关（桌面默认展开、移动端默认关闭）；移除 `md:translate-x-0` 强制显示与编辑器开关的 `md:hidden`；`Sidebar` 关闭时直接卸载；专注模式退出后恢复进入前的侧边栏状态。
- 移动端性能/适配：编辑器 `isMobile`/`viewMode` 首次渲染即按 `matchMedia` 初始化（移动端不再先挂载一次分屏预览）；预览内容使用 `useDeferredValue`；Mermaid/Graphviz 使用 IntersectionObserver 进入视口附近再渲染（减少长文档移动端 CPU/内存）；根容器改用 `100dvh` 回退 `100vh`，避免移动浏览器工具栏遮挡。
- 测试：p1Editor 16 项、p3MainUi 9 项、mermaidNormalize 6 项通过（含新增“桌面分屏预览可见”“侧边栏开关可见可点击”“侧边栏关闭卸载”回归）；`tsc -b`、`npm run lint` 0 errors 通过，构建通过。

### 弹窗动画修复（2026-12-18）
- 现象：桌面/移动端打开设置等弹窗时从右下角出现、卡一下再跳到屏幕中心。
- 根因：Radix Dialog 用 Tailwind `-translate-x-1/2 -translate-y-1/2`（CSS `transform`）居中，而 `bw-ui-pop-in/out` 关键帧也写 `transform: translateY(4px)`，动画期间覆盖了居中 transform，导致弹窗先出现在中心偏右下，动画结束后 transform 还原才跳回中心。
- 修复：`bw-ui-pop-in/out` 改用独立 `translate` 属性（`translate: 0 4px → 0 0`），不再覆盖 `transform` 居中；同一动画也用于菜单/Toast，一并修复。新增 `uiAnimation` 回归测试，构建产物 CSS 已确认 `@keyframes bw-ui-pop-in{...translate:0 4px...}`。
- 验证：uiPrimitives 36 + p3Modals 8 + uiAnimation 1 共 45 项通过；`tsc -b`、`npm run lint` 0 errors、`npm run build` 成功；3001 服务已提供新构建资产。

### 动效体系 — 过渡/切换/加载动画与可打断（2026-12-18）
- 动效令牌升级：`--dur-fast/base/slow` = 140/220/320ms，新增 `--ease-out`、`--ease-in`、`--ease-spring`；Tailwind 新增 `ease-paper-out`。
- 模态/菜单/Toast：从关键帧改为 CSS transition + `@starting-style`（可用时）与独立 translate 属性，Radix 关闭用无视觉 `bw-ui-dismiss` 动画等待 Presence 卸载；中途反向会从当前值平滑衔接；弹窗居中 `transform` 不再被覆盖（并移除导致 16px 偏移的 scale 叠加）。Toast 退场定时器可被同 id 新 Toast 打断。
- 侧边栏：新增 `usePresence` 延迟卸载；桌面宽度 240↔0、移动端 translate + 遮罩 opacity 均用可打断 transition；快速开合会取消旧定时器并从当前宽度/透明度反向过渡；聚焦模式也走折叠动画。
- 切换与页面：Editor 分栏/预览面板与文件内容切换加入 `bw-ui-panel-in`（translate+opacity）；Tabs 面板切换同理；App 入口 `bw-page-in`；主题切换时临时开启全局颜色 transition（`bw-theme-transition`，360ms 可打断）。
- 加载动画：GlobalLoadingOverlay 使用 usePresence 平滑淡入/淡出与卡片位移；loading bar 改用独立 translate + cubic-bezier；Skeleton shimmer 保留；Spinner 保留 `animate-spin`。
- 交互反馈：Button/IconButton/SegmentedControl 增加按压 `active:scale` 与颜色/阴影/transform transition；Input/Select 边框与焦点环平滑过渡；所有动画遵循 `prefers-reduced-motion` 与设置中的减少动效。
- 验证：uiAnimation 3 + uiPrimitives 36 + p3Modals 8 + p1Editor 16 + p3MainUi 9 + p3Theme 22 共 94 项测试通过；`tsc -b`、`npm run lint` 0 errors、`npm run build` 成功。Chromium 实测：设置弹窗打开 50ms/450ms 中心 X 恒为 720（不再 16px 跳变）、关闭后卸载；侧边栏宽度/透明度 transition 运行（Web Animations API 检出 running），快速反向不残留。

### 动效性能修复（2026-12-18 回访）
- 现象：加入动效后整体变卡，长文档下尤其明显。
- 原因：主题切换对 `html *` 全量节点设置了含 `box-shadow` 的 `!important` transition；编辑器/文件/整页大范围 opacity/translate 动画；侧边栏 220ms 宽度过渡期间长文档持续 reflow；Mermaid 滚动时并发渲染；`App` 与 `Sidebar` 订阅整个 store，侧边栏开关/输入会连带重渲染。
- 修复：主题过渡只作用于 `body/.app-shell/aside/main/[role=dialog]/.bw-ui-toast` 少量顶层表面；移除 Editor/文件内容/App 级大范围动画，Tabs 面板改为 140ms 仅 opacity；侧边栏过渡缩为 140ms；`App` 改用细粒度 selector + `useCallback` + `memo`，`Sidebar` 增加元数据缓存 selector（正文输入不再重渲染文件树）；Mermaid 改为串行渲染队列、`rootMargin` 200px 并跳过已取消任务。
- 验证：uiAnimation 3、uiPrimitives 36、p3Modals 8、p1Editor 16、p3MainUi 9、markdownPreview 9、mermaidErrorHandling 2、p0MermaidStrict 1 共 84 项通过；`tsc -b`、`npm run lint` 0 errors、`npm run build` 成功；Chromium 冒烟：设置弹窗居中/打开过渡正常、侧边栏开关过渡运行、快速反向不残留。

### Cloudflare Workers 部署（2026-12-19）
- 新增 `worker/index.ts`（D1 + R2 版 Worker API）、`worker/migrations/0001_init.sql`、`wrangler.toml`、`worker/scripts/hash-password.mjs` 与 `.github/workflows/deploy-worker.yml`。
- 资源：D1 `betterwriter-db`（`97ff727b-e4fa-4b3e-90a0-6e6efaa8348e`）、R2 `betterwriter-uploads`、Worker `betterwriter`（`https://betterwriter.anxueshan2022.workers.dev`）。
- 功能：静态前端 + `/api/auth`（PBKDF2 + JWT HS256）、`/api/files`（冲突检测/防环/唯一命名/级联删除）、`/api/upload` 与头像（R2 + 魔数校验）、用户设备/安全提醒、storage 本地模式、admin users/audits/metrics/logs。`ADMIN_PASSWORD` 首次登录自动创建 admin；`JWT_SECRET`/`STORAGE_SECRET`/`ADMIN_PASSWORD` 通过 `wrangler secret` 配置，不写入仓库。
- Git 自动部署：GitHub Actions `deploy-worker.yml` 在 `main` 推送时执行 `npm ci` → `npm run build` → `wrangler d1 migrations apply --remote` → `wrangler deploy`；仓库 Secrets 已配置 `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`。首次部署因 npm 10 lockfile 兼容问题失败，已用 npm 10 重新生成 `package-lock.json`；提交 `e57ba1d` 的 Deploy 与 CI 工作流均成功。
- 线上验证：健康检查、SPA 回退、admin 登录、文件创建/读取/409 冲突/删除、图片上传与 R2 读取（nosniff/Content-Type）、profile/devices/storage/admin 接口全部通过；测试文件与测试设备已清理。
- 能力边界：Workers 无本地 mirror/常驻进程，S3/WebDAV 云同步、主机监控与文件日志不可用（storage test 明确返回不支持、admin logs 空、metrics 占位）；登录失败封禁仅 isolate 内存级；Workers Builds 原生 Git 集成需 `Workers CI Write` 权限，当前 API Token 无此权限，采用 GitHub Actions 自动部署。
