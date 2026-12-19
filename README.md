# BetterWriter

BetterWriter 是一个专注于提供舒适写作体验的现代 Markdown 编辑器。它集成了护眼主题、云端同步、移动端互联以及企业级的安全防护功能，旨在为用户打造一个既美观又可靠的写作环境。

## ✨ 核心特性

*   **📝 沉浸式写作体验**：支持 Github Flavored Markdown (GFM)，配合流畅的 UI 交互与动画效果。
*   **👁️ 护眼模式**：内置多种精心调配的护眼配色主题，支持深色/浅色模式切换，减轻长时间写作的视觉疲劳。
*   **☁️ 多端数据同步**：
    *   **本地存储**：默认支持服务器本地文件存储。
    *   **云端扩展**：支持配置 **AWS S3** (及兼容协议) 和 **WebDAV** 进行数据备份与同步。
    *   **移动端互联**：通过专属 `Mobile Key` 快速连接移动端 APP，实现跨设备写作。
*   **🔒 安全可靠**：
    *   **数据加密**：敏感配置（如云存储密钥）在数据库中加密存储。
    *   **安全防护**：内置 SSRF（服务端请求伪造）防护与路径穿越拦截，保障服务器安全。
    *   **身份验证**：基于 JWT 的安全认证机制。

## 🛠️ 技术栈

### 前端 (Web)
*   **框架**: React 19, Vite 8
*   **语言**: TypeScript
*   **样式**: TailwindCSS, Framer Motion (动画)
*   **状态管理**: Zustand
*   **编辑器**: React Markdown, Remark GFM
*   **图标**: Lucide React

### 后端 (Server)
*   **运行环境**: Node.js
*   **框架**: Express
*   **数据库**: SQLite (通过 Sequelize ORM 管理)
*   **安全**: Helmet, CORS, Rate Limit, Bcrypt, JWT

## 🚀 快速开始

### ☁️ 在线部署（Cloudflare Workers）

仓库根目录提供 `wrangler.toml`、`worker/`（D1 + R2 API）与 `.github/workflows/deploy-worker.yml`，支持将前端静态资源、`/api/*` 接口与上传文件部署到同一个 Cloudflare Worker：

- 线上地址：<https://betterwriter.anxueshan2022.workers.dev>
- 首次部署、GitHub Actions 密钥与 D1/R2 初始化步骤见 [`docs/deployment.md`](docs/deployment.md) 的「Cloudflare Workers 部署」章节。
- Workers 版本保留核心写作/登录/文件/图片能力；本地 mirror、S3/WebDAV 云同步、主机监控与日志等自托管能力仍请使用 Node 后端。

### 1. 环境要求
*   Node.js `>=20.19` 或 `>=22.12`（Vite 8 要求；推荐使用 22 LTS，仓库根目录 `.nvmrc` 已固定为 `22`，可用 `nvm use` 切换）
*   npm（随 Node.js 安装；请勿混用旧版 Node 18）

### 2. 安装依赖

项目包含前端和后端两个部分，需要分别安装依赖。

```bash
# 1. 安装前端依赖（推荐 npm ci 严格按 package-lock 安装）
npm ci

# 2. 安装后端依赖
cd server
npm ci
```

### 3. 环境配置

#### 后端配置 (`server/.env`)
在 `server` 目录下复制 `.env.example` 为 `.env`，并配置必需的密钥：

```bash
cd server
cp .env.example .env
```

