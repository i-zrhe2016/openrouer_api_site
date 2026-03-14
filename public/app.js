const state = {
  activeConversationId: null,
  conversations: [],
  messages: [],
  meta: null,
  sending: false,
  sidebarOpen: false,
};

const elements = {
  apiPill: document.querySelector("#api-pill"),
  banner: document.querySelector("#banner"),
  chatTitle: document.querySelector("#chat-title"),
  composerForm: document.querySelector("#composer-form"),
  conversationCount: document.querySelector("#conversation-count"),
  conversationList: document.querySelector("#conversation-list"),
  deleteChatButton: document.querySelector("#delete-chat-button"),
  emptyStateTemplate: document.querySelector("#empty-state-template"),
  messageInput: document.querySelector("#message-input"),
  messageList: document.querySelector("#message-list"),
  modelChipValue: document.querySelector("#model-chip-value"),
  modelInput: document.querySelector("#model-input"),
  newChatButton: document.querySelector("#new-chat-button"),
  sendButton: document.querySelector("#send-button"),
  sidebar: document.querySelector("#sidebar"),
  sidebarScrim: document.querySelector("#sidebar-scrim"),
  sidebarToggle: document.querySelector("#sidebar-toggle"),
  statusText: document.querySelector("#status-text"),
};

const MODEL_STORAGE_KEY = "router-chat:model";

function formatTime(value) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function showBanner(message, isVisible = true) {
  elements.banner.hidden = !isVisible || !message;
  elements.banner.textContent = message;
}

function setStatus(text) {
  elements.statusText.textContent = text;
}

function autoResizeTextarea() {
  elements.messageInput.style.height = "0px";
  elements.messageInput.style.height = `${Math.min(elements.messageInput.scrollHeight, 220)}px`;
}

function currentModel() {
  return elements.modelInput.value.trim() || state.meta?.defaultModel || "";
}

function shortenText(text, size = 40, emptyText = "暂无消息") {
  const normalized = (text || "").replace(/\s+/g, " ").trim();
  return normalized.length > size ? `${normalized.slice(0, size)}…` : normalized || emptyText;
}

function setSidebarOpen(isOpen) {
  state.sidebarOpen = isOpen;
  elements.sidebar.classList.toggle("is-open", isOpen);
  elements.sidebarScrim.hidden = !isOpen;
}

function updateModelChip() {
  elements.modelChipValue.textContent = currentModel() || "-";
}

function refreshHeader() {
  const activeConversation = state.conversations.find(
    (conversation) => conversation.id === state.activeConversationId
  );

  elements.chatTitle.textContent = activeConversation?.title || "新对话";
  elements.deleteChatButton.disabled = !state.activeConversationId;
  elements.apiPill.textContent = state.meta?.hasApiKey
    ? `OpenRouter · ${shortenText(currentModel(), 20, "-")}`
    : "未配置 API Key";
  updateModelChip();
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (response.status === 204) {
    return null;
  }

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "请求失败");
  }

  return payload;
}

function renderConversations() {
  elements.conversationCount.textContent = String(state.conversations.length);
  elements.conversationList.innerHTML = "";

  if (!state.conversations.length) {
    const placeholder = document.createElement("div");
    placeholder.className = "history-empty";
    placeholder.textContent = "还没有对话记录。";
    elements.conversationList.appendChild(placeholder);
    refreshHeader();
    return;
  }

  const fragment = document.createDocumentFragment();
  state.conversations.forEach((conversation) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "conversation-item";
    if (conversation.id === state.activeConversationId) {
      button.classList.add("active");
    }
    button.dataset.id = conversation.id;

    const title = document.createElement("p");
    title.className = "conversation-title";
    title.textContent = conversation.title;

    const preview = document.createElement("p");
    preview.className = "conversation-preview";
    preview.textContent = shortenText(conversation.lastMessage);

    const time = document.createElement("p");
    time.className = "conversation-time";
    time.textContent = formatTime(conversation.updatedAt);

    button.append(title, preview, time);
    fragment.appendChild(button);
  });

  elements.conversationList.appendChild(fragment);
  refreshHeader();
}

