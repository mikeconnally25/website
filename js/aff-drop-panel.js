let affDropUser = null;
let affDropPollTimer = null;
let affDropStatus = null;

function setAffDropAdminStatus(message, tone = "") {
  const el = document.getElementById("aff-drop-admin-status");
  if (!el) return;
  el.textContent = message || "";
  el.classList.toggle("is-hidden", !message);
  el.classList.toggle("is-success", tone === "success");
  el.classList.toggle("is-error", tone === "error");
}

function formatAffDropWhen(value) {
  const ms = Date.parse(value || "");
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatAffDropCountdown(iso) {
  const ms = Date.parse(iso || "") - Date.now();
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 0) return "due now";
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function paintAffDropHistory(history) {
  const list = document.getElementById("aff-drop-history-list");
  const empty = document.getElementById("aff-drop-history-empty");
  if (!list) return;

  list.replaceChildren();
  const rows = Array.isArray(history) ? history.slice(0, 8) : [];
  empty?.classList.toggle("is-hidden", rows.length > 0);

  for (const entry of rows) {
    const item = document.createElement("li");
    item.className = "aff-drop-history-item";

    const amount = document.createElement("span");
    amount.className = "aff-drop-history-amount";
    amount.textContent = `$${Number(entry.amount) || 0}`;

    const copy = document.createElement("div");
    copy.className = "aff-drop-history-copy";

    const user = document.createElement("strong");
    user.textContent = `@${entry.username}`;

    const meta = document.createElement("span");
    meta.textContent = formatAffDropWhen(entry.pickedAt);

    copy.append(user, meta);
    item.append(amount, copy);
    list.append(item);
  }
}

function paintAffDropStatus(data) {
  affDropStatus = data || null;

  const eligible = document.getElementById("aff-drop-eligible-count");
  if (eligible) {
    const count = Number(data?.eligibleCount) || 0;
    eligible.textContent = `${count} AFF ready`;
  }

  const amount = document.getElementById("aff-drop-current-amount");
  const winner = document.getElementById("aff-drop-current-winner");
  const meta = document.getElementById("aff-drop-current-meta");
  const current = data?.current;

  if (current) {
    if (amount) amount.textContent = `$${Number(current.amount) || 0}`;
    if (winner) winner.textContent = `@${current.username}`;
    if (meta) {
      const stake = current.stakeUsername
        ? `Thrill ${current.stakeUsername} · `
        : "";
      meta.textContent = `${stake}picked ${formatAffDropWhen(current.pickedAt)} · ${
        current.eligibleCount || "?"
      } eligible`;
    }
  } else {
    if (amount) amount.textContent = "—";
    if (winner) {
      winner.textContent = data?.enabled ? "Waiting for next pick" : "Bot is idle";
    }
    if (meta) {
      if (data?.lastError) {
        meta.textContent = data.lastError;
      } else if (data?.enabled && data?.nextPickAt) {
        meta.textContent = `Next drop in ${formatAffDropCountdown(data.nextPickAt)} (live + AFF chatters only)`;
      } else {
        meta.textContent =
          "Turn it on to start random 5–25 minute cycles (AFF chatters from the last 10 seconds).";
      }
    }
  }

  const toggle = document.getElementById("aff-drop-toggle");
  const toggleStatus = document.getElementById("aff-drop-toggle-status");
  if (toggleStatus) {
    toggleStatus.textContent = data?.enabled
      ? data?.nextPickAt
        ? `On — next drop ${formatAffDropCountdown(data.nextPickAt)}`
        : "AFF drop bot is on"
      : "AFF drop bot is off";
  }
  if (toggle && affDropUser?.isAdmin && document.activeElement !== toggle) {
    toggle.checked = Boolean(data?.enabled);
  }

  paintAffDropHistory(data?.history);
}

function updateAffDropAdminVisibility() {
  document
    .getElementById("aff-drop-admin")
    ?.classList.toggle("is-hidden", !affDropUser?.isAdmin);
}

async function loadAffDropStatus() {
  try {
    const response = await fetch("/api/giveaways/aff-drop", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not load AFF drop status.");
    }
    paintAffDropStatus(data);
  } catch (error) {
    setAffDropAdminStatus(error.message, "error");
  }
}

function scheduleAffDropPolling() {
  if (affDropPollTimer) clearInterval(affDropPollTimer);
  affDropPollTimer = setInterval(() => {
    if (document.visibilityState === "visible") {
      loadAffDropStatus();
    }
  }, 5000);
}

async function setAffDropEnabled(enabled) {
  const response = await fetch("/api/giveaways/aff-drop/toggle", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not update AFF drop bot.");
  }
  paintAffDropStatus(data);
  setAffDropAdminStatus(data.message || "Updated.", "success");
}

async function pickAffDropNow() {
  const response = await fetch("/api/giveaways/aff-drop/pick", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not pick an AFF drop winner.");
  }
  paintAffDropStatus(data);
  setAffDropAdminStatus(data.message || "Winner picked.", "success");
}

async function clearAffDropOverlay() {
  const response = await fetch("/api/giveaways/aff-drop/clear", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not clear AFF drop.");
  }
  paintAffDropStatus(data);
  setAffDropAdminStatus(data.message || "Cleared.", "success");
}

function initAffDropOverlayUrl() {
  const input = document.getElementById("aff-drop-overlay-url");
  const copyBtn = document.getElementById("aff-drop-overlay-copy");
  const note = document.getElementById("aff-drop-overlay-copy-status");
  const href = new URL(
    "/giveaways/aff-drop/overlay/source.html",
    window.location.href
  ).href;

  if (input) input.value = href;

  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(href);
      if (note) note.textContent = "Copied overlay URL.";
    } catch {
      input?.select();
      document.execCommand("copy");
      if (note) note.textContent = "Copied overlay URL.";
    }
  });
}

function initAffDropControls() {
  const toggle = document.getElementById("aff-drop-toggle");
  toggle?.addEventListener("change", async () => {
    const next = toggle.checked;
    toggle.disabled = true;
    try {
      await setAffDropEnabled(next);
    } catch (error) {
      toggle.checked = !next;
      setAffDropAdminStatus(error.message, "error");
    } finally {
      toggle.disabled = false;
    }
  });

  const pickBtn = document.getElementById("aff-drop-pick-now");
  pickBtn?.addEventListener("click", async () => {
    pickBtn.disabled = true;
    try {
      await pickAffDropNow();
    } catch (error) {
      setAffDropAdminStatus(error.message, "error");
    } finally {
      pickBtn.disabled = false;
    }
  });

  const clearBtn = document.getElementById("aff-drop-clear");
  clearBtn?.addEventListener("click", async () => {
    clearBtn.disabled = true;
    try {
      await clearAffDropOverlay();
    } catch (error) {
      setAffDropAdminStatus(error.message, "error");
    } finally {
      clearBtn.disabled = false;
    }
  });
}

window.addEventListener("auth:change", (event) => {
  affDropUser = event.detail?.user || null;
  updateAffDropAdminVisibility();
  loadAffDropStatus();
});

initAffDropOverlayUrl();
initAffDropControls();
updateAffDropAdminVisibility();
loadAffDropStatus();
scheduleAffDropPolling();
