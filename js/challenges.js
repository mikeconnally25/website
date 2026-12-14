const statusEl = document.getElementById("challenges-status");
const adminPanel = document.getElementById("challenges-admin");
const form = document.getElementById("challenge-form");
const saveButton = document.getElementById("challenge-save");
const listEl = document.getElementById("challenges-list");
const emptyEl = document.getElementById("challenges-empty");
const viewerNote = document.getElementById("challenges-viewer-note");
const claimsPanel = document.getElementById("challenges-claims");
const claimsEmpty = document.getElementById("challenges-claims-empty");
const claimsList = document.getElementById("challenges-claim-list");

let latest = null;
let currentUser = null;

function setStatus(message, kind = "") {
  if (!statusEl) return;
  statusEl.textContent = message || "";
  statusEl.classList.toggle("is-hidden", !message);
  statusEl.classList.toggle("is-error", kind === "error");
}

function money(amount) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(Number(amount) || 0);
}

function formatDay(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value || "—";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function statusLabel(status) {
  if (status === "upcoming") return "Upcoming";
  if (status === "ended") return "Ended";
  if (status === "closed") return "Closed";
  return "Active";
}

function viewerCopy(data) {
  if (!data.signedIn) return "Sign in and link LIQD to see your wager progress.";
  if (!data.liqdUsername) return "Link your LIQD username to track these challenges.";
  if (data.progressError) return data.progressError;
  return `Tracking LIQD wagers for ${data.liqdUsername}.`;
}

function progressText(challenge) {
  if (challenge.wagered == null) return "Sign in and link LIQD to track this goal.";
  return `${money(challenge.wagered)} of ${money(challenge.targetWagered)}`;
}

function renderChallenges(data) {
  const challenges = Array.isArray(data.challenges) ? data.challenges : [];
  if (viewerNote) viewerNote.textContent = viewerCopy(data);
  emptyEl?.classList.toggle("is-hidden", challenges.length > 0);
  if (!listEl) return;
  listEl.replaceChildren();

  challenges.forEach((challenge) => {
    const card = document.createElement("article");
    card.className = "challenge-card";

    const head = document.createElement("div");
    head.className = "challenge-card-head";
    const title = document.createElement("h3");
    title.textContent = challenge.title;
    const badge = document.createElement("span");
    badge.className = `challenge-status is-${challenge.status}`;
    badge.textContent = statusLabel(challenge.status);
    head.append(title, badge);

    const dates = document.createElement("p");
    dates.className = "challenge-dates";
    dates.textContent = `${formatDay(challenge.startsOn)} – ${formatDay(challenge.endsOn)}`;

    const meta = document.createElement("p");
    meta.className = "challenge-meta";
    const bits = [`Goal ${money(challenge.targetWagered)}`];
    if (challenge.reward) bits.push(`Reward ${challenge.reward}`);
    if (challenge.claimLimit) {
      bits.push(`${challenge.claimedCount || 0} of ${challenge.claimLimit} claimed`);
    }
    meta.textContent = bits.join(" · ");

    card.append(head, dates, meta);

    if (challenge.description) {
      const description = document.createElement("p");
      description.className = "challenge-description";
      description.textContent = challenge.description;
      card.append(description);
    }

    const progress = document.createElement("p");
    progress.className = "challenge-progress";
    progress.textContent = challenge.progressError || progressText(challenge);
    card.append(progress);

    if (challenge.wagered != null && challenge.targetWagered > 0) {
      const bar = document.createElement("div");
      bar.className = "challenge-bar";
      const fill = document.createElement("span");
      const share = Math.max(0, Math.min(100, (challenge.wagered / challenge.targetWagered) * 100));
      fill.style.width = `${share}%`;
      bar.append(fill);
      card.append(bar);
    }

    const actions = document.createElement("div");
    actions.className = "challenge-actions";

    const claim = document.createElement("button");
    claim.type = "button";
    claim.className = "btn btn-sm btn-primary";
    const unlocked = Boolean(challenge.canClaim) && !challenge.claimed;
    claim.textContent = challenge.claimed ? "Claimed" : "Claim challenge";
    claim.disabled = !unlocked;
    claim.setAttribute("aria-disabled", unlocked ? "false" : "true");
    if (unlocked) {
      claim.addEventListener("click", () => claimChallenge(challenge.id, claim));
    }
    actions.append(claim);

    if (!unlocked && !challenge.claimed) {
      const lock = document.createElement("p");
      lock.className = "challenge-lock";
      if (challenge.spotsFull) lock.textContent = "Every claim spot is taken.";
      else if (!data.signedIn) lock.textContent = "Sign in to claim.";
      else if (!data.liqdUsername) lock.textContent = "Link LIQD to claim.";
      else if (challenge.status === "upcoming") lock.textContent = "Claiming opens on the start date.";
      else if (!challenge.requirementMet) lock.textContent = "Claim unlocks when the wager goal is met.";
      else lock.textContent = "Claim is locked until the requirement is met.";
      card.append(lock);
    }

    if (data.isAdmin) {
      const close = document.createElement("button");
      close.type = "button";
      close.className = "btn btn-sm btn-outline";
      close.textContent = challenge.closed ? "Reopen" : "Close";
      close.addEventListener("click", () => setClosed(challenge.id, !challenge.closed, close));
      actions.append(close);
    }

    card.append(actions);
    listEl.append(card);
  });
}

function claimDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${stamp} ET`;
}

function renderClaims(data) {
  if (!claimsPanel) return;
  claimsPanel.classList.toggle("is-hidden", !data.isAdmin);
  if (!data.isAdmin) return;
  const claims = Array.isArray(data.claims) ? data.claims : [];
  claimsEmpty?.classList.toggle("is-hidden", claims.length > 0);
  claimsList?.replaceChildren();
  claims.forEach((claim) => {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.className = "challenge-claim-user";
    name.textContent = claim.kickUsername || claim.liqdUsername || "Player";

    const when = document.createElement("span");
    when.className = "challenge-claim-when";
    when.textContent = `Claimed ${claimDate(claim.claimedAt)}`;

    const detail = document.createElement("span");
    detail.className = "challenge-claim-detail";
    const bits = [];
    if (claim.challengeTitle) bits.push(claim.challengeTitle);
    if (claim.liqdUsername && claim.liqdUsername !== name.textContent) {
      bits.push(claim.liqdUsername);
    }
    detail.textContent = bits.join(" · ");

    item.append(name, when);
    if (detail.textContent) item.append(detail);
    claimsList?.append(item);
  });
}

function render(data) {
  latest = data;
  adminPanel?.classList.toggle("is-hidden", !data.isAdmin);
  renderChallenges(data);
  renderClaims(data);
}

async function loadChallenges({ quiet = false } = {}) {
  if (!quiet) setStatus("Loading challenges...");
  try {
    const response = await fetch("/api/challenges", { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Could not load challenges.");
    }
    render(data);
    if (!quiet) setStatus("");
  } catch (error) {
    if (!latest) {
      render({ challenges: [], claims: [], signedIn: false, isAdmin: false });
    }
    setStatus(error.message || "Could not load challenges.", "error");
  }
}

async function claimChallenge(id, button) {
  const challenge = (latest?.challenges || []).find((entry) => entry.id === id);
  if (!challenge?.canClaim) {
    button.disabled = true;
    button.setAttribute("aria-disabled", "true");
    setStatus("Claim unlocks when the wager goal is met.", "error");
    return;
  }
  button.disabled = true;
  setStatus("Checking your LIQD wager...");
  try {
    const response = await fetch("/api/challenges/claim", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Could not claim the challenge.");
    }
    setStatus("Challenge claimed.");
    await loadChallenges({ quiet: true });
  } catch (error) {
    button.disabled = false;
    setStatus(error.message || "Could not claim the challenge.", "error");
  }
}

async function setClosed(id, closed, button) {
  button.disabled = true;
  try {
    const response = await fetch("/api/challenges/close", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, closed }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Could not update the challenge.");
    }
    await loadChallenges({ quiet: true });
    setStatus(closed ? "Challenge closed." : "Challenge reopened.");
  } catch (error) {
    button.disabled = false;
    setStatus(error.message || "Could not update the challenge.", "error");
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  setStatus("Adding challenge...");
  const payload = {
    title: document.getElementById("challenge-title")?.value,
    reward: document.getElementById("challenge-reward")?.value,
    startsOn: document.getElementById("challenge-start")?.value,
    endsOn: document.getElementById("challenge-end")?.value,
    targetWagered: document.getElementById("challenge-target")?.value,
    claimLimit: Number(document.getElementById("challenge-limit")?.value),
    description: document.getElementById("challenge-description")?.value,
  };

  try {
    const response = await fetch("/api/challenges", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Could not add the challenge.");
    }
    form.reset();
    setDefaultDates();
    setStatus("Challenge added.");
    await loadChallenges({ quiet: true });
  } catch (error) {
    setStatus(error.message || "Could not add the challenge.", "error");
  } finally {
    saveButton.disabled = false;
  }
});

function setDefaultDates() {
  const start = document.getElementById("challenge-start");
  const end = document.getElementById("challenge-end");
  if (!start || !end || start.value || end.value) return;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  start.value = parts;
  end.value = parts;
}

window.addEventListener("auth:change", (event) => {
  currentUser = event.detail?.user || null;
  void loadChallenges({ quiet: Boolean(latest) });
});

setDefaultDates();
void loadChallenges();
