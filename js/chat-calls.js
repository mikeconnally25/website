let currentUser = null;
let slotRequests = [];
let mySlotRequests = [];
let slotCatalog = [];
let acceptingRequests = false;
let affiliatesOnly = false;
let subscribersOnly = false;
let slotRequestLimit = null;
let pickedRequestId = null;
let pickRolling = false;
let pollTimer = null;
const pendingRemovals = new Set();

function setAdminStatus(message, type = "") {
  const status = document.getElementById("chat-calls-admin-status");
  if (!status) return;
  status.textContent = message || "";
  status.classList.toggle("is-hidden", !message);
  status.classList.toggle("is-error", type === "error");
  status.classList.toggle("is-success", type === "success");
}

function setRequestStatus(message, type = "") {
  const status = document.getElementById("slot-request-status");
  if (!status) return;
  status.textContent = message || "";
  status.classList.toggle("is-hidden", !message);
  status.classList.toggle("is-error", type === "error");
  status.classList.toggle("is-success", type === "success");
}

function isAdmin() {
  return Boolean(currentUser?.isAdmin);
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function slotInitials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

function avatarColor(seed) {
  const text = String(seed || "slot");
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  const hue = hash % 360;
  return `linear-gradient(145deg, hsl(${hue} 42% 28%), hsl(${(hue + 40) % 360} 48% 18%))`;
}

function normalizeThumbnail(url) {
  const value = String(url || "").trim();
  if (!value) return null;
  const normalized = value.startsWith("//") ? `https:${value}` : value;
  const base = normalized.split("?")[0];
  return `${base}?w=150&h=200&fit=min&auto=format`;
}

function createThumb(slotName, thumbnailUrl) {
  const thumb = document.createElement("div");
  thumb.className = "slot-request-thumb";
  const url = normalizeThumbnail(thumbnailUrl);
  if (url) {
    const image = document.createElement("img");
    image.className = "slot-request-thumb-image";
    image.src = url;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => {
      image.remove();
      thumb.textContent = slotInitials(slotName);
      thumb.classList.add("is-fallback");
      thumb.style.background = avatarColor(slotName);
    });
    thumb.append(image);
  } else {
    thumb.textContent = slotInitials(slotName);
    thumb.classList.add("is-fallback");
    thumb.style.background = avatarColor(slotName);
  }
  return thumb;
}

function updateAccessNote() {
  const note = document.getElementById("slot-request-access-note");
  if (!note) return;
  const parts = [];
  if (affiliatesOnly) parts.push("AFF only");
  if (subscribersOnly) parts.push("SUB only");
  note.textContent = parts.length
    ? `Open to ${parts.join(" · ")} while requests are on.`
    : "";
  note.classList.toggle("is-hidden", !parts.length);
}

function updateToggleLabels() {
  const openLabel = document.getElementById("slot-requests-toggle-status");
  const openToggle = document.getElementById("slot-requests-toggle");
  if (openLabel) {
    openLabel.textContent = acceptingRequests
      ? "Chat Calls are open — Kick !r / !s accepted"
      : "Chat Calls are closed";
  }
  if (openToggle) openToggle.checked = acceptingRequests;

  const affLabel = document.getElementById("slot-requests-aff-status");
  const affToggle = document.getElementById("slot-requests-aff-toggle");
  if (affLabel) {
    affLabel.textContent = affiliatesOnly
      ? "Only affiliates can request"
      : "Affiliate restriction off";
  }
  if (affToggle) affToggle.checked = affiliatesOnly;

  const subLabel = document.getElementById("slot-requests-sub-status");
  const subToggle = document.getElementById("slot-requests-sub-toggle");
  if (subLabel) {
    subLabel.textContent = subscribersOnly
      ? "Only Kick subscribers can request"
      : "Subscriber restriction off";
  }
  if (subToggle) subToggle.checked = subscribersOnly;

  const panelStatus = document.getElementById("requests-panel-status");
  if (panelStatus) {
    panelStatus.textContent = acceptingRequests ? "Requests open" : "Requests closed";
    panelStatus.classList.toggle("requests-hub-status--open", acceptingRequests);
    panelStatus.classList.toggle("requests-hub-status--closed", !acceptingRequests);
  }

  updateAccessNote();
}

