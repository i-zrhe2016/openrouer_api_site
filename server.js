const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const compression = require("compression");
const express = require("express");
const Database = require("better-sqlite3");
require("dotenv").config();

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 3000);
const APP_NAME = process.env.APP_NAME || "Router Chat";
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const DEFAULT_MODEL = process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini";
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || "";
const OPENROUTER_BASE_URL = (
  process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1"
).replace(/\/$/, "");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "chat.db");

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('system', 'user', 'assistant')),
    content TEXT NOT NULL,
    model TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages (conversation_id, created_at);
`);

const createConversationStatement = db.prepare(`
  INSERT INTO conversations (id, title, created_at, updated_at)
  VALUES (@id, @title, @createdAt, @updatedAt)
`);

const getConversationStatement = db.prepare(`
  SELECT id, title, created_at, updated_at
  FROM conversations
  WHERE id = ?
`);

const listConversationsStatement = db.prepare(`
  SELECT
    c.id,
    c.title,
    c.created_at,
    c.updated_at,
    COALESCE(
      (
        SELECT content
        FROM messages
        WHERE conversation_id = c.id
        ORDER BY created_at DESC, rowid DESC
        LIMIT 1
      ),
      ''
    ) AS last_message,
    (
      SELECT COUNT(*)
      FROM messages
      WHERE conversation_id = c.id
    ) AS message_count
  FROM conversations c
  ORDER BY c.updated_at DESC
`);

const listMessagesStatement = db.prepare(`
  SELECT id, conversation_id, role, content, model, created_at
  FROM messages
  WHERE conversation_id = ?
  ORDER BY created_at ASC, rowid ASC
`);

const insertMessageStatement = db.prepare(`
  INSERT INTO messages (id, conversation_id, role, content, model, created_at)
  VALUES (@id, @conversationId, @role, @content, @model, @createdAt)
`);

const updateConversationStatement = db.prepare(`
  UPDATE conversations
  SET title = @title, updated_at = @updatedAt
  WHERE id = @id
`);

const updateConversationTimestampStatement = db.prepare(`
  UPDATE conversations
  SET updated_at = ?
  WHERE id = ?
`);

const deleteConversationStatement = db.prepare(`
  DELETE FROM conversations
  WHERE id = ?
`);

function nowIso() {
  return new Date().toISOString();
}

function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function serializeConversation(row) {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessage: row.last_message || "",
    messageCount: row.message_count ?? 0,
  };
}

function serializeMessage(row) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    model: row.model || null,
    createdAt: row.created_at,
  };
}

function buildTitleFromContent(content) {
  const compact = content.replace(/\s+/g, " ").trim();
  if (!compact) {
    return "新对话";
  }

  return compact.length > 32 ? `${compact.slice(0, 32)}…` : compact;
}

function extractTextContent(content) {
  if (typeof content === "string") {
    return content.trim();
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }

      if (typeof part?.text === "string") {
        return part.text;
      }

      if (typeof part?.content === "string") {
        return part.content;
      }

      return "";
    })
    .join("")
    .trim();
}

async function requestOpenRouterCompletion(messages, model) {
  if (!OPENROUTER_API_KEY) {
    throw createHttpError(503, "缺少 OPENROUTER_API_KEY，无法请求模型。");
  }

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${OPENROUTER_API_KEY}`,
    "HTTP-Referer": APP_URL,
    "X-Title": APP_NAME,
  };

  const response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
    }),
  });

  if (!response.ok) {
    const raw = await response.text();
    throw createHttpError(
      502,
      `OpenRouter 请求失败 (${response.status})：${raw || "无详细错误"}`
    );
  }

  const payload = await response.json();
  const assistantText = extractTextContent(payload?.choices?.[0]?.message?.content);

  if (!assistantText) {
    throw createHttpError(502, "模型没有返回可展示的文本内容。");
  }

  return {
    model: payload?.model || model,
    content: assistantText,
  };
}

const app = express();

