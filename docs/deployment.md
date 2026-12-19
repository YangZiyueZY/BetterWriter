# 部署指南（部署解耦与前后端分离）

本文档说明 BetterWriter 的两种部署拓扑、相关环境变量（`PUBLIC_BASE_URL`、`CORS_ORIGINS`、`DATA_DIR` 等）以及 `run.sh` / `deploy.sh` / `deploy.ps1` 的行为。

## 1. 两种部署拓扑

### 拓扑 A：同源部署（推荐，默认）

浏览器只访问一个源（例如 `https://writer.example.com`），前端与 API 同源：

- 方式 A1：**后端直接托管前端静态资源**。执行 `npm run build:all` 后运行 `node server/dist/index.js`（或 `./run.sh install` 后由 systemd 启动），后端监听 `3001` 并同时提供 `dist/` 静态文件、`/api` 与上传文件。
- 方式 A2：**Nginx 托管 `dist/`，并反代 `/api` 与 `/uploads` 到后端**。

环境变量（拓扑 A）：

```dotenv
# 前端 .env（构建时）
# VITE_API_BASE_URL 留空即可（同源 /api）

# 后端 server/.env
NODE_ENV=production
JWT_SECRET=<强随机字符串>
STORAGE_SECRET=<强随机字符串>
# PUBLIC_BASE_URL 留空：上传/头像返回同源 /api/uploads/...
# CORS_ORIGINS 留空：浏览器不跨源，无需 CORS
```

Nginx 示例（拓扑 A2）：

```nginx
server {
  listen 443 ssl;
  server_name writer.example.com;

  root /path/to/BetterWriter/dist;
  index index.html;

  # 若由 Nginx 托管 HTML（而非后端托管），CSP 需在 Nginx 显式下发，与后端 helmet 策略保持一致
  add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fontsapi.zeoseven.com; img-src 'self' data: blob: https: http:; font-src 'self' data: https://fontsapi.zeoseven.com https://*.zeoseven.com; connect-src 'self'; media-src 'self' data: blob: https: http:; worker-src 'self' blob:" always;

  location /api/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 100m;   # 与后端上传上限一致
  }

  # 兼容旧 Markdown 中的 /uploads/... 链接（新上传使用 /api/uploads/...）
  location /uploads/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
  }

  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

后端在反代后运行时请在 `server/.env` 设置 `TRUST_PROXY=true`（限流与登录封禁按真实客户端 IP 统计）。

### 拓扑 B：前后端跨域分离部署

前端静态资源托管在 `https://writer.example.com`（Nginx / CDN / Pages），后端独立部署在 `https://api.example.com`：

1. **前端构建时**设置 `VITE_API_BASE_URL=https://api.example.com/api`（完整 URL，含 `/api` 前缀），重新构建 `dist/`。
2. **后端 `server/.env`**：

```dotenv
NODE_ENV=production
JWT_SECRET=<强随机字符串>
STORAGE_SECRET=<强随机字符串>
PUBLIC_BASE_URL=https://api.example.com
CORS_ORIGINS=https://writer.example.com
TRUST_PROXY=true
```

3. **api.example.com 的 Nginx** 将 `/api`（包含 `/api/uploads` 图片/头像）转发到后端；如需兼容旧 Markdown 的 `/uploads/...`，同时反代 `/uploads/`。
4. 前端通过 `axios` 直连 `https://api.example.com/api`（携带 `Authorization: Bearer ...`，不依赖 Cookie）；后端 CORS 仅放行 `CORS_ORIGINS` 中的源。
5. **上传与头像 URL**：配置 `PUBLIC_BASE_URL` 后，新上传图片返回 `https://api.example.com/api/uploads/images/...`，头像返回 `https://api.example.com/api/uploads/avatars/...` 绝对地址，Markdown 中的图片在 `writer.example.com` 也能正常加载；旧数据中的 `/uploads/...` 仍可通过 `https://api.example.com/uploads/...`（或规范化后的 `/api/uploads/...`）访问。

注意事项：

- 未配置 `PUBLIC_BASE_URL` 时，新上传返回同源相对路径 `/api/uploads/...`；在跨域拓扑下它会相对于前端域名解析，导致图片 404，因此跨域部署**必须**配置 `PUBLIC_BASE_URL`。
- 上传响应带 `Cross-Origin-Resource-Policy: cross-origin`，允许前端域名通过 `<img>` 加载；`/api/uploads` 与 `/uploads` 都带 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox`、`Content-Disposition: inline`。
- 数据库保存的头像地址统一为 `/api/uploads/...` 规范相对路径（外部头像 URL 原样保留），返回给前端时再按 `PUBLIC_BASE_URL` 解析，切换域名无需迁移数据库。
- `PUBLIC_BASE_URL` 只接受 `http(s)` 源（协议 + 主机 + 可选端口），带路径/查询串/凭据会被忽略并告警；`CORS_ORIGINS` 中非法项（如 `*`、带路径的 URL）同样会被忽略并告警。
- 若前端使用反向代理把 API 挂到同源（例如 `https://writer.example.com/api` → `api.example.com`），也可按拓扑 A 处理：`VITE_API_BASE_URL` 留空并使用同源代理，无需 CORS。