function renderEmptyState() {
  elements.messageList.innerHTML = "";
  const node = elements.emptyStateTemplate.content.cloneNode(true);
  elements.messageList.appendChild(node);
}

function createTypingDots() {
  const dots = document.createElement("div");
  dots.className = "typing-dots";

  for (let index = 0; index < 3; index += 1) {
    dots.appendChild(document.createElement("span"));
  }

  return dots;
}

function renderMessages() {
  refreshHeader();

  if (!state.messages.length) {
    renderEmptyState();
    return;
  }

  elements.messageList.innerHTML = "";
  const fragment = document.createDocumentFragment();

  state.messages.forEach((message) => {
    const row = document.createElement("article");
    row.className = `message-row ${message.role}`;

    if (message.role === "assistant") {
      const avatar = document.createElement("div");
      avatar.className = "message-avatar";
      avatar.textContent = "AI";
      row.appendChild(avatar);
    }

    const card = document.createElement("div");
    card.className = "message-card";

    const meta = document.createElement("div");
    meta.className = "message-meta";

    const role = document.createElement("span");
    role.className = "message-role";
    role.textContent = message.role === "assistant" ? "Router Chat" : "你";

    const time = document.createElement("span");
    time.textContent = formatTime(message.createdAt);
    meta.append(role, time);

    if (message.model) {
      const model = document.createElement("span");
      model.className = "message-model";
      model.textContent = message.model;
      meta.appendChild(model);
    }

    const body = document.createElement("div");
    body.className = "message-body";
    if (message.pending) {
      body.appendChild(createTypingDots());
    } else {
      body.textContent = message.content;
    }

    card.append(meta, body);
    row.appendChild(card);
    fragment.appendChild(row);
  });

  elements.messageList.appendChild(fragment);
  elements.messageList.scrollTop = elements.messageList.scrollHeight;
}

function syncComposerState() {
  const disabled = state.sending || !state.meta?.hasApiKey;
  elements.messageInput.disabled = disabled;
  elements.sendButton.disabled = disabled;
}

async function loadMeta() {
  state.meta = await api("/api/meta");
  const storedModel = localStorage.getItem(MODEL_STORAGE_KEY);
  elements.modelInput.value = storedModel || state.meta.defaultModel || "";
  updateModelChip();

  if (!state.meta.hasApiKey) {
    showBanner("未配置 OPENROUTER_API_KEY。请先在 .env 中填写后再发送消息。");
  } else {
    showBanner("", false);
  }

  syncComposerState();
  refreshHeader();
}

async function loadConversations() {
  const payload = await api("/api/conversations");
  state.conversations = payload.conversations;

  if (state.activeConversationId) {
    const stillExists = state.conversations.some(
      (conversation) => conversation.id === state.activeConversationId
    );
    if (!stillExists) {
      state.activeConversationId = null;
      state.messages = [];
    }
  }

  renderConversations();
  renderMessages();
}

async function openConversation(conversationId) {
  state.activeConversationId = conversationId;
  const payload = await api(`/api/conversations/${conversationId}/messages`);
  state.messages = payload.messages;
  renderConversations();
  renderMessages();

  if (window.innerWidth <= 920) {
    setSidebarOpen(false);
  }
}

async function createConversation() {
  const payload = await api("/api/conversations", {
    method: "POST",
    body: JSON.stringify({}),
  });

  state.conversations.unshift(payload.conversation);
  state.activeConversationId = payload.conversation.id;
  state.messages = [];
  renderConversations();
  renderMessages();

  if (window.innerWidth <= 920) {
    setSidebarOpen(false);
  }

  return payload.conversation;
}