function updateRequestPanels() {
  const closed = document.getElementById("slot-request-closed");
  const guest = document.getElementById("slot-request-guest");
  const form = document.getElementById("slot-request-panel");
  const admin = document.getElementById("chat-calls-admin-panel");

  admin?.classList.toggle("is-hidden", !isAdmin());

  if (!acceptingRequests) {
    closed?.classList.remove("is-hidden");
    guest?.classList.add("is-hidden");
    form?.classList.add("is-hidden");
  } else if (!currentUser) {
    closed?.classList.add("is-hidden");
    guest?.classList.remove("is-hidden");
    form?.classList.add("is-hidden");
  } else {
    closed?.classList.add("is-hidden");
    guest?.classList.add("is-hidden");
    form?.classList.remove("is-hidden");
  }

  const limitNote = document.getElementById("slot-request-limit-note");
  if (limitNote) {
    const mine = mySlotRequests.length;
    const hasLimit =
      Number.isFinite(Number(slotRequestLimit)) && Number(slotRequestLimit) > 0;
    if (mine > 0) {
      limitNote.textContent = hasLimit
        ? `You have ${mine} of ${slotRequestLimit} requests in the queue.`
        : `You have ${mine} request${mine === 1 ? "" : "s"} in the queue. Request as many as you want.`;
      limitNote.classList.remove("is-hidden");
    } else if (!hasLimit && acceptingRequests && currentUser) {
      limitNote.textContent = "Request as many slots as you want.";
      limitNote.classList.remove("is-hidden");
    } else {
      limitNote.classList.add("is-hidden");
    }
  }
}

function renderCatalogSelect(selectedSlug = "") {
  const select = document.getElementById("slot-request-select");
  if (!select) return;
  const current = selectedSlug || select.value || "";
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = slotCatalog.length
    ? "Choose a slot..."
    : "Slot list unavailable";
  select.append(placeholder);

  const sorted = [...slotCatalog].sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""))
  );
  for (const slot of sorted) {
    const option = document.createElement("option");
    option.value = slot.slug;
    option.textContent = slot.provider
      ? `${slot.name} · ${slot.provider}`
      : slot.name;
    select.append(option);
  }
  if (current) select.value = current;
}

function renderRequests(requests) {
  const list = document.getElementById("slot-requests-list");
  const empty = document.getElementById("slot-requests-empty");
  const count = document.getElementById("slot-requests-count");
  const pickButton = document.getElementById("slot-requests-pick");
  const pickPool = document.getElementById("chat-calls-pick-pool");
  if (!list || !empty) return;

  const total = requests.length;
  empty.classList.toggle("is-hidden", total > 0);
  list.classList.toggle("is-hidden", total === 0);
  list.replaceChildren();

  if (count) {
    count.textContent = total === 1 ? "1 request" : `${total} requests`;
  }
  if (pickPool) {
    pickPool.textContent =
      total === 0 ? "Need requests" : total === 1 ? "1 in pool" : `${total} in pool`;
  }
  if (pickButton) pickButton.disabled = pickRolling || total === 0;

  if (!total || !requests.some((request) => request.id === pickedRequestId)) {
    pickedRequestId = null;
    document.getElementById("slot-requests-pick-result")?.classList.add("is-hidden");
  }

  if (!total) {
    empty.textContent = acceptingRequests
      ? "No requests yet. Viewers can type !r slot name in Kick chat."
      : isAdmin()
        ? "No requests in the queue. Open Chat Calls to start accepting them."
        : "Nothing in the queue yet. Check back when Chat Calls are open.";
  }

  for (const request of requests) {
    const item = document.createElement("li");
    item.className = "slot-request-entry";
    item.dataset.requestId = request.id;
    if (request.id === pickedRequestId) item.classList.add("is-picked");

    const thumb = createThumb(request.slotName, request.thumbnailUrl);
    const info = document.createElement("div");
    info.className = "slot-request-info";

    const titleRow = document.createElement("div");
    titleRow.className = "slot-request-title-row";
    const slot = document.createElement("span");
    slot.className = "slot-request-slot";
    slot.textContent = request.slotName;
    titleRow.append(slot);

    if (request.provider) {
      const provider = document.createElement("span");
      provider.className = "slot-request-provider";
      provider.textContent = request.provider;
      titleRow.append(provider);
    }

    const user = document.createElement("span");
    user.className = "slot-request-user";
    user.textContent = `by ${request.username}`;
    info.append(titleRow, user);
    item.append(thumb, info);

    if (isAdmin()) {
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "slot-request-remove";
      removeBtn.setAttribute("aria-label", `Remove ${request.slotName} request`);
      removeBtn.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M9 3h6l1 2h5v2H3V5h5l1-2Zm1 6h2v9h-2V9Zm4 0h2v9h-2V9ZM6 9h2v9H6V9Z"/></svg>';
      removeBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void removeRequest(request.id, removeBtn);
      });
      item.append(removeBtn);
    }

    list.append(item);
  }
}