app.disable("x-powered-by");
app.use(compression());
app.use(express.json({ limit: "1mb" }));
app.use(
  express.static(path.join(__dirname, "public"), {
    etag: true,
    index: false,
    maxAge: "1h",
    setHeaders(response, filePath) {
      if (path.extname(filePath) === ".html") {
        response.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

app.get("/api/health", (request, response) => {
  response.json({
    ok: true,
    appName: APP_NAME,
    hasApiKey: Boolean(OPENROUTER_API_KEY),
    defaultModel: DEFAULT_MODEL,
  });
});

app.get("/api/meta", (request, response) => {
  response.json({
    appName: APP_NAME,
    hasApiKey: Boolean(OPENROUTER_API_KEY),
    defaultModel: DEFAULT_MODEL,
  });
});

app.get("/api/conversations", (request, response) => {
  const conversations = listConversationsStatement
    .all()
    .map(serializeConversation);
  response.json({ conversations });
});

app.post("/api/conversations", (request, response) => {
  const createdAt = nowIso();
  const payload = {
    id: randomUUID(),
    title:
      typeof request.body?.title === "string" && request.body.title.trim()
        ? request.body.title.trim()
        : "新对话",
    createdAt,
    updatedAt: createdAt,
  };

  createConversationStatement.run(payload);

  response.status(201).json({
    conversation: serializeConversation({
      id: payload.id,
      title: payload.title,
      created_at: payload.createdAt,
      updated_at: payload.updatedAt,
      last_message: "",
      message_count: 0,
    }),
  });
});

app.get("/api/conversations/:conversationId/messages", (request, response, next) => {
  const conversation = getConversationStatement.get(request.params.conversationId);
  if (!conversation) {
    next(createHttpError(404, "会话不存在。"));
    return;
  }

  const messages = listMessagesStatement
    .all(request.params.conversationId)
    .map(serializeMessage);

  response.json({
    conversation: serializeConversation({
      ...conversation,
      last_message: messages.at(-1)?.content || "",
      message_count: messages.length,
    }),
    messages,
  });
});

app.post("/api/conversations/:conversationId/messages", async (request, response, next) => {
  const { conversationId } = request.params;
  const conversation = getConversationStatement.get(conversationId);

  if (!conversation) {
    next(createHttpError(404, "会话不存在。"));
    return;
  }

  const content =
    typeof request.body?.content === "string" ? request.body.content.trim() : "";
  const model =
    typeof request.body?.model === "string" && request.body.model.trim()
      ? request.body.model.trim()
      : DEFAULT_MODEL;

  if (!content) {
    next(createHttpError(400, "消息内容不能为空。"));
    return;
  }

  const userMessage = {
    id: randomUUID(),
    conversationId,
    role: "user",
    content,
    model: null,
    createdAt: nowIso(),
  };

  insertMessageStatement.run(userMessage);

  const nextTitle =
    conversation.title === "新对话" ? buildTitleFromContent(content) : conversation.title;
  updateConversationStatement.run({
    id: conversationId,
    title: nextTitle,
    updatedAt: userMessage.createdAt,
  });

  try {
    const messageHistory = listMessagesStatement.all(conversationId).map((message) => ({
      role: message.role,
      content: message.content,
    }));

    const completion = await requestOpenRouterCompletion(messageHistory, model);
    const assistantMessage = {
      id: randomUUID(),
      conversationId,
      role: "assistant",
      content: completion.content,
      model: completion.model,
      createdAt: nowIso(),
    };

    insertMessageStatement.run(assistantMessage);
    updateConversationTimestampStatement.run(assistantMessage.createdAt, conversationId);
    const storedMessages = listMessagesStatement.all(conversationId);

    response.status(201).json({
      conversation: serializeConversation({
        id: conversationId,
        title: nextTitle,
        created_at: conversation.created_at,
        updated_at: assistantMessage.createdAt,
        last_message: assistantMessage.content,
        message_count: storedMessages.length,
      }),
      userMessage: serializeMessage({
        ...userMessage,
        conversation_id: userMessage.conversationId,
        created_at: userMessage.createdAt,
      }),
      assistantMessage: serializeMessage({
        ...assistantMessage,
        conversation_id: assistantMessage.conversationId,
        created_at: assistantMessage.createdAt,
      }),
    });
  } catch (error) {
    updateConversationTimestampStatement.run(nowIso(), conversationId);
    next(error);
  }
});

app.delete("/api/conversations/:conversationId", (request, response, next) => {
  const info = deleteConversationStatement.run(request.params.conversationId);
  if (!info.changes) {
    next(createHttpError(404, "会话不存在。"));
    return;
  }

  response.status(204).end();
});

app.use((request, response) => {
  response.setHeader("Cache-Control", "no-cache");
  response.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((error, request, response, next) => {
  const status = error.status || 500;
  if (status >= 500) {
    console.error(error);
  }

  response.status(status).json({
    error: error.message || "服务器内部错误。",
  });
});

app.listen(PORT, HOST, () => {
  console.log(`Router Chat listening on http://${HOST}:${PORT}`);
});