编辑 `server/.env` 文件：
*   `JWT_SECRET`: 用于生成用户 Token 的签名密钥（**必须修改**，请使用强随机字符串）。
*   `STORAGE_SECRET`: 用于加密存储配置的密钥（**必须修改**，且设置后不可轻易更改，否则会导致已保存的配置无法解密）。
*   `PORT`: 后端服务端口 (默认为 3001)。
*   `ALLOW_PRIVATE_STORAGE_ENDPOINTS`: 是否允许连接内网 WebDAV/S3 地址 (生产环境建议设为 `false`)。
*   `LOGIN_MAX_FAILED_ATTEMPTS`: 同一 IP 最大登录失败次数（默认 5）。
*   `LOGIN_FAIL_WINDOW_MS`: 统计窗口（毫秒，默认 10 分钟）。
*   `LOGIN_BAN_MS`: 封禁时长（毫秒，默认 15 分钟）。
*   `TRUST_PROXY`: 若部署在反向代理后，设为 `true` 以启用正确的客户端 IP 识别。
*   `MAX_ACTIVE_DEVICES_PER_ACCOUNT`: 单账号同时登录设备上限（默认 5）。
*   `NODE_ENV`: 生产环境设为 `production`，启用严格 CORS（未配置 `CORS_ORIGINS` 时拒绝跨源请求）、显式 CSP 与 HSTS。
*   `PUBLIC_BASE_URL`: 上传/头像返回给前端的公开源（如 `https://api.example.com`，只能填 `http(s)` 源，不能带路径/查询串）。留空时新上传返回同源 `/api/uploads/...`；前后端跨域分离部署时必须配置，使 Markdown 图片与头像返回后端绝对地址。
*   `CORS_ORIGINS`: 允许跨源访问 API 的前端来源，逗号分隔（如 `https://writer.example.com`）。生产环境留空会拒绝所有跨源请求；非法项（如 `*`、带路径的 URL）会被忽略并告警。
*   `DATA_DIR`: 运行数据根目录（`uploads/`、`logs/`、`sync-outbox.json`、`.admin-credentials` 等），默认 `server/`。
*   `SQLITE_STORAGE_PATH`: SQLite 数据库路径，默认仓库根目录 `database.sqlite`（兼容旧数据）。
*   `MIRROR_BASE_DIR`: 本地镜像目录，默认 `server/data/mirror`（设置了 `DATA_DIR` 时默认 `DATA_DIR/mirror`）。
*   会话策略：服务重启或密码修改会强制所有已登录设备下线；设备端会在下一次请求时自动清理本地缓存并回到登录页。
*   部署拓扑、Nginx 示例与数据目录迁移详见 `docs/deployment.md`。
*   管理员/开发者文档：`docs/admin-manual.md`、`docs/dev-guide.md`、`docs/test-report.md`
*   全局 Loading：`docs/loading-overlay.md`
*   性能优化报告：`docs/perf-optimization-report.md`
*   云同步说明：`docs/cloud-sync.md`
*   Markdown 语法：`docs/markdown-syntax.md`
*   升级指南：`docs/upgrade-guide.md`

#### 前端配置 (`.env`)
在项目根目录下复制 `.env.example` 为 `.env`：

```bash
cp .env.example .env
```

*   `VITE_API_BASE_URL`: 前端 API 基址，**默认留空 = 同源 `/api`**；仅前后端跨域部署时填写完整 URL（详见下方「API 基址与代理」）。
*   前端会通过 `/api/health` 做连通性检测；当无法连接到后端时，会自动切换到“无法连接到后端”错误页并支持重试。

#### API 基址（`VITE_API_BASE_URL`）与代理

*   **默认（推荐）留空 / 不配置**：前端使用**同源 `/api`**。
    *   开发与预览：`npm run dev`、`npm run dev:lan`、`npm run preview`、`npm run preview:lan` 均会把 `/api` 与 `/uploads` 代理到后端，目标默认为 `http://localhost:3001`，可用环境变量 `VITE_DEV_PROXY_TARGET` 覆盖（例如 `VITE_DEV_PROXY_TARGET=http://127.0.0.1:4000`）。
    *   生产：由 Nginx 等反向代理将 `/api`、`/uploads` 转发到后端，或使用“后端托管前端静态资源”方式，浏览器始终同源访问，无需 CORS。
*   **前后端跨域部署**：只在需要直连跨源后端时设置 `VITE_API_BASE_URL` 为完整 URL（含协议、主机、端口与 `/api` 前缀，例如 `https://api.example.com/api`），并同时在 `server/.env` 中配置 `CORS_ORIGINS`（加入前端来源，多个用逗号分隔，例如 `https://writer.example.com`）与 `PUBLIC_BASE_URL`（后端对外源，例如 `https://api.example.com`；否则上传图片/头像返回的相对 `/api/uploads/...` 会解析到前端域名而无法加载）。
*   **上传文件 URL**：新上传图片返回 `https://<PUBLIC_BASE_URL>/api/uploads/images/<userId>/<file>`（未配置时为同源 `/api/uploads/images/...`），头像同样处理；后端同时保留 `/uploads/...` 路由以兼容旧 Markdown 中的历史链接。

