const POLL_MS = 2500;
const SPIN_MS = 4200;
const CARD_WIDTH = 152; // 9.5rem + gap approx at default

let lastPickId = null;
let isSpinning = false;
let nextPickAtMs = null;
let botEnabled = false;
let timerTick = null;

function $(id) {
  return document.getElementById(id);
}

function initials(name) {
  return (
    String(name || "")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toUpperCase() || "?"
  );
}

function formatAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return "$—";
  return `$${Math.round(value)}`;
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function paintTimer() {
  const timer = $("aff-drop-timer");
  const label = $("aff-drop-timer-label");
  const value = $("aff-drop-timer-value");
  if (!timer || !label || !value) return;

  if (!botEnabled) {
    timer.classList.add("is-hidden");
    timer.classList.remove("is-due");
    return;
  }

  timer.classList.remove("is-hidden");

  if (isSpinning) {
    label.textContent = "Rolling now";
    value.textContent = "GO";
    timer.classList.add("is-due");
    return;
  }

  if (!Number.isFinite(nextPickAtMs)) {
    label.textContent = "Next roll";
    value.textContent = "--:--";
    timer.classList.remove("is-due");
    return;
  }

  const remaining = nextPickAtMs - Date.now();
  if (remaining <= 0) {
    label.textContent = "Roll due";
    value.textContent = "00:00";
    timer.classList.add("is-due");
    return;
  }

  label.textContent = "Next roll";
  value.textContent = formatCountdown(remaining);
  timer.classList.toggle("is-due", remaining <= 15_000);
}

function ensureTimerTick() {
  if (timerTick) return;
  timerTick = setInterval(paintTimer, 250);
  paintTimer();
}

function createCard(entry, { winner = false } = {}) {
  const card = document.createElement("article");
  card.className = `aff-drop-card${winner ? " is-winner" : ""}`;

  if (entry.profilePicture) {
    const img = document.createElement("img");
    img.className = "aff-drop-avatar";
    img.src = entry.profilePicture;
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      img.replaceWith(createFallback(entry.username));
    });
    card.append(img);
  } else {
    card.append(createFallback(entry.username));
  }

  const name = document.createElement("p");
  name.className = "aff-drop-card-name";
  name.textContent = entry.username || "viewer";
  card.append(name);
  return card;
}

function createFallback(username) {
  const fallback = document.createElement("div");
  fallback.className = "aff-drop-avatar-fallback";
  fallback.textContent = initials(username);
  return fallback;
}

function buildSpinPool(winner, history = []) {
  const names = [
    winner,
    ...history.filter((entry) => entry.id !== winner.id),
  ].slice(0, 12);

  while (names.length < 10) {
    names.push({
      username: winner.username,
      profilePicture: winner.profilePicture,
      kickUserId: winner.kickUserId,
    });
  }

  const pool = [];
  for (let i = 0; i < 18; i += 1) {
    pool.push(names[i % names.length]);
  }
  pool[14] = winner;
  return pool;
}

function setIdle(visible) {
  $("aff-drop-idle")?.classList.toggle("is-hidden", !visible);
  $("aff-drop-result")?.classList.toggle("is-hidden", visible);
  $("aff-drop-stage")?.classList.toggle("is-hidden", visible);
}

function showResult(pick, { celebrate = false } = {}) {
  const root = $("aff-drop");
  const amount = $("aff-drop-amount");
  const name = $("aff-drop-name");
  const meta = $("aff-drop-meta");

  setIdle(false);
  if (amount) amount.textContent = formatAmount(pick.amount);
  if (name) name.textContent = `@${pick.username}`;
  if (meta) {
    const stake = pick.stakeUsername ? ` · LIQD ${pick.stakeUsername}` : "";
    meta.textContent = `AFF drop${stake} · from ${pick.eligibleCount || "?"} eligible`;
  }

  root?.classList.add("is-visible");
  root?.classList.remove("is-hidden");
  if (celebrate) {
    root?.classList.remove("is-celebrating");
    void root?.offsetWidth;
    root?.classList.add("is-celebrating");
  }
  paintTimer();
}

async function animateSpin(pick, history) {
  if (isSpinning) return;
  isSpinning = true;
  paintTimer();

  const root = $("aff-drop");
  const track = $("aff-drop-track");
  if (!track || !root) {
    isSpinning = false;
    showResult(pick, { celebrate: true });
    return;
  }

  setIdle(false);
  root.classList.add("is-visible");
  root.classList.remove("is-hidden");
  $("aff-drop-result")?.classList.add("is-hidden");

  const pool = buildSpinPool(pick, history);
  track.replaceChildren(
    ...pool.map((entry, index) => createCard(entry, { winner: index === 14 }))
  );
  track.style.transition = "none";
  track.style.transform = "translateX(0px)";

  await new Promise((resolve) => requestAnimationFrame(() => resolve()));

  const stage = $("aff-drop-stage");
  const stageWidth = stage?.clientWidth || 640;
  const targetIndex = 14;
  const cardStep = CARD_WIDTH;
  const centerOffset = stageWidth / 2 - cardStep / 2;
  const targetX = -(targetIndex * cardStep - centerOffset);

  track.style.transition = `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.75, 0.12, 1)`;
  track.style.transform = `translateX(${targetX}px)`;

  await new Promise((resolve) => setTimeout(resolve, SPIN_MS + 80));
  isSpinning = false;
  showResult(pick, { celebrate: true });
}

async function loadStatus() {
  try {
    const response = await fetch("/api/giveaways/aff-drop", {
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Failed to load");

    botEnabled = Boolean(data.enabled);
    nextPickAtMs = data.nextPickAt ? Date.parse(data.nextPickAt) : null;
    if (!Number.isFinite(nextPickAtMs)) nextPickAtMs = null;
    ensureTimerTick();
    paintTimer();

    const root = $("aff-drop");
    if (!data.current) {
      if (!data.enabled) {
        root?.classList.add("is-hidden");
        root?.classList.remove("is-visible");
        paintTimer();
        return;
      }
      root?.classList.remove("is-hidden");
      root?.classList.add("is-visible");
      setIdle(true);
      const idle = $("aff-drop-idle");
      if (idle) {
        idle.textContent = nextPickAtMs
          ? "Countdown running — next AFF roll when the timer hits zero."
          : "Waiting for the next AFF chatter drop…";
      }
      return;
    }

    const pick = data.current;
    if (pick.id !== lastPickId) {
      const shouldAnimate =
        lastPickId !== null ||
        Date.now() - Date.parse(pick.pickedAt || "") < 90_000;
      lastPickId = pick.id;
      if (shouldAnimate) {
        await animateSpin(pick, data.history || []);
      } else {
        showResult(pick, { celebrate: false });
        const track = $("aff-drop-track");
        if (track) {
          track.replaceChildren(createCard(pick, { winner: true }));
          track.style.transition = "none";
          track.style.transform = "translateX(0px)";
        }
      }
    } else if (!isSpinning) {
      showResult(pick, { celebrate: false });
    }
  } catch (error) {
    console.error("AFF drop overlay:", error.message);
  }
}

ensureTimerTick();
loadStatus();
setInterval(loadStatus, POLL_MS);
