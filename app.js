const conversations = [];

const appShell = document.querySelector(".app-shell");
const conversationList = document.querySelector("#conversation-list");
const messageList = document.querySelector("#message-list");
const messageArea = document.querySelector("#message-area");
const messageInput = document.querySelector("#message-input");
const fileInput = document.querySelector("#file-input");
const toast = document.querySelector("#toast");
const typingIndicator = document.querySelector("#typing-indicator");
const searchInput = document.querySelector("#search-input");
const messagesByChat = {};
let activeChatId = null;
let activeFilter = "all";
let toastTimer;
let dragDepth = 0;
document.querySelector("#day-label").textContent =
  `Today, ${new Intl.DateTimeFormat([], { month: "long", day: "numeric" }).format(new Date())}`;

function activeConversation() {
  return conversations.find((conversation) => conversation.id === activeChatId);
}

function renderConversations(filter = "") {
  const query = filter.trim().toLowerCase();
  const visible = conversations.filter((conversation) => {
    const messageMatches = (messagesByChat[conversation.id] || []).some((message) => message.text && message.text.toLowerCase().includes(query));
    const matchesQuery = !query || conversation.name.toLowerCase().includes(query) || messageMatches;
    const matchesFilter = activeFilter === "all" ||
      (activeFilter === "unread" && conversation.unread > 0) ||
      (activeFilter === "groups" && conversation.group);
    return matchesQuery && matchesFilter;
  });

  conversationList.replaceChildren();
  document.querySelector("#all-count").textContent = String(conversations.length);
  visible.forEach((conversation) => {
    const button = document.createElement("button");
    button.className = `conversation${conversation.id === activeChatId ? " active" : ""}`;
    button.type = "button";
    button.setAttribute("aria-label", `${conversation.name}${conversation.unread ? `, ${conversation.unread} unread` : ""}`);
    button.innerHTML = `
      <span class="avatar avatar-${conversation.avatar}">${escapeHTML(conversation.initials)}</span>
      <span class="conversation-copy">
        <span class="conversation-top"><span class="conversation-name">${escapeHTML(conversation.name)}</span><span class="conversation-time">${escapeHTML(conversation.time)}</span></span>
        <span class="conversation-bottom"><span class="conversation-preview">${escapeHTML(conversation.preview)}</span>${conversation.unread ? `<span class="unread-count">${conversation.unread}</span>` : ""}</span>
      </span>`;
    button.addEventListener("click", () => selectConversation(conversation.id));
    conversationList.append(button);
  });
  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "conversation-empty";
    empty.textContent = query ? "No conversations match your search." :
      activeFilter === "unread" ? "You're all caught up." :
      activeFilter === "groups" ? "No group conversations yet." : "Your conversations will appear here.";
    conversationList.append(empty);
  }
}

function selectConversation(id) {
  activeChatId = id;
  const conversation = activeConversation();
  if (!conversation) return;
  if (!messagesByChat[id]) messagesByChat[id] = [];
  conversation.unread = 0;
  document.querySelector(".chat-panel").classList.remove("empty-chat");
  document.querySelector("#chat-title").textContent = conversation.name;
  document.querySelector("#chat-presence").innerHTML = `<span class="online-dot"></span> ${escapeHTML(conversation.presence)}`;
  document.querySelector("#header-avatar").innerHTML = `<div class="avatar avatar-${conversation.avatar}">${escapeHTML(conversation.initials)}</div>`;
  document.querySelector("#details-profile").innerHTML = `<div class="detail-avatar avatar-${conversation.avatar}">${escapeHTML(conversation.initials)}</div>`;
  document.querySelector("#details-name").textContent = conversation.name;
  document.querySelector("#details-handle").textContent = conversation.handle;
  messageInput.placeholder = `Message ${conversation.name.split(" ")[0]}...`;
  renderConversations(searchInput.value);
  renderMessages();
  appShell.classList.add("mobile-chat");
}

