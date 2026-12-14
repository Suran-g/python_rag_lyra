# Vue 学习问答前端

此目录是独立的 Vue 3 + Vite 客户端，包含课程分类、资料管理、流式问答和历史会话。
接口约定见 [REST API 手册](../docs/接口练习手册.md) 和 [OpenAPI](../docs/openapi.json)。

## 开发

需要 Node.js 20.19+ 或 22.12+，建议使用 Node.js 22 LTS。

```sh
cd frontend
npm ci
npm run dev
```

开发地址由 Vite 输出，默认 http://127.0.0.1:5173。
默认将 `/api` 转发到 http://127.0.0.1:8000。
需要其他服务地址时复制 `.env.example` 为 `.env`，修改 `API_PROXY_TARGET` 并重启开发服务器。

```sh
npm run build
npm run preview
```

生产部署时，在 Web 服务器配置 `/api` 反向代理。

## 后端衔接

仓库当前的 Python 入口提供 Streamlit 与命令行功能。此客户端需要实现 `docs/openapi.json` 定义的 REST API 后才能读取和提交数据。
前端启动后可以浏览页面，API 不可用时会显示连接提示。

DeepSeek 请求通过后端发送，Key 配置在后端环境中。流式请求通过 `Accept: text/event-stream` 协商，处理 `delta`、`done` 和 `error` 事件。
资料来源按文件合并，点开可查看引用片段，再打开完整原文。