## 2. 环境变量说明

| 变量 | 位置 | 默认 | 说明 |
|---|---|---|---|
| `VITE_API_BASE_URL` | 前端 `.env`（构建时） | 空（同源 `/api`） | 跨域拓扑填 `https://api.example.com/api`；仅去掉首尾空白与尾部斜杠 |
| `VITE_DEV_PROXY_TARGET` | 前端 `.env`（dev/preview） | `http://localhost:3001` | Vite 开发/预览代理目标（`/api`、`/uploads`） |
| `PUBLIC_BASE_URL` | `server/.env` | 空 | 后端对外源；非空时上传/头像返回绝对 URL |
| `CORS_ORIGINS` | `server/.env` | 空 | 逗号分隔的允许源；生产环境留空则拒绝跨源请求，非生产环境允许任意源 |
| `NODE_ENV` | `server/.env` | 未设置 | `production` 时启用严格 CORS、显式 CSP、HSTS 与默认禁止内网存储端点 |
| `DATA_DIR` | `server/.env` / shell | `server/` | uploads、logs、mirror（未单独配置时）、sync-outbox.json、.admin-credentials 的根目录 |
| `SQLITE_STORAGE_PATH` | `server/.env` / shell | `<仓库根>/database.sqlite` | SQLite 数据库文件路径 |
| `MIRROR_BASE_DIR` | `server/.env` / shell | `server/data/mirror`；设置了 `DATA_DIR` 时为 `DATA_DIR/mirror` | 本地镜像目录 |
| `TRUST_PROXY` | `server/.env` | `false` | 位于反向代理后设为 `true` |
| `ALLOW_PRIVATE_STORAGE_ENDPOINTS` | `server/.env` | 生产 `false` / 开发 `true` | 是否允许连接内网 WebDAV/S3 |

## 3. 生产 CSP（由后端 helmet 下发）

当 `NODE_ENV=production` 且由后端托管前端页面时，后端对响应显式设置：

- `img-src 'self' data: blob: https: http:`：允许 Markdown 外链图片、背景图与 data/blob 图片；
- `style-src 'self' 'unsafe-inline' https://fontsapi.zeoseven.com`：兼容内联样式与 KaTeX/Mermaid 输出；
- `font-src 'self' data: https://fontsapi.zeoseven.com https://*.zeoseven.com`：允许现有第三方字体；如需其他字体域名建议自托管，或由反向代理覆盖 CSP；
- `connect-src 'self' <CORS_ORIGINS...> <PUBLIC_BASE_URL>`：不拦截跨域 API 请求；
- `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'self'`、`base-uri 'self'`、`form-action 'self'`；
- 不启用 `upgrade-insecure-requests`，避免局域网 HTTP 部署被强制跳转 HTTPS。

## 4. 数据目录与权限（`DATA_DIR`）

默认路径与 `server/src/lib/paths.ts` 一致：

- `DATA_DIR` 默认是 `server/`，包含 `uploads/`、`logs/`、`.admin-credentials`、`sync-outbox.json`；
- SQLite 默认仍为仓库根 `database.sqlite`（保持对已有数据的兼容）；
- 本地镜像默认 `server/data/mirror`（保持对已有镜像的兼容）。

建议生产环境把数据集中到独立可写目录：

```dotenv
DATA_DIR=/var/lib/betterwriter
SQLITE_STORAGE_PATH=/var/lib/betterwriter/database.sqlite
# 可选：MIRROR_BASE_DIR=/var/lib/betterwriter/mirror
```

迁移已有数据时，将仓库根 `database.sqlite`、`server/uploads`、`server/logs`、`server/data/mirror` 复制到对应新路径后再切换。

### `run.sh` 行为

- PID 文件改为当前用户可写目录：`${BETTERWRITER_PID_DIR:-${XDG_RUNTIME_DIR:-/tmp}}/betterwriter-<uid>.pid`，非 root 可直接 `start`/`stop`/`restart`，不再写 `/var/run`。
- 直接启动时导出 `DATA_DIR`、`SQLITE_STORAGE_PATH`、`MIRROR_BASE_DIR`、`NODE_ENV`（默认 `production`，可显式覆盖）；启动前检查数据/数据库/镜像目录与日志文件可写，失败会给出明确报错并清理进程与 PID 文件，不留下孤儿进程。
- `install` 生成的 systemd 单元包含 `Environment=`（`NODE_ENV`/`DATA_DIR`/`SQLITE_STORAGE_PATH`/`MIRROR_BASE_DIR`），并把 `SERVER_DIR`、`DATA_DIR`、数据库目录、镜像目录全部写入 `ReadWritePaths=`（配合 `ProtectSystem=strict`），日志走 journald。
- 环境变量优先级：shell 环境（`BETTERWRITER_DATA_DIR`/`DATA_DIR` 等）> `server/.env` > 默认值。
- systemd 单元在 `install` 时固化上述路径与 `NODE_ENV`（默认 `production`）；之后修改 `DATA_DIR` 等请重新生成/覆盖单元（如 `sudo systemctl edit betterwriter`）后 `systemctl daemon-reload && systemctl restart betterwriter`。

