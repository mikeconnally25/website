let currentUser = null;
let allUsers = [];
let altClusters = [];
let searchQuery = "";
let filterAffOnly = false;
let filterSubOnly = false;

function formatDate(iso) {
  if (!iso) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

function formatDateTime(iso) {
  if (!iso) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function setAccountsStatus(message, tone = "") {
  const status = document.getElementById("accounts-status");
  if (!status) return;

  status.textContent = message;
  status.classList.toggle("is-hidden", !message);
  status.classList.toggle("is-error", tone === "error");
}

function renderAccessState() {
  const panel = document.getElementById("accounts-panel");
  const denied = document.getElementById("accounts-denied");
  const isAdmin = Boolean(currentUser?.isAdmin);

  panel?.classList.toggle("is-hidden", !isAdmin);
  denied?.classList.toggle("is-hidden", isAdmin);
}

function updateAccountCounts(total, visible = total) {
  const heroCount = document.getElementById("accounts-hero-count");
  const countBadge = document.getElementById("accounts-count-badge");
  const countPill = document.getElementById("accounts-count");
  const searchResults = document.getElementById("accounts-search-results");
  const trimmedQuery = searchQuery.trim();
  const hasFilters = Boolean(trimmedQuery || filterAffOnly || filterSubOnly);

  if (heroCount) heroCount.textContent = String(total);
  if (countBadge) countBadge.textContent = String(total);

  if (countPill) {
    countPill.textContent =
      hasFilters && visible !== total
        ? `${visible} of ${total} shown`
        : `${total} registered`;
  }

  if (searchResults) {
    if (!hasFilters) {
      searchResults.textContent = "";
      searchResults.classList.add("is-hidden");
      return;
    }

    const parts = [];
    if (trimmedQuery) parts.push(`"${trimmedQuery}"`);
    if (filterAffOnly) parts.push("AFF");
    if (filterSubOnly) parts.push("SUB");
    const label = parts.join(" + ");

    searchResults.textContent =
      visible === 0
        ? `No players match ${label}.`
        : `${visible} player${visible === 1 ? "" : "s"} match ${label}.`;
    searchResults.classList.remove("is-hidden");
  }
}

function filterUsers(users, query) {
  const term = query.trim().toLowerCase();

  return users.filter((user) => {
    if (filterAffOnly && !user.stakeCodeVerified) {
      return false;
    }
    if (filterSubOnly && !user.kickSubActive) {
      return false;
    }

    if (!term) {
      return true;
    }

    const username = String(user.username || "").toLowerCase();
    const kickUserId = String(user.kickUserId || "").toLowerCase();
    const stakeUsername = String(user.stakeUsername || "").toLowerCase();
    const lastLoginIp = String(user.lastLoginIp || "").toLowerCase();
    const lastLoginLocation = String(user.lastLoginLocation || "").toLowerCase();
    const historyIps = (user.loginHistory || [])
      .map((entry) => String(entry.ip || "").toLowerCase())
      .join(" ");
    const historyPlaces = (user.loginHistory || [])
      .map((entry) =>
        [entry.city, entry.region, entry.country]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
      )
      .join(" ");
    const altNames = (user.possibleAlts || [])
      .map((alt) => String(alt.username || "").toLowerCase())
      .join(" ");

    return (
      username.includes(term) ||
      kickUserId.includes(term) ||
      stakeUsername.includes(term) ||
      lastLoginIp.includes(term) ||
      lastLoginLocation.includes(term) ||
      historyIps.includes(term) ||
      historyPlaces.includes(term) ||
      altNames.includes(term)
    );
  });
}

function createAvatar(user) {
  const avatar = document.createElement("span");
  avatar.className = "accounts-avatar";

  if (user.profilePicture) {
    const image = document.createElement("img");
    image.src = user.profilePicture;
    image.alt = "";
    image.width = 40;
    image.height = 40;
    avatar.append(image);
    return avatar;
  }

  avatar.textContent = (user.username || "?").slice(0, 1).toUpperCase();
  return avatar;
}

function createMetaItem(label, value) {
  const item = document.createElement("div");
  item.className = "accounts-meta-item";

  const labelEl = document.createElement("span");
  labelEl.className = "accounts-meta-label";
  labelEl.textContent = label;

  const valueEl = document.createElement("span");
  valueEl.className = "accounts-date";
  valueEl.textContent = value;

  item.append(labelEl, valueEl);
  return item;
}

function renderAltClusters() {
  const panel = document.getElementById("accounts-alts-panel");
  const list = document.getElementById("accounts-alts-list");
  const count = document.getElementById("accounts-alts-count");

  if (!panel || !list || !count) return;

  const clusters = altClusters || [];
  count.textContent =
    clusters.length === 1 ? "1 cluster" : `${clusters.length} clusters`;
  panel.classList.toggle("is-hidden", clusters.length === 0);
  list.replaceChildren();

  clusters.forEach((cluster) => {
    const item = document.createElement("li");
    item.className = "accounts-alts-entry";

    const names = document.createElement("p");
    names.className = "accounts-alts-names";

    (cluster.users || []).forEach((user, index) => {
      if (index > 0) {
        names.append(document.createTextNode(" · "));
      }

      const name = document.createElement("span");
      name.className = user.isPrimary
        ? "accounts-alts-name is-primary"
        : "accounts-alts-name is-blocked";
      name.textContent = user.isPrimary
        ? `${user.username} (primary)`
        : `${user.username} (blocked)`;
      names.append(name);
    });

    const ips = document.createElement("p");
    ips.className = "accounts-alts-ips";
    ips.textContent = `Shared IP${
      (cluster.sharedIps || []).length === 1 ? "" : "s"
    }: ${(cluster.sharedIps || []).join(", ")}`;

    item.append(names, ips);
    list.append(item);
  });
}

function renderAccounts(users) {
  const list = document.getElementById("accounts-list");
  const empty = document.getElementById("accounts-empty");

  if (!list || !empty) return;

  const total = allUsers.length;
  const visible = users.length;
  updateAccountCounts(total, visible);
  list.replaceChildren();

  if (total === 0) {
    empty.textContent = "No registered users yet.";
    empty.classList.remove("is-hidden");
    list.classList.add("is-hidden");
    return;
  }

  if (visible === 0) {
    const parts = [];
    if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
    if (filterAffOnly) parts.push("AFF");
    if (filterSubOnly) parts.push("SUB");
    empty.textContent = parts.length
      ? `No players match ${parts.join(" + ")}.`
      : "No registered users yet.";
    empty.classList.remove("is-hidden");
    list.classList.add("is-hidden");
    return;
  }

  empty.classList.add("is-hidden");
  list.classList.remove("is-hidden");

  users.forEach((user, index) => {
    const item = document.createElement("li");
    item.className = user.banned
      ? "accounts-entry is-banned"
      : "accounts-entry";

    const rank = document.createElement("span");
    rank.className = "accounts-entry-rank";
    rank.textContent = String(index + 1).padStart(2, "0");

    const main = document.createElement("div");
    main.className = "accounts-entry-main";

    const player = document.createElement("div");
    player.className = "accounts-player";
    player.append(createAvatar(user));

    const copy = document.createElement("div");
    copy.className = "accounts-entry-copy";

    const nameRow = document.createElement("div");
    nameRow.className = "accounts-name-row";

    const name = document.createElement("span");
    name.className = "accounts-username";
    name.textContent = user.username;
    nameRow.append(name);

    const badges = document.createElement("span");
    badges.className = "accounts-badges";

    if (Boolean(user.banned)) {
      const bannedBadge = document.createElement("span");
      bannedBadge.className = "accounts-banned-badge";
      bannedBadge.textContent =
        String(user.banReason || "") === "alt" ? "ALT BANNED" : "BANNED";
      bannedBadge.title = user.bannedAt
        ? `${
            String(user.banReason || "") === "alt"
              ? "Permanently banned as an alt"
              : "Banned"
          } ${formatDateTime(user.bannedAt)}`
        : String(user.banReason || "") === "alt"
          ? "Permanently banned as an alt"
          : "This account is banned";
      badges.append(bannedBadge);
    }

    if (Boolean(user.stakeCodeVerified)) {
      const affBadge = document.createElement("span");
      affBadge.className = "accounts-aff-badge";
      affBadge.textContent = "AFF";
      affBadge.title = user.affOnRoster
        ? "Verified on code CaptainBonk"
        : "Manually granted AFF";
      badges.append(affBadge);
    }

    if (Boolean(user.kickSubActive)) {
      const subBadge = document.createElement("span");
      subBadge.className = "accounts-sub-badge";
      subBadge.textContent = "SUB";
      subBadge.title = "Active Kick subscriber";
      badges.append(subBadge);
    }

    if (user.altExempt) {
      const exemptBadge = document.createElement("span");
      exemptBadge.className = "accounts-alt-badge is-primary";
      exemptBadge.textContent = "ALT EXEMPT";
      exemptBadge.title = "This account will not be flagged or auto-banned as an alt";
      badges.append(exemptBadge);
    }

    if (!user.altImmune && (user.possibleAlts || []).length > 0) {
      const altBadge = document.createElement("span");
      altBadge.className = user.altSoftBlocked
        ? "accounts-alt-badge is-soft-blocked"
        : "accounts-alt-badge is-primary";
      altBadge.textContent = user.altSoftBlocked ? "ALT" : "ALT?";
      const primaryName =
        allUsers.find((entry) => entry.kickUserId === user.altPrimaryKickUserId)
          ?.username || "oldest account";
      altBadge.title = user.altSoftBlocked
        ? `Soft-blocked similar-IP alt. Oldest eligible: ${primaryName}`
        : `Primary in similar-IP cluster (eligible). Possible alts: ${(
            user.possibleAlts || []
          )
            .map((alt) => alt.username)
            .join(", ")}`;
      badges.append(altBadge);
    }

    if (badges.childElementCount > 0) {
      nameRow.append(badges);
    }

    if (!user.affOnRoster) {
      const affToggle = document.createElement("button");
      affToggle.type = "button";
      affToggle.className = user.affGranted
        ? "btn btn-sm btn-outline accounts-aff-toggle"
        : "btn btn-sm btn-primary accounts-aff-toggle";
      affToggle.textContent = user.affGranted ? "Revoke AFF" : "Grant AFF";
      affToggle.title = user.affGranted
        ? "Remove manually granted AFF"
        : "Manually give this user the AFF pill";
      affToggle.addEventListener("click", () => {
        void setAccountAffGranted(user.kickUserId, !user.affGranted, affToggle);
      });
      nameRow.append(affToggle);
    }

    const isSelf =
      String(currentUser?.kickUserId || "") === String(user.kickUserId || "");
    const isTargetAdmin = Boolean(user.isAdmin);
    if (!isSelf && !isTargetAdmin) {
      const banToggle = document.createElement("button");
      banToggle.type = "button";
      banToggle.className = user.banned
        ? "btn btn-sm btn-primary accounts-ban-toggle"
        : "btn btn-sm btn-outline accounts-ban-toggle";
      banToggle.textContent = user.banned ? "Unban" : "Ban";
      banToggle.title = user.banned
        ? "Unban this account and stop it from being flagged as an alt"
        : "Block this account from signing in";
      banToggle.addEventListener("click", () => {
        void setAccountBanned(user.kickUserId, !user.banned, banToggle);
      });
      nameRow.append(banToggle);

      if (!user.banned) {
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "btn btn-sm btn-outline accounts-remove-btn";
        removeBtn.textContent = "Remove";
        removeBtn.title = "Permanently delete this account record";
        removeBtn.addEventListener("click", () => {
          void removeAccount(user.kickUserId, user.username, removeBtn);
        });
        nameRow.append(removeBtn);
      }
    }

    copy.append(nameRow);

    const stakeRow = document.createElement("div");
    stakeRow.className = "accounts-stake-row";

    const stakeLabel = user.stakeUsername
      ? window.createStakeCopyButton(user.stakeUsername, "accounts-kick-id")
      : document.createElement("span");
    if (!user.stakeUsername) stakeLabel.className = "accounts-kick-id";
    stakeLabel.textContent = user.stakeUsername
      ? user.stakeCodeVerified
        ? `Thrill: ${user.stakeUsername} (verified)`
        : `Thrill: ${user.stakeUsername} (unverified)`
      : `Kick ID ${user.kickUserId}`;

    const editStakeBtn = document.createElement("button");
    editStakeBtn.type = "button";
    editStakeBtn.className = "btn btn-sm btn-outline accounts-stake-edit";
    editStakeBtn.textContent = user.stakeUsername ? "Edit" : "Link";
    editStakeBtn.title = user.stakeUsername
      ? "Edit linked Thrill username"
      : "Link a Thrill username";

    const showStakeEditor = () => {
      stakeRow.replaceChildren();

      const prefix = document.createElement("span");
      prefix.className = "accounts-kick-id";
      prefix.textContent = "Thrill:";

      const input = document.createElement("input");
      input.type = "text";
      input.className = "accounts-stake-input";
      input.value = user.stakeUsername || "";
      input.placeholder = "Thrill username";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.maxLength = 24;

      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "btn btn-sm btn-primary accounts-stake-save";
      saveBtn.textContent = "Save";

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-sm btn-outline accounts-stake-cancel";
      cancelBtn.textContent = "Cancel";

      const restoreRow = () => {
        stakeRow.replaceChildren(stakeLabel, editStakeBtn);
      };

      const submit = () => {
        void setAccountStakeUsername(
          user.kickUserId,
          input.value,
          saveBtn,
          cancelBtn
        );
      };

      saveBtn.addEventListener("click", submit);
      cancelBtn.addEventListener("click", restoreRow);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          submit();
        }
        if (event.key === "Escape") {
          event.preventDefault();
          restoreRow();
        }
      });

      stakeRow.append(prefix, input, saveBtn, cancelBtn);
      input.focus();
      input.select();
    };

    editStakeBtn.addEventListener("click", showStakeEditor);
    stakeRow.append(stakeLabel, editStakeBtn);
    copy.append(stakeRow);

    const pointsRow = document.createElement("div");
    pointsRow.className = "accounts-points-row";

    const pointsLabel = document.createElement("span");
    pointsLabel.className = "accounts-kick-id";
    pointsLabel.textContent = `FunCoins: ${Number(user.points) || 0}`;

    const pointsInput = document.createElement("input");
    pointsInput.type = "number";
    pointsInput.className = "accounts-points-input";
    pointsInput.placeholder = "+100";
    pointsInput.step = "1";

    const pointsBtn = document.createElement("button");
    pointsBtn.type = "button";
    pointsBtn.className = "btn btn-sm btn-primary accounts-points-award";
    pointsBtn.textContent = "Award";
    pointsBtn.title = "Award (or subtract with a negative amount) FunCoins";
    pointsBtn.addEventListener("click", () => {
      void awardAccountPoints(user.kickUserId, pointsInput.value, pointsBtn);
    });

    pointsRow.append(pointsLabel, pointsInput, pointsBtn);
    copy.append(pointsRow);

    if ((user.possibleAlts || []).length > 0) {
      const alts = document.createElement("p");
      alts.className = "accounts-alt-note";
      const primaryName =
        allUsers.find((entry) => entry.kickUserId === user.altPrimaryKickUserId)
          ?.username || "oldest account";
      let status;
      if (user.banned && String(user.banReason || "") === "alt") {
        status = `Permanently banned as an alt of ${primaryName}. Cannot sign in again.`;
      } else if (user.altExempt) {
        status = "This account will not be flagged as an alt.";
      } else if (user.altSoftBlocked) {
        status = `Alt of ${primaryName} — will be auto-banned.`;
      } else {
        status = "Primary account — eligible to win giveaways and podium.";
      }
      alts.textContent = `${status} Possible alts: ${(user.possibleAlts || [])
        .map((alt) => `${alt.username} (${alt.sharedIps.join(", ")})`)
        .join(" · ")}`;
      copy.append(alts);
    }

    player.append(copy);

    const meta = document.createElement("div");
    meta.className = "accounts-entry-meta";
    meta.append(
      createMetaItem("Joined", formatDate(user.createdAt)),
      createMetaItem("Last login", formatDate(user.lastLoginAt)),
      createMetaItem(
        "Last from",
        user.lastLoginLocation || user.lastLoginIp || "—"
      ),
      createMetaItem(
        "Thrill linked",
        user.stakeLinkedAt ? formatDate(user.stakeLinkedAt) : "Not linked"
      )
    );

    const details = document.createElement("details");
    details.className = "accounts-login-details";

    const summary = document.createElement("summary");
    summary.className = "accounts-login-summary";
    summary.textContent = user.registrationIp
      ? "Login IPs"
      : "Login IPs (none recorded yet)";

    const detailsBody = document.createElement("div");
    detailsBody.className = "accounts-login-body";

    const registerRow = document.createElement("div");
    registerRow.className = "accounts-login-row";

    const registerLabel = document.createElement("span");
    registerLabel.className = "accounts-login-label";
    registerLabel.textContent = "Registered with";

    const registerValue = document.createElement("span");
    registerValue.className = "accounts-login-value";
    if (user.registrationIp) {
      const place = user.registrationLocation
        ? `${user.registrationLocation} · `
        : "";
      registerValue.textContent = `${place}${user.registrationIp}${
        user.registrationAt ? ` · ${formatDateTime(user.registrationAt)}` : ""
      }`;
    } else {
      registerValue.textContent =
        "No registration IP yet. It is saved the next time this account signs in with Kick.";
    }

    registerRow.append(registerLabel, registerValue);
    detailsBody.append(registerRow);

    if (user.lastLoginIp) {
      const lastRow = document.createElement("div");
      lastRow.className = "accounts-login-row";

      const lastLabel = document.createElement("span");
      lastLabel.className = "accounts-login-label";
      lastLabel.textContent = "Last login";

      const lastValue = document.createElement("span");
      lastValue.className = "accounts-login-value";
      const place = user.lastLoginLocation ? `${user.lastLoginLocation} · ` : "";
      lastValue.textContent = `${place}${user.lastLoginIp}${
        user.lastLoginAt ? ` · ${formatDateTime(user.lastLoginAt)}` : ""
      }`;

      lastRow.append(lastLabel, lastValue);
      detailsBody.append(lastRow);
    }

    const history = user.loginHistory || [];
    if (history.length > 0) {
      const historyLabel = document.createElement("p");
      historyLabel.className = "accounts-login-history-label";
      historyLabel.textContent = "Login history";
      detailsBody.append(historyLabel);

      const historyList = document.createElement("ul");
      historyList.className = "accounts-login-history";

      [...history].reverse().forEach((entry) => {
        const historyItem = document.createElement("li");
        const place = [entry.city, entry.region, entry.country]
          .filter(Boolean)
          .join(", ");
        const ipLabel = entry.ip || "IP unavailable";
        historyItem.textContent = `${ipLabel}${
          place ? ` · ${place}` : ""
        } · ${formatDateTime(entry.at)}`;
        historyList.append(historyItem);
      });

      detailsBody.append(historyList);
    }

    details.append(summary, detailsBody);

    main.append(player, meta, details);
    item.append(rank, main);
    list.append(item);
  });
}

