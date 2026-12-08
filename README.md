# datastore-ui

`datastore`（Go 数据源适配 SDK）的浏览器配置台：可视化维护 **数据源** 与 **数据集**，在线改配置无需重启，附带查询测试。

- 前端：Vue 3 + Vite + TypeScript + Element Plus
- 后端：任意跑着 `datastore/api` 的服务（仓库里带了 `cmd/datastore-server`）
- UI 里的 **连接设置** 可以填任意 datastore 服务地址（+ 可选 token），配置存在浏览器 localStorage

## 快速开始

### 1. 启动一个 datastore 服务

```bash
cd ../datastore
export PATH=~/sdk/go1.25.3/bin:$PATH
go run ./cmd/datastore-server -addr :8099 -cors '*'
# 可选：-token s3cret 开启 Bearer 鉴权
# 可选：-spec config.json 启动时加载初始配置
```

### 2. 启动 UI

```bash
npm install
npm run dev          # http://localhost:5199
```

打开页面 → 右上角「连接设置」填 `http://localhost:8099`（如果服务设了 token 就一起填）→ 保存并测试。

生产部署用 `npm run build`，把 `dist/` 丢到任意静态服务器；因为 UI 是纯前端，
**datastore 服务必须开 CORS**（`-cors '*'` 或 `-cors https://your-ui.example.com`）。

## 用域名 / 外网访问

`vite.config.ts` 里已经配好两件事：

```ts
// 1. 放行域名（否则 Vite 会返回 Blocked request）
allowedHosts: ['.zhwenxing.cn', 'localhost', '127.0.0.1']   // server 与 preview 都生效

// 2. 把 /ds/* 反代到本机 datastore-server
proxy: { '/ds': { target: 'http://127.0.0.1:8099', changeOrigin: true,
                  rewrite: p => p.replace(/^\/ds/, '') } }
```

于是：

- 浏览器直接开 `http://home.zhwenxing.cn:5199`（或你反代到 5199 的域名）
- UI 在非 localhost 环境下**默认把服务地址设成同源 `/ds`**，不依赖外网可达的 8099、也不需要 CORS
- 自己换域名时，改 `allowedHosts` 里的后缀（`.zhwenxing.cn` → 你的域名）即可

`allowedHosts` 只影响 Vite 自带的 dev/preview 服务。如果用 nginx 托管构建产物，等价配置是：

```nginx
location / { try_files $uri /index.html; }          # SPA
location /ds/ { proxy_pass http://127.0.0.1:8099/;  # 去掉 /ds 前缀
                proxy_set_header Host $host; }
```

## 功能

| 页面 | 能做什么 |
|---|---|
| 概览 | rev、数据源 / 数据集数量、连接地址（脱敏）、快速跳转 |
| 数据源 | 新建 / 编辑 / 删除 MySQL（DSN、池、存活时间）与 HTTP（Base URL、Bearer、请求头、QPS、重试、超时、参数透传） |
| 数据集 | 新建 / 编辑 / 复制 / 删除；SQL 模板或 HTTP 路径；列定义、参数约束、排序白名单、分页策略、MaxRows/超时/超限行为 |
| 查询测试 | 选数据集 → 填参数 JSON → 执行（Ctrl/⌘+Enter），表格展示行数、耗时、是否截断 |
| 配置导入导出 | 查看当前配置（可切明文）、复制 / 下载 JSON、粘贴或选文件导入（merge / replace） |

所有写操作都调 `PUT /sources`、`PUT /datasets`、`DELETE ...`、`PUT /config`，成功后配置 rev 自增并对正在跑的查询生效。

## 与后端的接口约定

完整路由见 datastore 仓库 `api/api.go` 顶部注释。UI 只用到：

```
GET    /healthz
GET    /config            当前配置（spec + snapshot + rev），?secrets=1 取明文
PUT    /config?mode=      整份应用（merge | replace）
GET    /sources           数据源列表（脱敏）
PUT    /sources           新增/替换一个数据源
DELETE /sources/{name}
GET    /datasets          数据集列表（含 discovered_params）
PUT    /datasets          新增/替换一个数据集
DELETE /datasets/{name}
POST   /datasets/{name}/query   执行查询
```

错误响应统一为 `{"error": "...", "kind": "bad_request"}`，`kind` 取值
`bad_request | not_found | rate_limited | source_unavailable | timeout | schema_mismatch | internal | closed`。

## 关于密钥

`GET /config` 默认把 DSN 密码、Bearer token、请求头值替换成 `***`，并标记 `secrets_masked: true`。
UI 在编辑这类数据源时会清空密钥框并提示重填；后端也会拒绝带 `secrets_masked` 的写回请求，
避免把 `***` 存成真实密码。

## 开发

```bash
npm run dev      # 5173/5199 开发服务器
npm run build    # 产物在 dist/
npm run preview  # 本地预览构建产物
```

Vite 端口在 `vite.config.ts`（默认 5199）。UI 通过 axios 直连后端，因此**不依赖** Vite 代理，
换服务地址无需重启 dev server。