## 5. 部署脚本

- `deploy.sh`：校验 Node.js 版本（`^20.19.0 || >=22.12.0`，与 `package.json#engines` 一致），前后端均使用 `npm ci` 安装；参数 `--no-start`、`--skip-install`、`--skip-build`。
- `deploy.ps1`：同样校验 Node.js 版本并使用 `npm ci`；参数 `-NoStart`、`-SkipInstall`、`-SkipBuild`、`-FirewallProfile`（默认 `private`，仅放行专用网络；确需公用网络时显式传 `-FirewallProfile public` 或 `private,public`）。
- `deploy.cmd`：将全部参数转发给 `deploy.ps1`（`%*`），例如 `deploy.cmd -NoStart`。
- 若修改了 `package.json` 依赖但未同步 `package-lock.json`，`npm ci` 会失败；请先在联网环境执行 `npm install` 更新 lockfile 并提交。

## 6. Cloudflare Workers 部署（推荐用于公网访问）

仓库根目录的 `wrangler.toml` 与 `worker/` 提供 Workers 版本：同一个 Worker `betterwriter` 同时提供前端静态资源（`dist/`）、`/api/*` 接口与 `/api/uploads/*` 图片；数据使用 D1（`betterwriter-db`）与 R2（`betterwriter-uploads`）。

### 6.1 架构与能力边界

- **静态资源**：`npm run build` 产物 `dist/` 由 Workers Static Assets 托管，`/` 等前端路由回退 `index.html`。
- **API**：`/api/auth`、`/api/files`、`/api/upload`、`/api/user`、`/api/storage`、`/api/admin`、`/api/health` 由 `worker/index.ts` 实现；密码使用 WebCrypto PBKDF2-SHA256，JWT 使用 WebCrypto HS256。
- **上传**：图片与头像写入 R2，通过 `/api/uploads/*`（兼容旧 `/uploads/*`）读取；支持 jpg/jpeg/png/gif/webp/bmp，SVG/HTML 会被魔数校验拒绝。
- **限制**：Workers 无本地文件系统与常驻进程，因此本地 mirror、S3/WebDAV 云同步、主机监控/文件日志、移动端 `mobile-key` 等自托管能力不在 Workers 版本中提供；`/api/admin/logs` 返回空日志，`/api/storage` 以本地模式运行。需要这些能力请使用 Node 后端（拓扑 A/B）。

### 6.2 首次初始化

```bash
# 1) 安装依赖（wrangler 在 devDependencies）
npm ci
# 2) 认证（本地可用 API Token 或 wrangler login）
export CLOUDFLARE_API_TOKEN=<Cloudflare API Token>
export CLOUDFLARE_ACCOUNT_ID=<Account ID>
# 3) 若尚未创建资源（只需一次）
npx wrangler d1 create betterwriter-db
npx wrangler r2 bucket create betterwriter-uploads
# 将输出的 database_id 写入 wrangler.toml（或重新执行 wrangler d1 create 并替换）
# 4) 应用 D1 schema
npx wrangler d1 migrations apply betterwriter-db --remote
# 5) 设置 JWT 密钥（不要提交到仓库）
npx wrangler secret put JWT_SECRET
# 6) 初始化管理员 admin（可选；密码哈希用脚本生成）
HASH=$(ADMIN_PASSWORD='<你的管理员密码>' node worker/scripts/hash-password.mjs)
npx wrangler d1 execute betterwriter-db --remote --command \
  "INSERT INTO users (username,password,role,status,tokenVersion,createdAt,updatedAt) VALUES ('admin','$HASH','admin','active',0,<nowMs>,<nowMs>) ON CONFLICT(username) DO UPDATE SET password=excluded.password, role='admin', status='active', tokenVersion=0, updatedAt=excluded.updatedAt"
```

### 6.3 构建与部署

```bash
npm run build
npx wrangler d1 migrations apply betterwriter-db --remote
npx wrangler deploy
```

部署完成后访问 `https://betterwriter.<your-workers-subdomain>.workers.dev`；本项目当前部署地址为 `https://betterwriter.anxueshan2022.workers.dev`。

### 6.4 GitHub 自动部署

- `.github/workflows/deploy-worker.yml`：`main` 分支 push 或手动触发时，自动 `npm ci` → `npm run build` → `wrangler d1 migrations apply --remote` → `wrangler deploy`。
- 在 GitHub 仓库 `Settings → Secrets and variables → Actions` 配置：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`；不要写进仓库文件。
- Cloudflare 侧如使用 Workers Builds 的 Git 集成，需要给 API Token 额外的 `Workers CI Write` 权限；本仓库默认使用 GitHub Actions（无需该权限）。