async function pickRandomRequest() {
  if (pickRolling || !slotRequests.length) return;

  const others = slotRequests.filter((request) => request.id !== pickedRequestId);
  const pool = others.length ? others : slotRequests;
  const winner = pool[Math.floor(Math.random() * pool.length)];
  const button = document.getElementById("slot-requests-pick");
  const result = document.getElementById("slot-requests-pick-result");
  const reduced = prefersReducedMotion();

  pickRolling = true;
  if (button) {
    button.disabled = true;
    button.textContent = "Picking…";
  }

  if (!reduced && slotRequests.length > 1) {
    const steps = Math.min(12, slotRequests.length * 2);
    for (let step = 0; step < steps; step += 1) {
      pickedRequestId = slotRequests[step % slotRequests.length].id;
      document.querySelectorAll(".slot-request-entry").forEach((row) => {
        row.classList.toggle("is-picked", row.dataset.requestId === pickedRequestId);
      });
      await wait(55 + step * 18);
    }
  }

  pickedRequestId = winner.id;
  renderRequests(slotRequests);

  const row = document.querySelector(
    `.slot-request-entry[data-request-id="${CSS.escape(winner.id)}"]`
  );
  row?.scrollIntoView({
    block: "nearest",
    behavior: reduced ? "auto" : "smooth",
  });

  if (result) {
    result.textContent = `${winner.slotName} · ${winner.username}`;
    result.classList.remove("is-hidden");
  }

  pickRolling = false;
  renderRequests(slotRequests);
  if (button) button.textContent = "Pick random";
}

async function loadCatalog() {
  try {
    const response = await fetch("/api/bonus-hunt/slots", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not load slot catalog.");
    }
    slotCatalog = data.slots || [];
    renderCatalogSelect();
    const count = document.getElementById("slot-catalog-count");
    if (count) {
      count.textContent = slotCatalog.length
        ? `${slotCatalog.length} playable slots loaded`
        : "Slot list empty — sync Allowed slots on Bonus Hunt.";
    }
  } catch (error) {
    const count = document.getElementById("slot-catalog-count");
    if (count) count.textContent = "Slot list unavailable";
    setRequestStatus(error.message || "Could not load slots.", "error");
  }
}

async function loadRequests() {
  try {
    const response = await fetch("/api/bonus-hunt/requests", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok) return;
    const data = await response.json();
    acceptingRequests = Boolean(data.acceptingRequests);
    affiliatesOnly = Boolean(data.affiliatesOnly);
    subscribersOnly = Boolean(data.subscribersOnly);
    slotRequestLimit =
      data.requestLimit == null ? null : Number(data.requestLimit) || null;
    let incoming = data.requests || [];
    if (pendingRemovals.size) {
      incoming = incoming.filter((entry) => !pendingRemovals.has(entry.id));
    }
    slotRequests = incoming;
    mySlotRequests = data.myRequests || (data.myRequest ? [data.myRequest] : []);
    renderRequests(slotRequests);
    updateToggleLabels();
    updateRequestPanels();

    if (isAdmin()) {
      renderKickStatus({
        kickChatSubscribed: Boolean(data.kickChatSubscribed),
        subscriptionError: data.kickChatSubscriptionError || null,
      });
    }
  } catch {
    // Keep last known state.
  }
}

