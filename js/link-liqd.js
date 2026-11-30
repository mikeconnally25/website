function getReturnTo() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("returnTo") || "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  if (raw === "/link-liqd" || raw === "/link-liqd/" || raw.startsWith("/link-liqd?")) {
    return "/";
  }
  return raw;
}

function setError(message) {
  const error = document.getElementById("link-liqd-error");
  if (!error) return;
  error.textContent = message || "";
  error.classList.toggle("is-hidden", !message);
}

function setStatus(message) {
  const status = document.getElementById("link-liqd-status");
  if (!status) return;
  status.textContent = message || "";
  status.classList.toggle("is-hidden", !message);
}

function showForm() {
  document.getElementById("link-liqd-form")?.classList.remove("is-hidden");
  document.getElementById("link-liqd-guest")?.classList.add("is-hidden");
  setStatus("");
  requestAnimationFrame(() => {
    document.getElementById("link-liqd-input")?.focus({ preventScroll: true });
  });
}

function showGuest() {
  document.getElementById("link-liqd-form")?.classList.add("is-hidden");
  document.getElementById("link-liqd-guest")?.classList.remove("is-hidden");
  setStatus("Sign in with Kick to link your LIQD username.");
}

function finishLinked(user) {
  const toast = document.getElementById("auth-toast");
  if (toast) {
    toast.textContent =
      user?.stakeCodeVerified || user?.affGranted
        ? "LIQD linked and verified on code CaptainBonk."
        : "LIQD username linked. You're all set.";
    toast.classList.remove("is-hidden", "is-error");
  }

  window.setTimeout(() => {
    window.location.assign(getReturnTo());
  }, 650);
}

async function submitLink(event) {
  event.preventDefault();

  const input = document.getElementById("link-liqd-input");
  const submitBtn = document.getElementById("link-liqd-submit");
  const stakeUsername = input?.value.trim() || "";

  if (!stakeUsername) {
    setError("Enter your LIQD username.");
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  setError("");

  try {
    const response = await fetch("/api/users/link-stake", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stakeUsername }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      setError(data.error || "Could not link LIQD username.");
      return;
    }

    finishLinked(data.user);
  } catch {
    setError("Could not link LIQD username. Try again.");
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

function syncFromAuth(user) {
  const params = new URLSearchParams(window.location.search);
  const authFlag = params.get("auth");
  const justCreated = authFlag === "created";
  const existingAccount =
    authFlag === "link-required" || authFlag === "signed-in";
  const lede = document.getElementById("link-liqd-lede");
  const title = document.querySelector(".link-liqd-title");

  if (title) {
    title.textContent = justCreated
      ? "Link your LIQD username"
      : "Add your LIQD username";
  }

  if (lede) {
    lede.innerHTML = justCreated
      ? "Your Kick account is ready. Enter the LIQD username you play with to finish signup. Play on code <strong>CaptainBonk</strong>."
      : existingAccount
        ? "Your Kick account is already linked. Add the LIQD username you play with so giveaways, leaderboards, and stream rewards can find you. Play on code <strong>CaptainBonk</strong>."
        : "Enter your LIQD username so giveaways, leaderboards, and stream rewards can find you. Play on code <strong>CaptainBonk</strong>.";
  }

  if (!user) {
    showGuest();
    return;
  }

  if (user.stakeUsername) {
    setStatus(`Already linked as ${user.stakeUsername}. Taking you in…`);
    document.getElementById("link-liqd-form")?.classList.add("is-hidden");
    document.getElementById("link-liqd-guest")?.classList.add("is-hidden");
    window.setTimeout(() => {
      window.location.assign(getReturnTo());
    }, 500);
    return;
  }

  showForm();
}

document.getElementById("link-liqd-form")?.addEventListener("submit", submitLink);

window.addEventListener("auth:change", (event) => {
  syncFromAuth(event.detail?.user || null);
});

// auth.js may already have resolved before this script binds.
if (typeof window.getCurrentAuthUser === "function") {
  syncFromAuth(window.getCurrentAuthUser());
}