function startConversation(name) {
  const cleanName = name.trim();
  if (!cleanName) return;
  const existing = conversations.find((conversation) => conversation.name.toLowerCase() === cleanName.toLowerCase());
  if (existing) {
    selectConversation(existing.id);
    return;
  }
  const id = `chat-${Date.now()}`;
  const initials = cleanName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  conversations.unshift({
    id, name: cleanName, initials, avatar: "new", time: "now",
    preview: "Start a conversation", presence: "New conversation", handle: ""
  });
  messagesByChat[id] = [];
  selectConversation(id);
}

function renderMessages() {
  messageList.replaceChildren();
  const messages = activeChatId ? messagesByChat[activeChatId] || [] : [];
  if (!activeChatId) {
    messageList.innerHTML = '<div class="chat-empty"><span class="empty-mark">J</span><h2>Your messages start here</h2><p>Start a conversation to share messages and files.</p><button class="empty-start" type="button">＋ &nbsp; New message</button></div>';
    messageList.querySelector(".empty-start").addEventListener("click", openNewMessageDialog);
  }
  messages.forEach((message) => {
    const row = document.createElement("article");
    row.className = `message-row${message.own ? " own" : ""}`;
    const avatar = message.own ? "" : `<span class="avatar avatar-${message.avatar || "maya"}">${escapeHTML((message.avatar || "maya").slice(0, 1).toUpperCase())}</span>`;
    const body = message.html || escapeHTML(message.text || "").replace(/\n/g, "<br>");
    row.innerHTML = `${avatar}<div class="message-content"><div class="message-author">${escapeHTML(message.author)}<time>${escapeHTML(message.time)}</time></div><div class="bubble">${body}${message.reaction ? `<span class="message-reaction">${escapeHTML(message.reaction)}</span>` : ""}</div>${message.own ? '<div class="message-meta">✓✓ &nbsp; Delivered</div>' : ""}</div>`;
    messageList.append(row);
  });
  messageArea.scrollTop = messageArea.scrollHeight;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function localTime() {
  return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(new Date());
}

function sendText() {
  if (!activeChatId) {
    showToast("Start a conversation before sending a message");
    return;
  }
  const text = messageInput.value.trim();
  if (!text) return;
  messagesByChat[activeChatId].push({ author: "You", own: true, time: localTime(), text });
  messageInput.value = "";
  resizeInput();
  updateConversationPreview(text);
  renderMessages();
}

function updateConversationPreview(preview) {
  const conversation = activeConversation();
  conversation.preview = preview;
  conversation.time = "now";
  renderConversations(searchInput.value);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = bytes / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${units[unitIndex]}`;
}

function fileHTML(file) {
  const url = URL.createObjectURL(file);
  const type = file.type || "";
  if (type.startsWith("image/")) {
    return `<a href="${url}" target="_blank" rel="noopener" aria-label="Open ${escapeHTML(file.name)}"><img class="image-message" src="${url}" alt="${escapeHTML(file.name)}"></a>`;
  }
  if (type.startsWith("audio/")) {
    return `<div class="media-player"><audio controls preload="metadata" src="${url}"></audio><div class="file-info"><strong>${escapeHTML(file.name)}</strong><small>${formatBytes(file.size)}</small></div></div>`;
  }
  if (type.startsWith("video/")) {
    return `<div class="media-player"><video controls preload="metadata" src="${url}" style="display:block;max-width:100%;max-height:260px;border-radius:8px"></video><div class="file-info"><strong>${escapeHTML(file.name)}</strong><small>${formatBytes(file.size)}</small></div></div>`;
  }
  const extension = file.name.includes(".") ? file.name.split(".").pop().slice(0, 4).toUpperCase() : "FILE";
  return `<div class="file-card"><span class="file-icon">${escapeHTML(extension)}</span><span class="file-info"><strong>${escapeHTML(file.name)}</strong><small>${formatBytes(file.size)}${type ? ` · ${escapeHTML(type)}` : ""}</small></span><a class="file-download" href="${url}" download="${escapeHTML(file.name)}" aria-label="Download ${escapeHTML(file.name)}">↓</a></div>`;
}

function sendFiles(fileList) {
  const files = Array.from(fileList);
  if (!files.length) return;
  if (!activeChatId) {
    showToast("Start a conversation before sharing files");
    return;
  }
  files.forEach((file) => {
    messagesByChat[activeChatId].push({
      author: "You", own: true, time: localTime(),
      html: fileHTML(file), text: `Shared ${file.name}`
    });
  });
  const label = files.length === 1 ? `Shared ${files[0].name}` : `Shared ${files.length} files`;
  updateConversationPreview(`📎 ${label}`);
  renderMessages();
  showToast(files.length === 1 ? "File shared in this chat" : `${files.length} files shared in this chat`);
}

function resizeInput() {
  messageInput.style.height = "auto";
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
}

document.querySelector("#send-button").addEventListener("click", sendText);
messageInput.addEventListener("input", resizeInput);
messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    sendText();
  }
});
document.querySelector("#attach-button").addEventListener("click", () => {
  if (!activeChatId) {
    showToast("Start a conversation before sharing files");
    return;
  }
  fileInput.click();
});
fileInput.addEventListener("change", () => {
  sendFiles(fileInput.files);
  fileInput.value = "";
});
searchInput.addEventListener("input", () => renderConversations(searchInput.value));
document.querySelector(".mobile-back").addEventListener("click", () => appShell.classList.remove("mobile-chat"));
document.querySelector(".details-close").addEventListener("click", () => document.querySelector(".details-panel").classList.toggle("collapsed"));
document.querySelector(".emoji-button").addEventListener("click", () => {
  messageInput.value += " ✨";
  messageInput.focus();
  resizeInput();
});
function openNewMessageDialog() {
  const dialog = document.querySelector("#new-message-dialog");
  dialog.showModal();
  dialog.querySelector("input").focus();
}

document.querySelector(".new-message").addEventListener("click", openNewMessageDialog);
document.querySelector("#new-message-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const nameInput = document.querySelector("#new-message-name");
  startConversation(nameInput.value);
  nameInput.value = "";
  document.querySelector("#new-message-dialog").close();
});
document.querySelector("#cancel-new-message").addEventListener("click", () => {
  document.querySelector("#new-message-dialog").close();
});
document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
  activeFilter = tab.textContent.trim().startsWith("Unread") ? "unread" :
    tab.textContent.trim().startsWith("Groups") ? "groups" : "all";
  document.querySelectorAll(".tab").forEach((item) => {
    item.classList.toggle("active", item === tab);
    item.setAttribute("aria-selected", item === tab ? "true" : "false");
  });
  renderConversations(searchInput.value);
}));
document.querySelectorAll(".details-section-title button").forEach((button) => button.addEventListener("click", () => showToast("You're all caught up on shared files")));

messageArea.addEventListener("dragenter", (event) => {
  event.preventDefault();
  dragDepth += 1;
  document.querySelector("#drop-overlay").classList.add("visible");
});
messageArea.addEventListener("dragover", (event) => event.preventDefault());
messageArea.addEventListener("dragleave", (event) => {
  event.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.querySelector("#drop-overlay").classList.remove("visible");
});
messageArea.addEventListener("drop", (event) => {
  event.preventDefault();
  dragDepth = 0;
  document.querySelector("#drop-overlay").classList.remove("visible");
  sendFiles(event.dataTransfer.files);
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
  if (event.key === "Escape") {
    appShell.classList.remove("mobile-chat");
    searchInput.value = "";
    renderConversations();
  }
});

renderConversations();
document.querySelector(".chat-panel").classList.add("empty-chat");
document.querySelector("#header-avatar").innerHTML = '<div class="avatar avatar-new">J</div>';
document.querySelector("#details-name").textContent = "No conversation selected";
document.querySelector("#details-handle").textContent = "Choose or start a conversation";
renderMessages();