function renderKickStatus({ kickChatSubscribed, subscriptionError }) {
  const status = document.getElementById("kick-chat-status");
  if (!status) return;
  if (subscriptionError) {
    status.textContent = subscriptionError;
    status.classList.add("is-error");
    status.classList.remove("is-success");
    return;
  }
  if (kickChatSubscribed) {
    status.textContent = "Kick chat is subscribed — !r / !s will land in this queue.";
    status.classList.add("is-success");
    status.classList.remove("is-error");
  } else {
    status.textContent = "Kick chat is not subscribed yet. Enable !s in chat.";
    status.classList.remove("is-success", "is-error");
  }
}

async function refreshKickStatus() {
  if (!isAdmin()) return;
  try {
    const response = await fetch("/api/kick/chat-status", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return;
    renderKickStatus({
      kickChatSubscribed: Boolean(data.kickChatSubscribed),
      subscriptionError: data.subscriptionError || null,
    });
    const bot = document.getElementById("kick-bot-status");
    if (bot && data.bot) {
      bot.textContent = data.bot.connected
        ? `Chat bot connected (${data.bot.source || "ok"}).`
        : "Chat bot not connected — connect it to reply in Kick.";
    }
  } catch {
    // ignore
  }
}

async function removeRequest(id, button) {
  if (!id || pendingRemovals.has(id)) return;
  if (button) button.disabled = true;
  pendingRemovals.add(id);
  slotRequests = slotRequests.filter((entry) => entry.id !== id);
  renderRequests(slotRequests);
  setAdminStatus("Removing request…");

  try {
    const response = await fetch("/api/bonus-hunt/requests/remove", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      pendingRemovals.delete(id);
      setAdminStatus(data.error || "Could not remove request.", "error");
      await loadRequests();
      return;
    }
    pendingRemovals.delete(id);
    setAdminStatus("Request removed.", "success");
    await loadRequests();
  } catch {
    pendingRemovals.delete(id);
    setAdminStatus("Could not remove request.", "error");
    await loadRequests();
  }
}

async function submitRequest(event) {
  event.preventDefault();
  const select = document.getElementById("slot-request-select");
  const button = document.getElementById("slot-request-submit");
  const slug = String(select?.value || "").trim();
  if (!slug) {
    setRequestStatus("Choose a slot first.", "error");
    return;
  }
  const slot = slotCatalog.find((entry) => entry.slug === slug);
  if (button) button.disabled = true;
  setRequestStatus("Submitting…");

  try {
    const response = await fetch("/api/bonus-hunt/request", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slotSlug: slug,
        slotName: slot?.name || slug,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not submit request.");
    }
    setRequestStatus("Request added to Chat Calls.", "success");
    if (select) select.value = "";
    await loadRequests();
  } catch (error) {
    setRequestStatus(error.message || "Could not submit request.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function toggleRequests(checked) {
  setAdminStatus(checked ? "Opening Chat Calls…" : "Closing Chat Calls…");
  try {
    const response = await fetch("/api/bonus-hunt/requests/toggle", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accepting: checked }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not update Chat Calls.");
    }
    acceptingRequests = Boolean(data.acceptingRequests ?? checked);
    updateToggleLabels();
    updateRequestPanels();
    setAdminStatus(
      acceptingRequests ? "Chat Calls open." : "Chat Calls closed.",
      "success"
    );
    await loadRequests();
  } catch (error) {
    const toggle = document.getElementById("slot-requests-toggle");
    if (toggle) toggle.checked = acceptingRequests;
    setAdminStatus(error.message || "Could not update Chat Calls.", "error");
  }
}

async function toggleAccess({ affiliatesOnly: aff, subscribersOnly: sub }) {
  setAdminStatus("Updating access…");
  try {
    const response = await fetch("/api/bonus-hunt/requests/aff-sub-only", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        affiliatesOnly: aff,
        subscribersOnly: sub,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not update access.");
    }
    affiliatesOnly = Boolean(data.affiliatesOnly ?? aff);
    subscribersOnly = Boolean(data.subscribersOnly ?? sub);
    updateToggleLabels();
    setAdminStatus("Access updated.", "success");
  } catch (error) {
    const affToggle = document.getElementById("slot-requests-aff-toggle");
    const subToggle = document.getElementById("slot-requests-sub-toggle");
    if (affToggle) affToggle.checked = affiliatesOnly;
    if (subToggle) subToggle.checked = subscribersOnly;
    setAdminStatus(error.message || "Could not update access.", "error");
  }
}

async function clearRequests() {
  if (!window.confirm("Clear every Chat Call in the queue?")) return;
  setAdminStatus("Clearing queue…");
  try {
    const response = await fetch("/api/bonus-hunt/requests/clear", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not clear requests.");
    }
    pickedRequestId = null;
    setAdminStatus("Queue cleared.", "success");
    await loadRequests();
  } catch (error) {
    setAdminStatus(error.message || "Could not clear requests.", "error");
  }
}

async function enableKickChat() {
  setAdminStatus("Enabling Kick chat…");
  try {
    const response = await fetch("/api/kick/subscribe", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not enable Kick chat.");
    }
    setAdminStatus("Kick chat enabled for !r / !s.", "success");
    await refreshKickStatus();
    await loadRequests();
  } catch (error) {
    setAdminStatus(error.message || "Could not enable Kick chat.", "error");
  }
}

async function testKickCommand() {
  setAdminStatus("Sending test queue command…");
  const log = document.getElementById("kick-webhook-log");
  try {
    const response = await fetch("/api/kick/test-command", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Test command failed.");
    }
    if (log) {
      log.textContent = data.message || "Test command sent.";
      log.classList.remove("is-hidden");
    }
    setAdminStatus("Test command sent.", "success");
    await loadRequests();
  } catch (error) {
    if (log) {
      log.textContent = error.message || "Test failed.";
      log.classList.remove("is-hidden");
    }
    setAdminStatus(error.message || "Test command failed.", "error");
  }
}

function bindControls() {
  document
    .getElementById("slot-request-form")
    ?.addEventListener("submit", (event) => {
      void submitRequest(event);
    });

  document
    .getElementById("slot-requests-pick")
    ?.addEventListener("click", () => {
      void pickRandomRequest();
    });

  document
    .getElementById("slot-requests-toggle")
    ?.addEventListener("change", (event) => {
      void toggleRequests(event.currentTarget.checked);
    });

  document
    .getElementById("slot-requests-aff-toggle")
    ?.addEventListener("change", (event) => {
      void toggleAccess({
        affiliatesOnly: event.currentTarget.checked,
        subscribersOnly,
      });
    });

  document
    .getElementById("slot-requests-sub-toggle")
    ?.addEventListener("change", (event) => {
      void toggleAccess({
        affiliatesOnly,
        subscribersOnly: event.currentTarget.checked,
      });
    });

  document
    .getElementById("slot-requests-clear")
    ?.addEventListener("click", () => {
      void clearRequests();
    });

  document
    .getElementById("kick-chat-subscribe")
    ?.addEventListener("click", () => {
      void enableKickChat();
    });

  document
    .getElementById("kick-test-command")
    ?.addEventListener("click", () => {
      void testKickCommand();
    });
}

function startPolling() {
  if (pollTimer) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(() => {
    void loadRequests();
  }, 4000);
}

async function refreshAuthAndData() {
  updateRequestPanels();
  await Promise.all([loadCatalog(), loadRequests()]);
  if (isAdmin()) await refreshKickStatus();
}

window.addEventListener("auth:change", async (event) => {
  currentUser = event.detail?.user || null;
  await refreshAuthAndData();
});

async function initChatCalls() {
  bindControls();
  startPolling();

  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (response.ok) {
      const data = await response.json();
      currentUser = data.authenticated ? data.user : null;
    }
  } catch {
    currentUser = null;
  }

  await refreshAuthAndData();
}

void initChatCalls();