async function deleteCurrentConversation() {
  if (!state.activeConversationId) {
    return;
  }

  const confirmed = window.confirm("确定删除当前会话吗？该操作不可恢复。");
  if (!confirmed) {
    return;
  }

  await api(`/api/conversations/${state.activeConversationId}`, {
    method: "DELETE",
  });

  state.activeConversationId = null;
  state.messages = [];
  await loadConversations();

  if (state.conversations[0]) {
    await openConversation(state.conversations[0].id);
  } else {
    renderConversations();
    renderMessages();
  }
}

async function sendMessage() {
  const content = elements.messageInput.value.trim();
  if (!content || state.sending) {
    return;
  }

  if (!state.activeConversationId) {
    await createConversation();
  }

  const conversationId = state.activeConversationId;
  const temporaryUserMessage = {
    id: `temp-user-${Date.now()}`,
    conversationId,
    role: "user",
    content,
    model: null,
    createdAt: new Date().toISOString(),
  };

  const pendingAssistantMessage = {
    id: `temp-assistant-${Date.now()}`,
    conversationId,
    role: "assistant",
    content: "",
    model: currentModel(),
    createdAt: new Date().toISOString(),
    pending: true,
  };

  state.sending = true;
  syncComposerState();
  setStatus("思考中…");
  showBanner("", false);

  elements.messageInput.value = "";
  autoResizeTextarea();

  state.messages = [...state.messages, temporaryUserMessage, pendingAssistantMessage];
  renderMessages();

  try {
    const payload = await api(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        content,
        model: currentModel(),
      }),
    });

    await loadConversations();
    await openConversation(payload.conversation.id);
    setStatus("已完成");
  } catch (error) {
    await openConversation(conversationId);
    setStatus("发送失败");
    showBanner(error.message);
    return;
  } finally {
    state.sending = false;
    syncComposerState();
  }
}

function bindEvents() {
  elements.newChatButton.addEventListener("click", async () => {
    await createConversation();
    elements.messageInput.focus();
  });

  elements.deleteChatButton.addEventListener("click", async () => {
    try {
      await deleteCurrentConversation();
      setStatus("已删除");
    } catch (error) {
      showBanner(error.message);
    }
  });

  elements.conversationList.addEventListener("click", async (event) => {
    const button = event.target.closest(".conversation-item");
    if (!button) {
      return;
    }

    try {
      await openConversation(button.dataset.id);
      setStatus("已切换会话");
      showBanner("", false);
    } catch (error) {
      showBanner(error.message);
    }
  });

  elements.composerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await sendMessage();
    } catch (error) {
      showBanner(error.message);
    }
  });

  elements.messageInput.addEventListener("input", autoResizeTextarea);
  elements.messageInput.addEventListener("keydown", async (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      await sendMessage();
    }
  });

  elements.modelInput.addEventListener("input", () => {
    localStorage.setItem(MODEL_STORAGE_KEY, currentModel());
    updateModelChip();
    refreshHeader();
  });

  elements.modelInput.addEventListener("change", () => {
    setStatus(`模型已切换为 ${currentModel()}`);
  });

  elements.messageList.addEventListener("click", (event) => {
    const promptButton = event.target.closest("[data-prompt]");
    if (!promptButton) {
      return;
    }

    elements.messageInput.value = promptButton.dataset.prompt;
    autoResizeTextarea();
    elements.messageInput.focus();
  });

  elements.sidebarToggle.addEventListener("click", () => {
    setSidebarOpen(true);
  });

  elements.sidebarScrim.addEventListener("click", () => {
    setSidebarOpen(false);
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 920) {
      setSidebarOpen(false);
    }
  });
}

async function init() {
  bindEvents();
  autoResizeTextarea();
  setStatus("加载中…");

  try {
    await loadMeta();
    await loadConversations();

    if (state.conversations[0]) {
      await openConversation(state.conversations[0].id);
    }

    setStatus("就绪");
    refreshHeader();
  } catch (error) {
    showBanner(error.message);
    setStatus("加载失败");
  }
}

init();