### 4. 启动开发服务器

需要同时启动前端和后端服务。建议开启两个终端窗口。

**终端 1 (后端):**
```bash
cd server
npm run dev
```
后端服务将在 `http://localhost:3001` 启动，并自动初始化 SQLite 数据库。

**终端 2 (前端):**
```bash
npm run dev
```
前端服务将在 `http://localhost:5173` 启动。

## 🌐 局域网访问（LAN）

BetterWriter 支持两种常见的局域网访问方式：

说明：移动端接口默认已停用。如需开启，请在 `server/.env` 设置 `ENABLE_MOBILE=true`。

### 方式 A（推荐）：后端托管前端静态资源（同源，无需 CORS）
这种方式最省事：构建前端 + 构建后端，并由后端对外提供 Web 与 API（默认端口 3001，已监听 `0.0.0.0`）。

1) 配置后端环境变量（必做）
- 复制 `server/.env.example` 为 `server/.env`，并设置 `JWT_SECRET`、`STORAGE_SECRET` 为强随机字符串

2) 安装依赖并启动
```bash
# 方式 A 同源部署：安装依赖并构建前后端
npm ci
cd server
npm ci
cd ..
npm run start:lan
```

3) 在同一局域网的其他设备访问
- 浏览器打开 `http://<你的电脑局域网IP>:3001/`
- API 同源：`http://<你的电脑局域网IP>:3001/api`

如果访问不到，通常是端口未放行（Windows 防火墙/安全软件）。请确保入站允许 TCP 3001。

Windows 防火墙快速放行（任选一种）：
- 图形界面：开始菜单搜索“高级安全 Windows Defender 防火墙” → 入站规则 → 新建规则 → 端口 → TCP 3001 → 允许连接 → 勾选专用网络（必要时也勾选公用）→ 完成
- 命令行（管理员 PowerShell，默认仅放行专用网络 `private`；确需公用网络再自行加 `public`）：
```bash
netsh advfirewall firewall add rule name=BetterWriter-3001 dir=in action=allow protocol=TCP localport=3001 profile=private
```

如果仍无法从其它设备访问：
- 确认其它设备与电脑在同一网段（例如同为 192.168.0.x），且路由器未开启 AP/客户端隔离
- 优先用 `http://192.168.0.18:3001/` 这类 IPv4 地址访问（以你本机实际 IP 为准）

管理员登录提示：
- 初始管理员只会在数据库里“第一次没有任何用户”时创建（基于项目根目录的 `database.sqlite`）
- 如果你删除/重置了 `database.sqlite`，请同时删除 `server/.admin-credentials`（配置了 `DATA_DIR` 时为 `$DATA_DIR/.admin-credentials`）后再启动服务，让它重新生成并写入最新账号密码

### 方式 B：开发模式（热更新），前后端分别启动
适合开发调试：前端 Vite 以 LAN 模式对外监听，后端用 dev 模式启动。

1) 后端（终端 1）
```bash
cd server
npm run dev
```

2) 前端（终端 2）
```bash
npm run dev:lan
```

3) 访问地址
- `http://<你的电脑局域网IP>:5173/`

说明：
- 方式 B 下前端默认通过 Vite 代理同源访问 `/api` 与 `/uploads`（无需 CORS）；若显式配置了 `VITE_API_BASE_URL` 直连跨源后端，且后端以 `NODE_ENV=production` 运行，请在 `server/.env` 设置 `CORS_ORIGINS`，加入 `http://<你的电脑局域网IP>:5173`（或 `http://<你的电脑局域网IP>:4173`）
- 跨域直连时还需设置 `PUBLIC_BASE_URL=http://<后端局域网IP>:3001`，保证上传图片与头像返回可跨源加载的绝对地址
- 方式 B 若访问不到，请确保入站允许 TCP 5173/3001

## 📦 部署构建

### 构建前端
```bash
npm run build
```
构建产物位于 `dist` 目录。

> `npm run build` 会先执行 `tsc -b` 类型检查；也可以单独运行 `npm run typecheck` 做类型检查（不产出构建物）。

