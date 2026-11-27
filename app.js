import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";

const appShell = document.querySelector("#app-shell");
const authScreen = document.querySelector("#auth-screen");
const authForm = document.querySelector("#auth-form");
const authMessage = document.querySelector("#auth-message");
const authSubmit = document.querySelector("#auth-submit");
const authConfigWarning = document.querySelector("#auth-config-warning");
const authUsername = document.querySelector("#auth-username");
const usernameField = document.querySelector("#username-field");
const conversationList = document.querySelector("#conversation-list");
const messageList = document.querySelector("#message-list");
const messageArea = document.querySelector("#message-area");
const messageInput = document.querySelector("#message-input");
const fileInput = document.querySelector("#file-input");
const toast = document.querySelector("#toast");
const searchInput = document.querySelector("#search-input");
const userSearch = document.querySelector("#user-search");
const userSearchResults = document.querySelector("#user-search-results");
const messagesByChat = {};

let supabase;
let currentUser = null;
let conversations = [];
let activeChatId = null;
let authMode = "sign-in";
let toastTimer;
let searchTimer;
let dragDepth = 0;
let activeChannel = null;
let selectionVersion = 0;

document.querySelector("#day-label").textContent =
  `Today, ${new Intl.DateTimeFormat([], { month: "long", day: "numeric" }).format(new Date())}`;

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function initialsFor(name) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function showAuthMessage(message, isError = false) {
  authMessage.textContent = message;
  authMessage.classList.toggle("error", isError);
}

function reportError(action, error) {
  console.error(`${action} failed`, error);
  showToast(`${action}: ${error.message || "Please try again."}`);
}