function renderFilteredAccounts() {
  renderAltClusters();
  renderAccounts(filterUsers(allUsers, searchQuery));
}

function updateSearchControls() {
  const clearBtn = document.getElementById("accounts-search-clear");
  const hasQuery = Boolean(searchQuery.trim());
  clearBtn?.classList.toggle("is-hidden", !hasQuery);
}

async function setAccountAffGranted(kickUserId, granted, button) {
  if (button) button.disabled = true;
  setAccountsStatus(granted ? "Granting AFF..." : "Revoking AFF...");

  try {
    const response = await fetch("/api/users/aff-grant", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kickUserId, granted }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      setAccountsStatus(
        response.ok
          ? "Could not update AFF status."
          : `Could not update AFF status (${response.status}).`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      setAccountsStatus(data.error || "Could not update AFF status.", "error");
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus(
      granted ? "AFF granted." : "AFF revoked.",
      "success"
    );
    renderFilteredAccounts();
  } catch {
    setAccountsStatus("Could not update AFF status.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function setAccountBanned(kickUserId, banned, button) {
  if (button) button.disabled = true;
  setAccountsStatus(banned ? "Banning account..." : "Unbanning account...");

  try {
    const response = await fetch("/api/users/ban", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kickUserId, banned }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      setAccountsStatus(
        response.ok
          ? "Could not update ban status."
          : `Could not update ban status (${response.status}).`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      setAccountsStatus(data.error || "Could not update ban status.", "error");
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus(
      banned
        ? "Account banned."
        : "Account unbanned. It will not be flagged as an alt.",
      "success"
    );
    renderFilteredAccounts();
  } catch {
    setAccountsStatus("Could not update ban status.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function removeAccount(kickUserId, username, button) {
  const label = username || "this account";
  if (
    !window.confirm(
      `Remove ${label}? This deletes their site account record. They can create a new one if they sign in again.`
    )
  ) {
    return;
  }

  if (button) button.disabled = true;
  setAccountsStatus("Removing account...");

  try {
    const response = await fetch("/api/users/remove", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kickUserId }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      setAccountsStatus(
        response.ok
          ? "Could not remove account."
          : `Could not remove account (${response.status}).`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      setAccountsStatus(data.error || "Could not remove account.", "error");
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus(`Removed ${label}.`, "success");
    renderFilteredAccounts();
  } catch {
    setAccountsStatus("Could not remove account.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

async function setAccountStakeUsername(kickUserId, stakeUsername, saveButton, cancelButton) {
  if (saveButton) saveButton.disabled = true;
  if (cancelButton) cancelButton.disabled = true;
  setAccountsStatus("Updating Thrill username...");

  try {
    const response = await fetch("/api/users/set-stake", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kickUserId, stakeUsername }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      setAccountsStatus(
        response.ok
          ? "Could not update Thrill username."
          : `Could not update Thrill username (${response.status}).`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      setAccountsStatus(
        data.error || "Could not update Thrill username.",
        "error"
      );
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus("Thrill username updated.", "success");
    renderFilteredAccounts();
  } catch {
    setAccountsStatus("Could not update Thrill username.", "error");
  } finally {
    if (saveButton) saveButton.disabled = false;
    if (cancelButton) cancelButton.disabled = false;
  }
}

async function awardAccountPoints(kickUserId, amountValue, button) {
  const amount = Number(amountValue);
  if (!Number.isFinite(amount) || amount === 0) {
    setAccountsStatus("Enter a non-zero FunCoins amount.", "error");
    return;
  }

  if (button) button.disabled = true;
  setAccountsStatus(amount > 0 ? "Awarding FunCoins..." : "Adjusting FunCoins...");

  try {
    const response = await fetch("/api/points/award", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kickUserId, amount }),
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      setAccountsStatus(
        response.ok
          ? "Could not update FunCoins."
          : `Could not update FunCoins (${response.status}).`,
        "error"
      );
      return;
    }

    if (!response.ok) {
      setAccountsStatus(data.error || "Could not update FunCoins.", "error");
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus(
      `FunCoins updated. Balance: ${data.balance?.points ?? 0}.`,
      "success"
    );
    renderFilteredAccounts();
  } catch {
    setAccountsStatus("Could not update FunCoins.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

function paintAffiliateRoster(data) {
  const text = document.getElementById("affiliate-roster-text");
  const count = document.getElementById("affiliate-roster-count");
  const meta = document.getElementById("affiliate-roster-meta");
  const code = document.getElementById("affiliate-roster-code");
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const usernames = entries
    .map((entry) => String(entry.username || "").trim())
    .filter(Boolean);

  if (code && data?.affiliateCode) {
    code.textContent = data.affiliateCode;
  }
  if (text && document.activeElement !== text) {
    text.value = usernames.join("\n");
  }
  if (count) {
    count.textContent = `${usernames.length} username${
      usernames.length === 1 ? "" : "s"
    }`;
  }
  if (meta) {
    const source = data?.source ? ` · ${data.source}` : "";
    const updated = data?.updatedAt ? ` · updated ${formatDateTime(data.updatedAt)}` : "";
    meta.textContent = `${data?.affiliateSite || "liqd"} / ${
      data?.affiliateCode || "CaptainBonk"
    }${source}${updated}`;
  }
}

async function loadAffiliateRoster() {
  if (!currentUser?.isAdmin) return;
  try {
    const response = await fetch("/api/users/affiliate-roster", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not load AFF roster.");
    }
    paintAffiliateRoster(data);
  } catch (error) {
    const meta = document.getElementById("affiliate-roster-meta");
    if (meta) meta.textContent = error.message || "Could not load AFF roster.";
  }
}

async function saveAffiliateRoster() {
  const text = document.getElementById("affiliate-roster-text");
  const button = document.getElementById("affiliate-roster-save");
  if (!text) return;
  if (button) button.disabled = true;
  try {
    const response = await fetch("/api/users/affiliate-roster", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ text: text.value }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not save AFF roster.");
    }
    paintAffiliateRoster(data);
    await loadAccounts();
    const badgeNote =
      typeof data.badgesUpdated === "number" && data.badgesUpdated > 0
        ? ` Updated AFF on ${data.badgesUpdated} linked account${
            data.badgesUpdated === 1 ? "" : "s"
          }.`
        : data.badgesOnRoster
          ? ` ${data.badgesOnRoster} linked account${
              data.badgesOnRoster === 1 ? "" : "s"
            } already matched the roster.`
          : "";
    setAccountsStatus(
      `Saved ${data.count || 0} LIQD AFF usernames for code ${
        data.affiliateCode || "CaptainBonk"
      }.${badgeNote}`,
      "success"
    );
  } catch (error) {
    setAccountsStatus(error.message || "Could not save AFF roster.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

function resolveAffiliateSyncApiBase() {
  return window.location.origin.replace(/\/$/, "");
}

function resolveAffiliateOpenerOrigins() {
  const origins = new Set([window.location.origin]);
  try {
    const host = window.location.hostname.replace(/^www\./, "");
    if (host && host !== "localhost" && !host.endsWith(".localhost")) {
      origins.add(`https://${host}`);
      origins.add(`https://www.${host}`);
    }
  } catch {
    // ignore
  }
  return [...origins];
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Clipboard copy failed.");
  return true;
}

function showAffiliateSyncScript(script, message) {
  const box = document.getElementById("affiliate-roster-sync-box");
  const status = document.getElementById("affiliate-roster-sync-status");
  const area = document.getElementById("affiliate-roster-sync-script");
  box?.classList.remove("is-hidden");
  if (status) status.textContent = message || "";
  if (area) area.value = script || "";
}

function hideAffiliateSyncScript() {
  document.getElementById("affiliate-roster-sync-box")?.classList.add("is-hidden");
}

function isAffiliateSyncMessageOrigin(origin) {
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
    return (
      host === "liqd.com" ||
      host.endsWith(".liqd.com") ||
      host === "liqd.gg" ||
      host.endsWith(".liqd.gg") ||
      host === "thrill.com" ||
      host.endsWith(".thrill.com") ||
      host === "affilka.com" ||
      host.endsWith(".affilka.com") ||
      host.includes("affilka") ||
      host.includes("partner")
    );
  } catch {
    return false;
  }
}

function buildThrillAffiliateSyncScript({ token, apiBase, openerOrigins }) {
  const importUrl = `${apiBase}/api/users/affiliate-roster/import-sync`;
  const allowedOpeners = Array.isArray(openerOrigins)
    ? openerOrigins
    : [openerOrigins].filter(Boolean);

  return `(async () => {
  const token = ${JSON.stringify(token)};
  const importUrl = ${JSON.stringify(importUrl)};
  const openerOrigins = ${JSON.stringify(allowedOpeners)};
  const lockKey = "__cbAffSyncLock_" + token.slice(0, 12);
  if (window[lockKey]) {
    console.warn("LIQD affiliate sync already running for this token.");
    return;
  }
  window[lockKey] = true;

  const notify = (source, extra = {}) => {
    const target = openerOrigins[0] || "*";
    try {
      if (!window.opener || window.opener.closed) return;
      window.opener.postMessage({ source, token, ...extra }, target);
    } catch {}
  };

  const BLOCKED = new Set([
    "liqd", "thrill", "captainbonk", "admin", "profile", "affiliates", "affiliate",
    "dashboard", "reports", "statistics", "players", "player", "username",
    "account", "accounts", "referrals", "referral", "campaign", "campaigns",
    "total", "active", "inactive", "deposit", "deposits", "ngr", "ftd",
    "visits", "click", "clicks", "home", "casino", "slots", "live", "null",
    "undefined", "true", "false", "bonus", "email", "country", "status",
    "date", "registered", "registration", "currency", "currencies", "crypto",
    "wallet", "balance", "balances", "fiat", "token", "tokens", "coin",
    "coins", "asset", "assets", "cash", "money", "credit", "debit", "visa",
    "mastercard", "usd", "eur", "gbp", "cad", "aud", "jpy", "cny", "inr",
    "brl", "mxn", "rub", "try", "pln", "sek", "nok", "dkk", "chf", "nzd",
    "zar", "btc", "xbt", "eth", "ltc", "bch", "xrp", "xlm", "ada", "dot",
    "sol", "trx", "doge", "shib", "matic", "polygon", "avax", "link", "uni",
    "atom", "near", "apt", "arb", "op", "ton", "sui", "pepe", "usdt", "usdc",
    "busd", "dai", "tusd", "usdd", "fdusd", "pyusd", "bnb", "wbtc", "steth",
  ]);

  const looksLikeUsername = (value) => {
    const name = String(value || "").trim();
    if (!/^[A-Za-z0-9_]{3,24}$/.test(name)) return false;
    if (BLOCKED.has(name.toLowerCase())) return false;
    if (/^\\d+$/.test(name)) return false;
    // SoftSwiss currency tickers are usually short ALL-CAPS codes.
    if (/^[A-Z]{2,6}$/.test(name) && name === name.toUpperCase()) return false;
    return true;
  };

  // Strict account-username keys only — never currency "name"/"code"/"player".
  const STRING_USERNAME_KEYS = new Set([
    "username", "user_name", "userName", "nick", "nickname", "login",
    "player_name", "playerName", "player_username", "playerUsername",
    "referred_username", "referredUsername", "referral_username",
    "referralUsername", "account_username", "accountUsername",
  ]);

  const SKIP_OBJECT_KEYS = /^(currenc|crypto|wallet|balance|payment|asset|coin|ticker|code|symbol)/i;

  const collectUsernamesFromJson = (value, out, depth = 0) => {
    if (depth > 14 || value == null) return;
    if (Array.isArray(value)) {
      for (const item of value) collectUsernamesFromJson(item, out, depth + 1);
      return;
    }
    if (typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (SKIP_OBJECT_KEYS.test(key)) continue;
      if (
        STRING_USERNAME_KEYS.has(key) &&
        typeof child === "string" &&
        looksLikeUsername(child)
      ) {
        out.add(child.trim());
      } else if (child && typeof child === "object") {
        collectUsernamesFromJson(child, out, depth + 1);
      }
    }
  };

  const ingestJsonText = (text, out) => {
    if (!text || text.length < 2) return 0;
    const before = out.size;
    try {
      collectUsernamesFromJson(JSON.parse(text), out);
    } catch {}
    return out.size - before;
  };

  const captured = new Set();
  const hitUrls = new Set();
  const rememberHitUrl = (url) => {
    const value = String(url || "").trim();
    if (!value) return;
    if (/currenc|crypto|wallet|balance|payment|cashier|deposit|withdraw|game|slot|catalog/i.test(value)) {
      return;
    }
    if (
      /affiliate|affil|referral|referred|players|player|partner|report|statistic|graphql/i.test(
        value
      )
    ) {
      hitUrls.add(value);
    }
  };

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const response = await originalFetch(...args);
    try {
      const requestUrl =
        typeof args[0] === "string"
          ? args[0]
          : args[0]?.url || response.url || "";
      const clone = response.clone();
      const type = String(clone.headers.get("content-type") || "");
      if (type.includes("json") || type.includes("text") || !type) {
        const text = await clone.text();
        const added = ingestJsonText(text, captured);
        if (added > 0) rememberHitUrl(requestUrl || response.url);
      }
    } catch {}
    return response;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (...args) {
    this.__cbAffUrl = args[1];
    return originalOpen.apply(this, args);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      try {
        if (typeof this.responseText === "string") {
          const added = ingestJsonText(this.responseText, captured);
          if (added > 0) rememberHitUrl(this.__cbAffUrl);
        }
      } catch {}
    });
    return originalSend.apply(this, args);
  };

  const withPageParams = (url, page, perPage) => {
    try {
      const next = new URL(url, location.origin);
      if (next.searchParams.has("page")) next.searchParams.set("page", String(page));
      else if (next.searchParams.has("p")) next.searchParams.set("p", String(page));
      else next.searchParams.set("page", String(page));

      if (next.searchParams.has("per_page")) {
        next.searchParams.set("per_page", String(perPage));
      } else if (next.searchParams.has("perPage")) {
        next.searchParams.set("perPage", String(perPage));
      } else if (next.searchParams.has("limit")) {
        next.searchParams.set("limit", String(perPage));
      } else {
        next.searchParams.set("per_page", String(perPage));
      }

      if (next.searchParams.has("offset")) {
        next.searchParams.set("offset", String((page - 1) * perPage));
      }
      return next.toString();
    } catch {
      return null;
    }
  };

  const fetchJsonUsernames = async (url, out) => {
    try {
      const response = await originalFetch(url, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) return 0;
      return ingestJsonText(await response.text(), out);
    } catch {
      return 0;
    }
  };

  const paginateUrl = async (url, out) => {
    let totalAdded = 0;
    let stagnant = 0;
    for (let page = 1; page <= 80; page += 1) {
      const paged = withPageParams(url, page, 100);
      if (!paged) break;
      const before = out.size;
      const added = await fetchJsonUsernames(paged, out);
      totalAdded += added;
      if (out.size === before) {
        stagnant += 1;
        if (page === 1) {
          // Some endpoints ignore page params — one plain fetch is enough.
          break;
        }
        if (stagnant >= 2) break;
      } else {
        stagnant = 0;
      }
      notify("cb-aff-sync-progress", {
        message: "Loaded " + out.size + " usernames (page " + page + ")…",
      });
    }
    return totalAdded;
  };

  const probeKnownApis = async (out) => {
    const paths = [
      "/api/affiliate/players",
      "/api/affiliate/referrals",
      "/api/affiliate/users",
      "/api/affiliates/players",
      "/api/affiliates/referrals",
      "/api/v1/affiliate/players",
      "/api/v2/affiliate/players",
      "/api/profile/affiliates",
      "/api/user/affiliates",
      "/api/player/referrals",
      "/api/player/affiliates",
      "/api/users/referrals",
      "/api/client/players",
      "/api/client/statistics/players",
      "/api/reports/players",
      "/frontend_api/client/players",
      "/frontend_api/reports/players",
      "/frontend_api/client/statistics/players",
    ];
    for (const path of paths) {
      const before = out.size;
      await paginateUrl(path, out);
      if (out.size > before) {
        console.log("LIQD AFF API hit:", path, out.size - before, "→", out.size);
        rememberHitUrl(path);
      }
    }

    const gqlEndpoint = location.origin.replace(/\\/$/, "") + "/_api/graphql";
    const queries = [
      "query { currentUser { id username referredUsers { id username nick nickname login } referrals { id username nick nickname login } } }",
      "query { player { id username referrals { id username nick nickname login } } }",
    ];
    for (const query of queries) {
      try {
        const response = await originalFetch(gqlEndpoint, {
          method: "POST",
          credentials: "include",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: JSON.stringify({ query }),
        });
        if (!response.ok) continue;
        const added = ingestJsonText(await response.text(), out);
        if (added) console.log("LIQD AFF GraphQL hit", added);
      } catch {}
    }
  };

  const collectFromNetworkHistory = async (out) => {
    const entries = performance.getEntriesByType("resource") || [];
    const urls = entries
      .map((entry) => String(entry.name || ""))
      .filter((url) =>
        /affiliate|affil|referral|referred|players|partner|report|statistic/i.test(
          url
        )
      )
      .filter(
        (url) =>
          !/currenc|crypto|wallet|balance|payment|cashier|deposit|withdraw|game|slot|catalog/i.test(
            url
          )
      )
      .filter((url, index, list) => list.indexOf(url) === index)
      .slice(0, 40);

    for (const url of urls) {
      const before = out.size;
      await paginateUrl(url, out);
      if (out.size > before) rememberHitUrl(url);
    }
  };

  const headerLooksLikeUsername = (text) =>
    /user\\s*name|username|player\\s*name|nick(name)?|^login$/i.test(
      String(text || "").trim()
    );

  const collectFromUsernameColumns = (out) => {
    const tables = [...document.querySelectorAll("table,[role='table']")];
    for (const table of tables) {
      const rows = [...table.querySelectorAll("tr,[role='row']")];
      if (rows.length < 2) continue;
      const headerRow = rows[0];
      const headers = [...headerRow.children].map((cell) =>
        String(cell.textContent || "").trim()
      );
      const usernameCols = [];
      headers.forEach((header, index) => {
        if (headerLooksLikeUsername(header)) usernameCols.push(index);
      });
      if (!usernameCols.length) continue;
      for (const col of usernameCols) {
        for (const row of rows.slice(1)) {
          const text = String(row.children[col]?.textContent || "").trim();
          if (looksLikeUsername(text)) out.add(text);
        }
      }
    }
  };

  const collectFromDomHints = (out) => {
    for (const el of document.querySelectorAll(
      "[data-username],[data-user-name],[data-nick],[data-nickname]"
    )) {
      for (const attr of [
        "data-username",
        "data-user-name",
        "data-nick",
        "data-nickname",
      ]) {
        const value = el.getAttribute(attr);
        if (looksLikeUsername(value)) out.add(value.trim());
      }
    }
    for (const link of document.querySelectorAll("a[href]")) {
      const href = String(link.getAttribute("href") || "");
      const match = href.match(
        /\\/(?:user|player|profile|users|players)\\/([A-Za-z0-9_]{3,24})(?:\\/|$|\\?)/i
      );
      if (match && looksLikeUsername(match[1])) out.add(match[1]);
    }
  };

  const collectFromSelection = (out) => {
    const selected = String(window.getSelection?.()?.toString() || "");
    if (!selected.trim()) return;
    for (const part of selected.split(/[\\s,;|\\t]+/)) {
      if (looksLikeUsername(part)) out.add(part.trim());
    }
  };

  const clickPagination = () => {
    const candidates = [
      ...document.querySelectorAll(
        "button, a, [role='button'], .pagination a, .pagination button"
      ),
    ];
    const next = candidates.find((el) => {
      if (el.disabled || el.getAttribute("aria-disabled") === "true") return false;
      const label = String(
        el.getAttribute("aria-label") || el.textContent || ""
      )
        .trim()
        .toLowerCase();
      return (
        label === "next" ||
        label === ">" ||
        label === "›" ||
        label === "»" ||
        label.includes("next page") ||
        /^next\\b/.test(label)
      );
    });
    if (!next) return false;
    next.click();
    return true;
  };

  const uploadViaOpener = (usernames) =>
    new Promise((resolve, reject) => {
      if (!window.opener || window.opener.closed) {
        reject(new Error("no opener"));
        return;
      }
      const onAck = (event) => {
        if (openerOrigins.length && !openerOrigins.includes(event.origin)) return;
        if (event.data?.source !== "cb-aff-sync-ack" || event.data.token !== token) {
          return;
        }
        window.removeEventListener("message", onAck);
        if (event.data.ok) resolve(event.data);
        else reject(new Error(event.data.error || "Upload failed"));
      };
      window.addEventListener("message", onAck);
      notify("cb-aff-sync", { usernames });
      setTimeout(() => {
        window.removeEventListener("message", onAck);
        reject(
          new Error(
            "Accounts tab did not acknowledge upload (keep the CaptainBonk Accounts tab open)."
          )
        );
      }, 120000);
    });

  const uploadViaFetch = async (usernames) => {
    const response = await originalFetch(importUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ token, usernames }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not upload affiliate roster.");
    }
    return data;
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  try {
    const host = location.hostname.replace(/^www\\./, "").toLowerCase();
    const allowedHost =
      /liqd\\.(com|gg)$/i.test(host) ||
      /thrill\\.(com|gg)$/i.test(host) ||
      host.includes("affilka") ||
      host.includes("partner");
    if (!allowedHost) {
      throw new Error(
        "Run this on liqd.com Affiliates (or the Affilka/partners iframe URL) while signed in."
      );
    }

    const frames = [...document.querySelectorAll("iframe")]
      .map((frame) => String(frame.src || "").trim())
      .filter(Boolean);
    if (frames.length) {
      console.warn(
        "Page has iframes. If the player list is inside one, open that URL and paste the script there:",
        frames
      );
    }

    notify("cb-aff-sync-progress", {
      message: "Collecting all LIQD affiliate usernames…",
    });

    const found = new Set();
    await probeKnownApis(found);
    await collectFromNetworkHistory(found);
    for (const name of captured) found.add(name);

    console.log(
      "CaptainBonk AFF sync: paging through Affiliates. Leave this tab open."
    );

    // Keep collecting for a while and walk UI pages — do not stop at first page (~10–25 rows).
    let lastCount = found.size;
    let stagnantRounds = 0;
    for (let i = 0; i < 40; i += 1) {
      await wait(700);
      for (const name of captured) found.add(name);
      collectFromUsernameColumns(found);
      collectFromDomHints(found);
      collectFromSelection(found);

      const clicked = clickPagination();
      if (clicked) {
        await wait(900);
        for (const name of captured) found.add(name);
        collectFromUsernameColumns(found);
      }

      notify("cb-aff-sync-progress", {
        message: "Collecting usernames… " + found.size + " so far",
      });

      if (found.size === lastCount) {
        stagnantRounds += 1;
        if (stagnantRounds >= 6 && found.size > 0 && !clicked) break;
      } else {
        stagnantRounds = 0;
        lastCount = found.size;
      }
    }

    // Paginate every API URL that produced usernames during the wait.
    for (const url of [...hitUrls]) {
      await paginateUrl(url, found);
    }

    for (const name of captured) found.add(name);
    collectFromUsernameColumns(found);
    collectFromDomHints(found);
    collectFromSelection(found);

    const usernames = [...found].sort((a, b) => a.localeCompare(b));
    if (!usernames.length) {
      throw new Error(
        "No account usernames found. Open the player/username list on Affiliates, set rows-per-page high, then paste this script again. Or copy the username column and use Paste usernames on Accounts."
      );
    }

    notify("cb-aff-sync-progress", {
      message: "Uploading " + usernames.length + " account usernames…",
    });

    let data;
    try {
      data = await uploadViaOpener(usernames);
      console.log("Uploaded via Accounts tab (bypasses LIQD CSP).");
    } catch (openerError) {
      console.warn(
        "Opener upload unavailable (" +
          (openerError.message || openerError) +
          "). Trying direct fetch…"
      );
      try {
        data = await uploadViaFetch(usernames);
      } catch (fetchError) {
        throw new Error(
          (fetchError?.message || "Upload failed") +
            " — keep the CaptainBonk Accounts tab open, or copy usernames and use Paste usernames."
        );
      }
    }

    console.log(
      "Synced " + (data.count || usernames.length) + " account usernames:",
      usernames
    );
    notify("cb-aff-sync-complete", {
      count: data.count || usernames.length,
      usernames,
    });
    alert(
      "Synced " +
        (data.count || usernames.length) +
        " LIQD account usernames to CaptainBonk."
    );
  } catch (error) {
    console.error(error);
    notify("cb-aff-sync-failed", {
      message: error?.message || String(error) || "Affiliate sync failed.",
    });
    alert(error?.message || "Affiliate sync failed.");
  } finally {
    window.fetch = originalFetch;
    XMLHttpRequest.prototype.open = originalOpen;
    XMLHttpRequest.prototype.send = originalSend;
    window[lockKey] = false;
  }
})();`;
}

const affiliateSyncCompletionWaiters = new Map();
let affiliateSyncMessageBound = false;

function resolveAffiliateSyncCompletion(token, payload) {
  const resolve = affiliateSyncCompletionWaiters.get(token);
  if (!resolve) return;
  affiliateSyncCompletionWaiters.delete(token);
  resolve(payload);
}

async function pollAffiliateSyncToken(token, { timeoutMs = 15 * 60 * 1000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const response = await fetch(
      `/api/users/affiliate-roster/sync-status?token=${encodeURIComponent(token)}`,
      { credentials: "same-origin", cache: "no-store" }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Could not check affiliate sync status.");
    }
    if (data.complete) {
      if (data.error) throw new Error(data.error);
      return data;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error("Affiliate sync timed out. Paste the script in the LIQD console and try again.");
}

function waitForAffiliateSyncCompletion(token) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (affiliateSyncCompletionWaiters.has(token)) {
        affiliateSyncCompletionWaiters.delete(token);
        reject(
          new Error(
            "Affiliate sync timed out. Paste the script in the LIQD console and try again."
          )
        );
      }
    }, 15 * 60 * 1000);

    affiliateSyncCompletionWaiters.set(token, (payload) => {
      clearTimeout(timeout);
      if (payload?.error) reject(new Error(payload.error));
      else resolve(payload);
    });
  });
}

function ensureAffiliateSyncMessageListener() {
  if (affiliateSyncMessageBound) return;
  affiliateSyncMessageBound = true;

  window.addEventListener("message", (event) => {
    if (!isAffiliateSyncMessageOrigin(event.origin)) return;
    const data = event.data;
    if (!data?.token) return;

    if (data.source === "cb-aff-sync-progress" && data.message) {
      setAccountsStatus(data.message, "");
      const status = document.getElementById("affiliate-roster-sync-status");
      if (status) status.textContent = data.message;
      return;
    }

    if (data.source === "cb-aff-sync-failed") {
      const message = data.message || "Affiliate sync failed.";
      setAccountsStatus(message, "error");
      resolveAffiliateSyncCompletion(data.token, { error: message });
      return;
    }

    if (data.source === "cb-aff-sync-complete") {
      resolveAffiliateSyncCompletion(data.token, {
        complete: true,
        count: data.count,
        usernames: data.usernames,
      });
      return;
    }

    // CSP-safe upload path: LIQD posts usernames here; Accounts POSTs to our API.
    if (data.source !== "cb-aff-sync" || !Array.isArray(data.usernames)) {
      return;
    }

    void (async () => {
      try {
        setAccountsStatus(
          `Receiving ${data.usernames.length} LIQD usernames…`
        );
        const response = await fetch("/api/users/affiliate-roster/import-sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: data.token,
            usernames: data.usernames,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(result.error || "Could not import affiliate roster.");
        }

        await loadAffiliateRoster();
        await loadAccounts();
        hideAffiliateSyncScript();
        const badgeNote =
          typeof result.badgesUpdated === "number" && result.badgesUpdated > 0
            ? ` AFF granted to ${result.badgesUpdated} linked account${
                result.badgesUpdated === 1 ? "" : "s"
              }.`
            : "";
        setAccountsStatus(
          `Synced ${result.count || data.usernames.length} LIQD affiliate usernames.${badgeNote}`,
          "success"
        );

        event.source?.postMessage(
          {
            source: "cb-aff-sync-ack",
            token: data.token,
            ok: true,
            count: result.count,
          },
          event.origin
        );
        resolveAffiliateSyncCompletion(data.token, {
          complete: true,
          count: result.count || data.usernames.length,
          badgesUpdated: result.badgesUpdated || 0,
        });
      } catch (error) {
        // Ack failure only — let the LIQD script fall back to direct fetch.
        event.source?.postMessage(
          {
            source: "cb-aff-sync-ack",
            token: data.token,
            ok: false,
            error: error.message || "Import failed",
          },
          event.origin
        );
      }
    })();
  });
}

async function syncAffiliateRosterFromApi() {
  setAccountsStatus("Loading the LIQD partner leaderboard…");
  const response = await fetch("/api/users/affiliate-roster/sync-api", {
    method: "POST",
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok) {
    paintAffiliateRoster(data);
    await loadAccounts();
    setAccountsStatus(
      `Loaded ${data.count || 0} LIQD AFF usernames from the partner leaderboard.`,
      "success"
    );
    return;
  }
  if (data.keyMissing) {
    await startThrillAffiliateSync();
    return;
  }
  throw new Error(data.error || "Could not load the LIQD partner leaderboard.");
}

async function startThrillAffiliateSync() {
  ensureAffiliateSyncMessageListener();
  setAccountsStatus("Preparing LIQD affiliate sync…");
  hideAffiliateSyncScript();

  const tokenResponse = await fetch("/api/users/affiliate-roster/sync-token", {
    method: "POST",
    credentials: "same-origin",
  });
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || !tokenData.token) {
    throw new Error(
      tokenData.error || "Could not start sync. Sign in as admin and try again."
    );
  }

  const script = buildThrillAffiliateSyncScript({
    token: tokenData.token,
    apiBase: resolveAffiliateSyncApiBase(),
    openerOrigins: resolveAffiliateOpenerOrigins(),
  });

  const liqdWindow = window.open(
    "https://liqd.com/profile?tab=Affiliates",
    "_blank"
  );

  let copied = false;
  try {
    await copyTextToClipboard(script);
    copied = true;
  } catch {
    copied = false;
  }

  const help = liqdWindow
    ? copied
      ? "LIQD Affiliates opened and script copied. Open the player/username list, set rows-per-page high if available, then F12 → Console → paste → Enter. Keep this Accounts tab open while it pages through all names."
      : "LIQD Affiliates opened. Copy the script below, paste it in the LIQD console on the player list, then wait here."
    : "Popup blocked. Open https://liqd.com/profile?tab=Affiliates yourself, then paste the script in the console.";

  showAffiliateSyncScript(script, help);
  setAccountsStatus(help);

  const status = await Promise.race([
    pollAffiliateSyncToken(tokenData.token),
    waitForAffiliateSyncCompletion(tokenData.token),
  ]);

  if (status?.error) {
    throw new Error(status.error);
  }

  await loadAffiliateRoster();
  await loadAccounts();
  hideAffiliateSyncScript();
  const count = Number(status.count) || 0;
  const badgesUpdated = Number(status.badgesUpdated) || 0;
  const badgeNote =
    badgesUpdated > 0
      ? ` AFF granted to ${badgesUpdated} linked account${
          badgesUpdated === 1 ? "" : "s"
        }.`
      : "";
  setAccountsStatus(
    `Synced ${count} LIQD affiliate username${count === 1 ? "" : "s"} from the Affiliates dashboard.${badgeNote}`,
    "success"
  );
}

function filterAffiliateUsernameList(values) {
  const blockedPaste = new Set([
    "btc",
    "eth",
    "usdt",
    "usdc",
    "sol",
    "ltc",
    "xrp",
    "doge",
    "bnb",
    "usd",
    "eur",
    "liqd",
    "thrill",
    "captainbonk",
    "admin",
    "username",
    "player",
    "affiliate",
  ]);
  const seen = new Set();
  const out = [];
  for (const raw of values) {
    const value = String(raw || "").trim();
    if (!/^[A-Za-z0-9_]{3,24}$/.test(value)) continue;
    if (blockedPaste.has(value.toLowerCase())) continue;
    if (/^[A-Z]{2,6}$/.test(value) && value === value.toUpperCase()) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

async function clearAffiliateRoster() {
  const area = document.getElementById("affiliate-roster-text");
  if (!area) throw new Error("AFF roster box not found.");
  if (
    !window.confirm(
      "Clear the entire LIQD AFF roster? You can paste a fresh username list afterward."
    )
  ) {
    return;
  }
  area.value = "";
  hideAffiliateSyncScript();
  const response = await fetch("/api/users/affiliate-roster", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ usernames: [], source: "manual-clear" }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Could not clear AFF roster.");
  }
  paintAffiliateRoster(data);
  await loadAccounts();
  setAccountsStatus("AFF roster cleared. Paste usernames to rebuild it.", "success");
}

async function pasteAffiliateUsernamesFromClipboard() {
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch {
    throw new Error(
      "Could not read clipboard. Paste usernames into the AFF roster box and click Save."
    );
  }

  const area = document.getElementById("affiliate-roster-text");
  if (!area) throw new Error("AFF roster box not found.");

  const incoming = filterAffiliateUsernameList(
    String(text || "").split(/[\s,;|\t]+/)
  );

  if (!incoming.length) {
    throw new Error(
      "Clipboard has no usernames. Copy the username column from LIQD Affiliates, then try again."
    );
  }

  // Replace the whole roster — restart clean instead of merging junk.
  area.value = incoming.join("\n");
  await saveAffiliateRoster();
}

async function loadAccounts() {
  if (!currentUser?.isAdmin) {
    renderAccessState();
    return;
  }

  setAccountsStatus("Loading accounts...");

  try {
    const response = await fetch("/api/users", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await response.json();

    if (!response.ok) {
      setAccountsStatus(data.error || "Could not load accounts.", "error");
      return;
    }

    allUsers = data.users || [];
    altClusters = data.altClusters || [];
    setAccountsStatus("");
    renderFilteredAccounts();
    updateSearchControls();
    await loadAffiliateRoster();
  } catch {
    setAccountsStatus("Could not load accounts.", "error");
  }
}

function initSearch() {
  const searchInput = document.getElementById("accounts-search");
  const clearBtn = document.getElementById("accounts-search-clear");
  const affToggle = document.getElementById("accounts-filter-aff");
  const subToggle = document.getElementById("accounts-filter-sub");

  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value;
    updateSearchControls();
    renderFilteredAccounts();
  });

  clearBtn?.addEventListener("click", () => {
    searchQuery = "";
    if (searchInput) {
      searchInput.value = "";
      searchInput.focus();
    }
    updateSearchControls();
    renderFilteredAccounts();
  });

  affToggle?.addEventListener("click", () => {
    filterAffOnly = !filterAffOnly;
    affToggle.classList.toggle("is-active", filterAffOnly);
    affToggle.setAttribute("aria-pressed", filterAffOnly ? "true" : "false");
    renderFilteredAccounts();
  });

  subToggle?.addEventListener("click", () => {
    filterSubOnly = !filterSubOnly;
    subToggle.classList.toggle("is-active", filterSubOnly);
    subToggle.setAttribute("aria-pressed", filterSubOnly ? "true" : "false");
    renderFilteredAccounts();
  });

  document
    .getElementById("affiliate-roster-save")
    ?.addEventListener("click", () => {
      void saveAffiliateRoster();
    });
  document
    .getElementById("affiliate-roster-refresh")
    ?.addEventListener("click", () => {
      void loadAffiliateRoster();
    });
  document
    .getElementById("affiliate-roster-sync-liqd")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await syncAffiliateRosterFromApi();
      } catch (error) {
        setAccountsStatus(
          error.message || "Could not sync LIQD affiliates.",
          "error"
        );
      } finally {
        button.disabled = false;
      }
    });
  document
    .getElementById("affiliate-roster-paste")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await pasteAffiliateUsernamesFromClipboard();
      } catch (error) {
        setAccountsStatus(
          error.message || "Could not paste usernames.",
          "error"
        );
      } finally {
        button.disabled = false;
      }
    });
  document
    .getElementById("affiliate-roster-clear")
    ?.addEventListener("click", async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await clearAffiliateRoster();
      } catch (error) {
        setAccountsStatus(
          error.message || "Could not clear AFF roster.",
          "error"
        );
      } finally {
        button.disabled = false;
      }
    });
  document
    .getElementById("affiliate-roster-sync-copy")
    ?.addEventListener("click", async () => {
      const area = document.getElementById("affiliate-roster-sync-script");
      if (!area?.value) return;
      try {
        await copyTextToClipboard(area.value);
        setAccountsStatus("LIQD sync script copied.", "success");
      } catch {
        setAccountsStatus("Could not copy script. Select it manually.", "error");
      }
    });
}

window.addEventListener("auth:change", async (event) => {
  currentUser = event.detail?.user || null;
  renderAccessState();
  await loadAccounts();
});

async function initAccounts() {
  initSearch();
  ensureAffiliateSyncMessageListener();

  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store",
    });

    if (!response.ok) {
      renderAccessState();
      return;
    }

    const data = await response.json();
    currentUser = data.authenticated ? data.user : null;
    renderAccessState();
    await loadAccounts();
  } catch {
    renderAccessState();
  }
}

initAccounts();