### 预览构建产物（`preview:lan`）
```bash
npm run preview:lan
```
预览服务监听 `4173` 端口，并同样把 `/api`、`/uploads` 代理到 `VITE_DEV_PROXY_TARGET`（默认 `http://localhost:3001`），因此默认同源 `/api` 配置下可直接连通本机后端。

### 构建后端
```bash
cd server
npm run build
```
构建产物位于 `server/dist` 目录。

### 生产环境运行
确保配置了生产环境的 `.env` 变量（`NODE_ENV=production`、`JWT_SECRET`、`STORAGE_SECRET`；若前后端跨域部署，还需配置 `CORS_ORIGINS` 与 `PUBLIC_BASE_URL`；可通过 `DATA_DIR` / `SQLITE_STORAGE_PATH` 指定数据目录）。

```bash
# 启动后端
cd server
node dist/index.js
```
前端静态资源可通过 Nginx 托管并反向代理 `/api`（含 `/api/uploads`）与兼容用的 `/uploads` 到后端，也可直接由后端同源托管 `dist/`。两种拓扑（同源 / 跨域分离）的 Nginx 示例、CSP 与数据目录说明见 [`docs/deployment.md`](docs/deployment.md)。

Linux 一键部署与守护进程：
```bash
./deploy.sh              # 校验 Node 版本、npm ci、构建并启动（--no-start 仅准备不启动）
./run.sh install         # 安装 systemd 服务（自动写入 DATA_DIR/SQLITE_STORAGE_PATH/MIRROR_BASE_DIR 与 ReadWritePaths）
./run.sh start|stop|status|logs   # 非 root 也可使用（PID 文件位于 XDG_RUNTIME_DIR 或 /tmp）
```
Windows：`deploy.cmd`（参数转发给 `deploy.ps1`，支持 `-NoStart`、`-SkipInstall`、`-SkipBuild`、`-FirewallProfile private|public`）。

## ✅ 持续集成（CI）

仓库通过 `.github/workflows/ci.yml` 在 Node 22 下执行：

*   前端：`npm ci` → `npm run lint` → `npm run typecheck` → `npm run build` → `npm test`
*   后端（`server/`）：`npm ci` → `npm run build` → `npm test`

## 🛡️ 安全说明

*   **密钥管理**: 请务必保管好 `JWT_SECRET` 和 `STORAGE_SECRET`。
*   **CORS 与公开地址**: 生产环境请显式配置 `CORS_ORIGINS`（仅允许受信任的前端源，留空即拒绝跨源）；跨域部署时同时配置 `PUBLIC_BASE_URL`。
*   **CSP**: 生产环境由后端下发显式 CSP（允许外链图片 https/http/data/blob、内联样式与现有第三方字体，`connect-src` 含 `CORS_ORIGINS`/`PUBLIC_BASE_URL`；不强制升级 HTTPS）。若由 Nginx 托管前端 HTML，请在 Nginx 配置等价 CSP（见 `docs/deployment.md`）。
*   **上传资源**: `/api/uploads` 与兼容路径 `/uploads` 均带 `nosniff`、`CSP sandbox` 与 `Cross-Origin-Resource-Policy: cross-origin`；仅允许位图格式并做魔数校验。
*   **SSRF**: 默认情况下，后端会拦截针对内网 IP 的存储连接请求。如需在内网环境部署并连接内部存储服务，请设置 `ALLOW_PRIVATE_STORAGE_ENDPOINTS=true`。

## 📂 目录结构

```
BetterWriter/
├── src/                # 前端源代码
│   ├── components/     # React 组件
│   ├── lib/            # 工具函数
│   ├── services/       # API 服务与存储适配器
│   ├── store/          # Zustand 状态管理
│   └── ...
├── server/             # 后端源代码
│   ├── src/
│   │   ├── models/     # Sequelize 模型
│   │   ├── routes/     # API 路由
│   │   ├── services/   # 业务逻辑 (同步, 镜像等)
│   │   ├── middleware/ # 中间件 (鉴权等)
│   │   └── lib/        # 后端工具 (加密, SSRF防护)
│   └── ...
└── ...
```

---
License: ISC
