const POLL_MS = 2500;
const SPIN_MS = 4200;
const CARD_WIDTH = 152; // 9.5rem + gap approx at default

let lastPickId = null;
let isSpinning = false;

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
}

async function animateSpin(pick, history) {
  if (isSpinning) return;
  isSpinning = true;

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
  track.replaceChildren(...pool.map((entry, index) =>
    createCard(entry, { winner: index === 14 })
  ));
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
  showResult(pick, { celebrate: true });
  isSpinning = false;
}

async function loadStatus() {
  try {
    const response = await fetch("/api/giveaways/aff-drop", {
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Failed to load");

    const root = $("aff-drop");
    if (!data.current) {
      if (!data.enabled) {
        root?.classList.add("is-hidden");
        root?.classList.remove("is-visible");
        return;
      }
      root?.classList.remove("is-hidden");
      root?.classList.add("is-visible");
      setIdle(true);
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

loadStatus();
setInterval(loadStatus, POLL_MS);
