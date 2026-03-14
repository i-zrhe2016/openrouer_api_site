# Router Chat

一个类似 ChatGPT 的简洁聊天网站，支持：

- 通过服务端调用 OpenRouter 接口
- 使用 SQLite 持久化存储聊天记录
- 单页聊天界面，支持会话列表、新建、删除、继续对话
- 使用 `docker compose` 直接部署

## 本地运行

1. 复制环境变量文件：

```bash
cp .env.example .env
```

2. 编辑 `.env`，至少填入：

```env
OPENROUTER_API_KEY=your_openrouter_api_key
```

3. 启动应用：

```bash
npm install
npm start
```

4. 默认会监听 `0.0.0.0`，本机访问时打开：

```text
http://localhost:3000
```

## Docker Compose 部署

1. 准备环境变量：

```bash
cp .env.example .env
```

2. 修改 `.env` 中的 `OPENROUTER_API_KEY`

3. 启动：

```bash
docker compose up -d --build
```

4. 停止：

```bash
docker compose down
```

聊天记录保存在宿主机的 `./data` 目录，容器删除后不会丢失。

## 主要环境变量

- `PORT`: 服务端口
- `HOST`: 服务监听地址，默认 `0.0.0.0`
- `APP_NAME`: 站点名称，会作为 OpenRouter 请求标题
- `APP_URL`: 站点 URL，会作为 OpenRouter 请求来源；如果修改了 `PORT` 或部署域名，这里也应同步更新
- `OPENROUTER_API_KEY`: OpenRouter 密钥
- `OPENROUTER_MODEL`: 默认模型 ID
- `OPENROUTER_BASE_URL`: OpenRouter API 基础地址
- `DATA_DIR`: SQLite 数据目录

## 说明

当前版本不包含用户登录和多用户隔离，所有会话记录都保存在同一个 SQLite 数据库中。