function setAuthMode(mode) {
  authMode = mode;
  const creatingAccount = mode === "sign-up";
  usernameField.hidden = !creatingAccount;
  authUsername.required = creatingAccount;
  authUsername.autocomplete = creatingAccount ? "username" : "off";
  document.querySelector("#auth-title").textContent = creatingAccount ? "Create your account" : "Welcome back";
  document.querySelector("#auth-subtitle").textContent = creatingAccount
    ? "Choose a username so people can find you."
    : "Sign in to pick up where you left off.";
  authSubmit.textContent = creatingAccount ? "Create account" : "Sign in";
  document.querySelectorAll(".auth-tab").forEach((tab) => {
    const active = tab.dataset.authMode === mode;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  document.querySelector("#auth-password").autocomplete = creatingAccount ? "new-password" : "current-password";
  showAuthMessage("");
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

function localTime(value) {
  return new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function activeConversation() {
  return conversations.find((conversation) => conversation.id === activeChatId);
}

function renderConversations(filter = "") {
  const query = filter.trim().toLowerCase();
  const visible = conversations.filter((conversation) => {
    const messageMatches = (messagesByChat[conversation.id] || []).some((message) =>
      `${message.text || ""} ${message.fileName || ""}`.toLowerCase().includes(query));
    const matchesQuery = !query ||
      conversation.name.toLowerCase().includes(query) ||
      conversation.handle.toLowerCase().includes(query) ||
      messageMatches;
    return matchesQuery;
  });

  conversationList.replaceChildren();
  document.querySelector("#all-count").textContent = String(conversations.length);
  visible.forEach((conversation) => {
    const button = document.createElement("button");
    button.className = `conversation${conversation.id === activeChatId ? " active" : ""}`;
    button.type = "button";
    button.setAttribute("aria-label", conversation.name);
    button.innerHTML = `
      <span class="avatar avatar-new">${escapeHTML(conversation.initials)}</span>
      <span class="conversation-copy">
        <span class="conversation-top"><span class="conversation-name">${escapeHTML(conversation.name)}</span><span class="conversation-time">${escapeHTML(conversation.time)}</span></span>
        <span class="conversation-bottom"><span class="conversation-preview">${escapeHTML(conversation.preview)}</span></span>
      </span>`;
    button.addEventListener("click", () => {
      void selectConversation(conversation.id).catch((error) => reportError("Open conversation", error));
    });
    conversationList.append(button);
  });

  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "conversation-empty";
    empty.textContent = query ? "No conversations match your search." : "Your conversations will appear here.";
    conversationList.append(empty);
  }
}

function renderMessages() {
  messageList.replaceChildren();
  const messages = activeChatId ? messagesByChat[activeChatId] || [] : [];
  if (!activeChatId) {
    messageList.innerHTML = '<div class="chat-empty"><span class="empty-mark">J</span><h2>Your messages start here</h2><p>Find someone by username to start a conversation.</p><button class="empty-start" type="button">＋ &nbsp; New message</button></div>';
    messageList.querySelector(".empty-start").addEventListener("click", openNewMessageDialog);
  } else if (!messages.length) {
    messageList.innerHTML = '<div class="chat-empty"><h2>Say hello</h2><p>Your messages with this person will show up here.</p></div>';
  }

  messages.forEach((message) => {
    const row = document.createElement("article");
    row.className = `message-row${message.own ? " own" : ""}`;
    const avatar = message.own ? "" : `<span class="avatar avatar-new">${escapeHTML(message.initials)}</span>`;
    const body = [
      message.text ? escapeHTML(message.text).replace(/\n/g, "<br>") : "",
      message.attachmentHTML || ""
    ].filter(Boolean).join("<br>");
    row.innerHTML = `${avatar}<div class="message-content"><div class="message-author">${escapeHTML(message.author)}<time>${escapeHTML(message.time)}</time></div><div class="bubble">${body}</div>${message.own ? '<div class="message-meta">✓✓ &nbsp; Sent</div>' : ""}</div>`;
    messageList.append(row);
  });
  messageArea.scrollTop = messageArea.scrollHeight;
}

function renderAttachment(fileName, fileType, fileSize, url) {
  const safeName = escapeHTML(fileName);
  const safeURL = escapeHTML(url);
  const type = fileType || "application/octet-stream";
  if (type.startsWith("image/")) {
    return `<a href="${safeURL}" target="_blank" rel="noopener" aria-label="Open ${safeName}"><img class="image-message" src="${safeURL}" alt="${safeName}"></a>`;
  }
  if (type.startsWith("audio/")) {
    return `<div class="media-player"><audio controls preload="metadata" src="${safeURL}"></audio><div class="file-info"><strong>${safeName}</strong><small>${formatBytes(fileSize)}</small></div></div>`;
  }
  if (type.startsWith("video/")) {
    return `<div class="media-player"><video controls preload="metadata" src="${safeURL}" style="display:block;max-width:100%;max-height:260px;border-radius:8px"></video><div class="file-info"><strong>${safeName}</strong><small>${formatBytes(fileSize)}</small></div></div>`;
  }
  const extension = fileName.includes(".") ? fileName.split(".").pop().slice(0, 4).toUpperCase() : "FILE";
  return `<div class="file-card"><span class="file-icon">${escapeHTML(extension)}</span><span class="file-info"><strong>${safeName}</strong><small>${formatBytes(fileSize)} · ${escapeHTML(type)}</small></span><a class="file-download" href="${safeURL}" download="${safeName}" aria-label="Download ${safeName}">↓</a></div>`;
}

async function loadMessages(conversationId) {
  const { data, error } = await supabase
    .from("messages")
    .select("id,conversation_id,sender_id,content,created_at,attachment_path,attachment_name,attachment_type,attachment_size")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) throw error;
  if (!data.length) {
    messagesByChat[conversationId] = [];
    if (conversationId === activeChatId) renderMessages();
    return;
  }

  const senderIds = [...new Set(data.map((message) => message.sender_id))];
  const { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .in("id", senderIds);
  if (profilesError) throw profilesError;
  const profilesById = Object.fromEntries(profiles.map((profile) => [profile.id, profile]));

  const messages = [];
  for (const row of data) {
    let attachmentHTML = "";
    if (row.attachment_path) {
      const { data: signedFile, error: fileError } = await supabase
        .storage.from("chat-files")
        .createSignedUrl(row.attachment_path, 3600);
      if (fileError) {
        reportError(`Open ${row.attachment_name}`, fileError);
        attachmentHTML = `<span class="attachment-unavailable">${escapeHTML(row.attachment_name)} (unavailable)</span>`;
      } else {
        attachmentHTML = renderAttachment(
          row.attachment_name,
          row.attachment_type,
          row.attachment_size,
          signedFile.signedUrl
        );
      }
    }

    const sender = profilesById[row.sender_id];
    const authorName = row.sender_id === currentUser.id
      ? "You"
      : sender?.display_name || sender?.username || "Unknown user";
    messages.push({
      id: row.id,
      author: authorName,
      initials: initialsFor(authorName),
      own: row.sender_id === currentUser.id,
      time: localTime(row.created_at),
      text: row.content,
      fileName: row.attachment_name,
      attachmentHTML
    });
  }

  messagesByChat[conversationId] = messages;
  if (conversationId === activeChatId) renderMessages();
}

async function loadConversations() {
  if (!currentUser) return;
  const { data: memberships, error: membershipError } = await supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", currentUser.id);
  if (membershipError) throw membershipError;

  const conversationIds = memberships.map((membership) => membership.conversation_id);
  if (!conversationIds.length) {
    conversations = [];
    renderConversations(searchInput.value);
    return;
  }

  const [conversationResult, memberResult, messageResult] = await Promise.all([
    supabase.from("conversations").select("id,created_at").in("id", conversationIds),
    supabase.from("conversation_members")
      .select("conversation_id,user_id,profiles(id,username,display_name)")
      .in("conversation_id", conversationIds),
    supabase.from("messages")
      .select("id,conversation_id,sender_id,content,created_at,attachment_name")
      .in("conversation_id", conversationIds)
      .order("created_at", { ascending: false })
      .limit(1000)
  ]);
  if (conversationResult.error) throw conversationResult.error;
  if (memberResult.error) throw memberResult.error;
  if (messageResult.error) throw messageResult.error;

  const membersByConversation = new Map();
  memberResult.data.forEach((member) => {
    const members = membersByConversation.get(member.conversation_id) || [];
    members.push(member);
    membersByConversation.set(member.conversation_id, members);
  });
  const latestMessageByConversation = new Map();
  messageResult.data.forEach((message) => {
    if (!latestMessageByConversation.has(message.conversation_id)) {
      latestMessageByConversation.set(message.conversation_id, message);
    }
  });

  conversations = conversationResult.data.map((conversation) => {
    const peer = (membersByConversation.get(conversation.id) || [])
      .find((member) => member.user_id !== currentUser.id)?.profiles;
    const name = peer?.display_name || peer?.username || "Unknown user";
    const latestMessage = latestMessageByConversation.get(conversation.id);
    const preview = latestMessage
      ? latestMessage.content || `Shared ${latestMessage.attachment_name || "a file"}`
      : "Start a conversation";
    return {
      id: conversation.id,
      name,
      handle: peer?.username ? `@${peer.username}` : "",
      initials: initialsFor(name),
      time: latestMessage ? localTime(latestMessage.created_at) : "",
      preview,
      presence: peer?.username ? `@${peer.username}` : "Conversation",
      profileId: peer?.id
    };
  }).sort((left, right) => {
    const leftMessage = latestMessageByConversation.get(left.id);
    const rightMessage = latestMessageByConversation.get(right.id);
    return new Date(rightMessage?.created_at || 0) - new Date(leftMessage?.created_at || 0);
  });

  renderConversations(searchInput.value);
}

async function subscribeToConversation(conversationId) {
  if (activeChannel) {
    const oldChannel = activeChannel;
    activeChannel = null;
    await supabase.removeChannel(oldChannel);
  }
  activeChannel = supabase
    .channel(`messages:${conversationId}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "messages",
      filter: `conversation_id=eq.${conversationId}`
    }, () => {
      void Promise.all([loadMessages(conversationId), loadConversations()])
        .catch((error) => reportError("Refresh conversation", error));
    })
    .subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        showToast("Live updates disconnected. Check your connection.");
      }
    });
}

async function selectConversation(conversationId) {
  const conversation = conversations.find((item) => item.id === conversationId);
  if (!conversation) return;
  const version = ++selectionVersion;
  activeChatId = conversationId;
  document.querySelector(".chat-panel").classList.remove("empty-chat");
  document.querySelector("#chat-title").textContent = conversation.name;
  document.querySelector("#chat-presence").textContent = conversation.presence;
  document.querySelector("#header-avatar").innerHTML =
    `<div class="avatar avatar-new">${escapeHTML(conversation.initials)}</div>`;
  document.querySelector("#details-profile").innerHTML =
    `<div class="detail-avatar avatar-new">${escapeHTML(conversation.initials)}</div>`;
  document.querySelector("#details-name").textContent = conversation.name;
  document.querySelector("#details-handle").textContent = conversation.handle;
  messageInput.placeholder = `Message ${conversation.name.split(" ")[0]}...`;
  renderConversations(searchInput.value);
  renderMessages();

  await subscribeToConversation(conversationId);
  await loadMessages(conversationId);
  if (version === selectionVersion) appShell.classList.add("mobile-chat");
}

async function applySession(session) {
  if (!session?.user) {
    if (activeChannel) {
      const oldChannel = activeChannel;
      activeChannel = null;
      await supabase.removeChannel(oldChannel);
    }
    Object.keys(messagesByChat).forEach((conversationId) => delete messagesByChat[conversationId]);
    currentUser = null;
    conversations = [];
    activeChatId = null;
    authScreen.hidden = false;
    appShell.hidden = true;
    renderConversations();
    renderMessages();
    return;
  }

  currentUser = session.user;
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .eq("id", currentUser.id)
    .single();
  if (error) {
    showAuthMessage(`Couldn't load your profile: ${error.message}`, true);
    throw error;
  }
  authScreen.hidden = true;
  appShell.hidden = false;
  document.querySelector("#signout-button").textContent = initialsFor(profile.display_name || profile.username).slice(0, 2);
  document.querySelector("#signout-button").setAttribute("aria-label", `Sign out ${profile.username}`);
  document.querySelector("#signout-button").title = `Signed in as @${profile.username}. Click to sign out.`;
  document.querySelector(".sidebar-footer strong").textContent = `@${profile.username}`;
  document.querySelector(".sidebar-footer small").textContent = profile.display_name || profile.username;
  await loadConversations();
  if (!conversations.some((conversation) => conversation.id === activeChatId)) {
    activeChatId = null;
    document.querySelector(".chat-panel").classList.add("empty-chat");
    document.querySelector("#chat-title").textContent = "Your messages";
    document.querySelector("#chat-presence").textContent = "Find someone by username to start chatting";
    document.querySelector("#header-avatar").innerHTML = '<div class="avatar avatar-new">J</div>';
    document.querySelector("#details-profile").innerHTML = '<div class="detail-avatar avatar-new">J</div>';
    document.querySelector("#details-name").textContent = "No conversation selected";
    document.querySelector("#details-handle").textContent = "Choose or start a conversation";
    renderMessages();
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!supabase) {
    showAuthMessage("Add your Supabase project URL and public anon key to supabase-config.js.", true);
    return;
  }

  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  const username = authUsername.value.trim().toLowerCase();
  authSubmit.disabled = true;
  showAuthMessage(authMode === "sign-up" ? "Creating your account..." : "Signing in...");

  try {
    if (authMode === "sign-up") {
      if (!/^[a-z0-9_]{3,24}$/.test(username)) {
        showAuthMessage("Username must be 3–24 letters, numbers, or underscores.", true);
        return;
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { username, display_name: username },
          emailRedirectTo: window.location.href.split("#")[0]
        }
      });
      if (error) throw error;
      if (!data.session) {
        showAuthMessage("Check your email for a confirmation link, then sign in.");
      } else {
        showAuthMessage("Account created.");
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      showAuthMessage("Signed in.");
    }
  } catch (error) {
    showAuthMessage(error.message || "Authentication failed. Please try again.", true);
  } finally {
    authSubmit.disabled = false;
  }
}

async function searchUsers() {
  const query = userSearch.value.trim().replace(/^@/, "").toLowerCase();
  userSearchResults.replaceChildren();
  if (query.length < 2) {
    userSearchResults.textContent = "Type at least 2 letters to find people.";
    return;
  }
  if (!/^[a-z0-9_]{2,24}$/.test(query)) {
    userSearchResults.textContent = "Use letters, numbers, and underscores.";
    return;
  }

  userSearchResults.textContent = "Searching...";
  const { data, error } = await supabase
    .from("profiles")
    .select("id,username,display_name")
    .ilike("username", `${query}%`)
    .neq("id", currentUser.id)
    .limit(10);
  if (error) {
    reportError("Search users", error);
    userSearchResults.textContent = "Couldn't search users. Try again.";
    return;
  }
  if (!data.length) {
    userSearchResults.textContent = "No users found.";
    return;
  }

  userSearchResults.replaceChildren();
  data.forEach((profile) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "user-search-result";
    button.innerHTML = `<span class="avatar avatar-new">${escapeHTML(initialsFor(profile.display_name || profile.username))}</span><span><strong>${escapeHTML(profile.display_name || profile.username)}</strong><small>@${escapeHTML(profile.username)}</small></span><span class="user-result-arrow">→</span>`;
    button.addEventListener("click", () => {
      void startConversation(profile).catch((error) => reportError("Start conversation", error));
    });
    userSearchResults.append(button);
  });
}

async function startConversation(profile) {
  const { data: conversationId, error } = await supabase.rpc(
    "get_or_create_direct_conversation",
    { other_user_id: profile.id }
  );
  if (error) throw error;
  document.querySelector("#new-message-dialog").close();
  userSearch.value = "";
  userSearchResults.replaceChildren();
  await loadConversations();
  await selectConversation(conversationId);
}

async function sendText() {
  const content = messageInput.value.trim();
  if (!content || !activeChatId || !currentUser) return;
  const conversationId = activeChatId;
  const sendButton = document.querySelector("#send-button");
  sendButton.disabled = true;
  const { error } = await supabase.from("messages").insert({
    conversation_id: conversationId,
    sender_id: currentUser.id,
    content
  });
  sendButton.disabled = false;
  if (error) {
    reportError("Send message", error);
    return;
  }
  if (conversationId === activeChatId) {
    messageInput.value = "";
    resizeInput();
  }
  await Promise.all([loadMessages(conversationId), loadConversations()]);
}

function safeFileName(name) {
  return name.replace(/[\\/:*?"<>|]/g, "_").slice(0, 180) || "attachment";
}

async function sendFiles(fileList) {
  const files = Array.from(fileList);
  if (!files.length || !activeChatId || !currentUser) return;
  const conversationId = activeChatId;

  for (const file of files) {
    const storagePath = `${conversationId}/${currentUser.id}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
    const { error: uploadError } = await supabase.storage
      .from("chat-files")
      .upload(storagePath, file, {
        contentType: file.type || "application/octet-stream",
        upsert: false
      });
    if (uploadError) {
      reportError(`Upload ${file.name}`, uploadError);
      continue;
    }

    const { error: messageError } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: currentUser.id,
      content: "",
      attachment_path: storagePath,
      attachment_name: file.name,
      attachment_type: file.type || "application/octet-stream",
      attachment_size: file.size
    });
    if (messageError) {
      const { error: cleanupError } = await supabase.storage.from("chat-files").remove([storagePath]);
      reportError(`Save ${file.name}`, messageError);
      if (cleanupError) reportError(`Clean up ${file.name}`, cleanupError);
    }
  }

  await Promise.all([loadMessages(conversationId), loadConversations()]);
  showToast(files.length === 1 ? "File shared in this chat" : `${files.length} files shared in this chat`);
}

function resizeInput() {
  messageInput.style.height = "auto";
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
}

function openNewMessageDialog() {
  userSearch.value = "";
  userSearchResults.textContent = "Type at least 2 letters to find people.";
  document.querySelector("#new-message-dialog").showModal();
  userSearch.focus();
}

document.querySelectorAll(".auth-tab").forEach((tab) => {
  tab.addEventListener("click", () => setAuthMode(tab.dataset.authMode));
});
authForm.addEventListener("submit", (event) => {
  void handleAuthSubmit(event);
});
document.querySelector("#send-button").addEventListener("click", () => {
  void sendText().catch((error) => reportError("Send message", error));
});
messageInput.addEventListener("input", resizeInput);
messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    void sendText().catch((error) => reportError("Send message", error));
  }
});
document.querySelector("#attach-button").addEventListener("click", () => {
  if (!activeChatId) {
    showToast("Open a conversation before sharing files.");
    return;
  }
  fileInput.click();
});
fileInput.addEventListener("change", () => {
  void sendFiles(fileInput.files).catch((error) => reportError("Share files", error));
  fileInput.value = "";
});
searchInput.addEventListener("input", () => renderConversations(searchInput.value));
userSearch.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void searchUsers().catch((error) => reportError("Search users", error));
  }, 250);
});
document.querySelector(".mobile-back").addEventListener("click", () => appShell.classList.remove("mobile-chat"));
document.querySelector(".details-close").addEventListener("click", () => document.querySelector(".details-panel").classList.toggle("collapsed"));
document.querySelector(".emoji-button").addEventListener("click", () => {
  messageInput.value += " ✨";
  messageInput.focus();
  resizeInput();
});
document.querySelector(".new-message").addEventListener("click", openNewMessageDialog);
document.querySelector("#cancel-new-message").addEventListener("click", () => {
  document.querySelector("#new-message-dialog").close();
});
document.querySelector("#signout-button").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) reportError("Sign out", error);
});
document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((item) => {
    item.classList.toggle("active", item === tab);
    item.setAttribute("aria-selected", String(item === tab));
  });
  renderConversations(searchInput.value);
}));
document.querySelectorAll(".details-section-title button").forEach((button) => {
  button.addEventListener("click", () => showToast("Shared items will appear here as you chat."));
});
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
  void sendFiles(event.dataTransfer.files).catch((error) => reportError("Share files", error));
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
  if (event.key === "Escape" && !document.querySelector("#new-message-dialog").open) {
    appShell.classList.remove("mobile-chat");
    searchInput.value = "";
    renderConversations();
  }
});

const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("YOUR_PROJECT_ID") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");

if (isConfigured) {
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => {
      void applySession(session).catch((error) => reportError("Load account", error));
    }, 0);
  });
  const { data: sessionData, error } = await supabase.auth.getSession();
  if (error) {
    showAuthMessage(error.message, true);
  } else if (sessionData.session) {
    await applySession(sessionData.session);
  }
} else {
  authConfigWarning.hidden = false;
  authSubmit.disabled = true;
  showAuthMessage("Supabase isn't configured yet.", true);
}

renderConversations();
renderMessages();
