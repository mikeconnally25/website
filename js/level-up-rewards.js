/**
 * Official LIQD VIP ranks (cumulative wager thresholds from liqd.com VIP)
 * plus CaptainBonk streamer bonuses on matching climb points.
 */
const LIQD_LEVELS = [
  { id: "water", tier: "water", name: "Water", wager: 0 },
  { id: "bronze-1", tier: "bronze", name: "Bronze I", wager: 5_000, roman: "I" },
  {
    id: "bronze-2",
    tier: "bronze",
    name: "Bronze II",
    wager: 10_000,
    roman: "II",
    liqdBonus: 15,
    CaptainBonkBonus: 15,
  },
  { id: "bronze-3", tier: "bronze", name: "Bronze III", wager: 20_000, roman: "III" },
  { id: "silver-1", tier: "silver", name: "Silver I", wager: 35_000, roman: "I" },
  {
    id: "silver-2",
    tier: "silver",
    name: "Silver II",
    wager: 60_000,
    roman: "II",
    liqdBonus: 50,
    CaptainBonkBonus: 50,
  },
  {
    id: "silver-3",
    tier: "silver",
    name: "Silver III",
    wager: 100_000,
    roman: "III",
    liqdBonus: 100,
    CaptainBonkBonus: 75,
  },
  { id: "gold-1", tier: "gold", name: "Gold I", wager: 150_000, roman: "I" },
  {
    id: "gold-2",
    tier: "gold",
    name: "Gold II",
    wager: 230_000,
    roman: "II",
    liqdBonus: 200,
    CaptainBonkBonus: 100,
  },
  {
    id: "gold-3",
    tier: "gold",
    name: "Gold III",
    wager: 350_000,
    roman: "III",
    liqdBonus: 400,
    CaptainBonkBonus: 200,
  },
  {
    id: "sapphire-1",
    tier: "sapphire",
    name: "Sapphire I",
    wager: 500_000,
    roman: "I",
    liqdBonus: 800,
    CaptainBonkBonus: 400,
  },
  { id: "sapphire-2", tier: "sapphire", name: "Sapphire II", wager: 700_000, roman: "II" },
  { id: "sapphire-3", tier: "sapphire", name: "Sapphire III", wager: 1_000_000, roman: "III" },
  { id: "sapphire-4", tier: "sapphire", name: "Sapphire IV", wager: 1_500_000, roman: "IV" },
  {
    id: "emerald-1",
    tier: "emerald",
    name: "Emerald I",
    wager: 2_500_000,
    roman: "I",
    liqdBonus: 1600,
    CaptainBonkBonus: 800,
    reload: true,
  },
  {
    id: "emerald-2",
    tier: "emerald",
    name: "Emerald II",
    wager: 3_500_000,
    roman: "II",
    liqdBonus: 3200,
    CaptainBonkBonus: 1600,
    reload: true,
  },
  { id: "emerald-3", tier: "emerald", name: "Emerald III", wager: 5_000_000, roman: "III", reload: true },
  { id: "emerald-4", tier: "emerald", name: "Emerald IV", wager: 7_000_000, roman: "IV", reload: true },
  {
    id: "ruby-1",
    tier: "ruby",
    name: "Ruby I",
    wager: 10_000_000,
    roman: "I",
    liqdBonus: 6400,
    CaptainBonkBonus: 3200,
    reload: true,
  },
  { id: "ruby-2", tier: "ruby", name: "Ruby II", wager: 15_000_000, roman: "II", reload: true },
  { id: "ruby-3", tier: "ruby", name: "Ruby III", wager: 23_000_000, roman: "III", reload: true },
  {
    id: "ruby-4",
    tier: "ruby",
    name: "Ruby IV",
    wager: 35_000_000,
    roman: "IV",
    liqdBonus: 12800,
    CaptainBonkBonus: 6400,
    reload: true,
  },
  {
    id: "diamond-1",
    tier: "diamond",
    name: "Diamond I",
    wager: 50_000_000,
    roman: "I",
    liqdBonus: 25600,
    CaptainBonkBonus: 12800,
    reload: true,
  },
  { id: "diamond-2", tier: "diamond", name: "Diamond II", wager: 70_000_000, roman: "II", reload: true },
  {
    id: "diamond-3",
    tier: "diamond",
    name: "Diamond III",
    wager: 100_000_000,
    roman: "III",
    liqdBonus: 51200,
    CaptainBonkBonus: 20000,
    reload: true,
  },
  {
    id: "diamond-4",
    tier: "diamond",
    name: "Diamond IV",
    wager: 150_000_000,
    roman: "IV",
    liqdBonus: 102400,
    CaptainBonkBonus: 30000,
    reload: true,
  },
  {
    id: "obsidian-1",
    tier: "obsidian",
    name: "Obsidian I",
    wager: 250_000_000,
    roman: "I",
    liqdBonus: 204800,
    CaptainBonkBonus: 40000,
    reload: true,
  },
  { id: "obsidian-2", tier: "obsidian", name: "Obsidian II", wager: 350_000_000, roman: "II", reload: true },
  {
    id: "obsidian-3",
    tier: "obsidian",
    name: "Obsidian III",
    wager: 500_000_000,
    roman: "III",
    liqdBonus: 409600,
    CaptainBonkBonus: 80000,
    reload: true,
  },
  { id: "obsidian-4", tier: "obsidian", name: "Obsidian IV", wager: 700_000_000, roman: "IV", reload: true },
  {
    id: "liqd",
    tier: "liqd",
    name: "LIQD",
    wager: 1_000_000_000,
    reload: true,
  },
];

const TIER_COLORS = {
  water: { main: "#7eb6d9", glow: "#c5e7ff", deep: "#2a5570" },
  bronze: { main: "#c8844a", glow: "#f0b078", deep: "#6a3a18" },
  silver: { main: "#c8d4dc", glow: "#e8eef4", deep: "#6a7884" },
  gold: { main: "#f0c020", glow: "#ffe066", deep: "#a07810" },
  sapphire: { main: "#3f7dff", glow: "#9cbcff", deep: "#1a3a9a" },
  emerald: { main: "#2fd48a", glow: "#7dffc0", deep: "#0d6b45" },
  ruby: { main: "#f0456a", glow: "#ff8aa4", deep: "#8a1234" },
  diamond: { main: "#5ec8ff", glow: "#c5eeff", deep: "#1a6aa0" },
  obsidian: { main: "#9a8cff", glow: "#d0c8ff", deep: "#3a2878" },
  liqd: { main: "#ffe9a0", glow: "#ffffff", deep: "#b08a20" },
};

function formatUsd(value) {
  if (!Number.isFinite(value) || value <= 0) return "$0";
  if (value >= 1_000_000_000) {
    const n = value / 1_000_000_000;
    return `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(1)}B`;
  }
  if (value >= 1_000_000) {
    const n = value / 1_000_000;
    return `$${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}M`;
  }
  return `$${value.toLocaleString("en-US")}`;
}

function formatMoney(value) {
  return `$${Number(value).toLocaleString("en-US")}`;
}

function rewardCopy(level) {
  if (level.CaptainBonkBonus != null) {
    const reload = level.reload
      ? " Emerald+ may also unlock host reloads."
      : "";
    return `<strong>LIQD</strong> gives an amount based on wager and recent gameplay. <strong>CaptainBonk</strong> gives <strong>${formatMoney(
      level.CaptainBonkBonus
    )}</strong> lossback from the previous rank up.${reload}`;
  }
  if (level.wager === 0) {
    return "Starting rank on LIQD. Keep wagering under code <strong>CaptainBonk</strong> to climb.";
  }
  if (level.reload) {
    return "<strong>LIQD</strong> gives an amount based on wager and recent gameplay. <strong>CaptainBonk</strong> gives lossback from the previous rank up — open a Discord ticket when you hit this rank. Emerald+ may unlock host reloads.";
  }
  return "<strong>LIQD</strong> gives an amount based on wager and recent gameplay. <strong>CaptainBonk</strong> gives lossback from the previous rank up — open a Discord ticket when you hit this rank.";
}

function iconSvg(level) {
  const c = TIER_COLORS[level.tier] || TIER_COLORS.water;
  const uid = level.id.replace(/[^a-z0-9]/gi, "");
  const roman = level.roman
    ? `<text x="32" y="37" text-anchor="middle" fill="#061018" font-size="13" font-weight="800" font-family="Syne,system-ui,sans-serif">${level.roman}</text>`
    : "";

  if (level.tier === "water") {
    return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-g" cx="32" cy="28" r="24" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-f" x1="32" y1="10" x2="32" y2="52" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}"/><stop offset=".55" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="26" fill="url(#${uid}-g)"/>
      <path d="M32 10c8 12 16 20 16 28a16 16 0 0 1-32 0c0-8 8-16 16-28z" fill="url(#${uid}-f)" stroke="${c.glow}" stroke-width="1.2"/>
      <path d="M26 36c2 4 6 6 10 4" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>
    </svg>`;
  }

  if (level.tier === "bronze" || level.tier === "silver" || level.tier === "gold") {
    return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-g" cx="32" cy="32" r="26" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-f" x1="18" y1="10" x2="46" y2="52" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}"/><stop offset=".45" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="26" fill="url(#${uid}-g)"/>
      <path d="M32 8l6.4 13.2L54 23.2l-11 10.8 2.6 15.2L32 41.2 18.4 49.2l2.6-15.2-11-10.8 15.6-2L32 8z" fill="url(#${uid}-f)" stroke="${c.glow}" stroke-width="1.2" stroke-linejoin="round"/>
      ${roman}
    </svg>`;
  }

  if (level.tier === "sapphire" || level.tier === "emerald" || level.tier === "ruby") {
    return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-g" cx="32" cy="30" r="26" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}" stop-opacity=".5"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-f" x1="32" y1="10" x2="32" y2="54" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}"/><stop offset=".4" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="26" fill="url(#${uid}-g)"/>
      <path d="M32 8 L52 24 L44 52 L20 52 L12 24 Z" fill="url(#${uid}-f)" stroke="${c.glow}" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M32 8 L40 24 L24 24 Z" fill="#fff" opacity=".28"/>
      ${roman}
    </svg>`;
  }

  if (level.tier === "diamond") {
    return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-g" cx="32" cy="30" r="26" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}" stop-opacity=".45"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-f" x1="32" y1="8" x2="32" y2="56" gradientUnits="userSpaceOnUse">
          <stop stop-color="#f7fbff"/><stop offset=".4" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="26" fill="url(#${uid}-g)"/>
      <path d="M18 24L24.5 15.5 28.5 9.5 31 14.5 36.5 13.5 46 24 32 55.5Z" fill="url(#${uid}-f)" stroke="${c.glow}" stroke-width="1" stroke-linejoin="round"/>
      <path d="M24.5 15.5 28.5 9.5 31 14.5 36.5 13.5 28.8 24.2Z" fill="#fff" opacity=".4"/>
      ${roman}
    </svg>`;
  }

  if (level.tier === "obsidian") {
    return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-g" cx="32" cy="28" r="28" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}" stop-opacity=".45"/><stop offset="1" stop-color="${c.glow}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="${uid}-f" x1="18" y1="12" x2="46" y2="52" gradientUnits="userSpaceOnUse">
          <stop stop-color="${c.glow}"/><stop offset=".4" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="28" fill="url(#${uid}-g)"/>
      <path d="M32 9l7 11 13 2-9 9 2 13-13-7-13 7 2-13-9-9 13-2z" fill="url(#${uid}-f)" stroke="${c.glow}" stroke-width="1.2" stroke-linejoin="round"/>
      ${roman}
    </svg>`;
  }

  // LIQD top rank
  return `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="${uid}-g" cx="32" cy="32" r="28" gradientUnits="userSpaceOnUse">
        <stop stop-color="${c.glow}" stop-opacity=".7"/><stop offset=".55" stop-color="${c.main}" stop-opacity=".25"/><stop offset="1" stop-color="${c.main}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${uid}-f" x1="20" y1="12" x2="44" y2="52" gradientUnits="userSpaceOnUse">
        <stop stop-color="#fff"/><stop offset=".45" stop-color="${c.main}"/><stop offset="1" stop-color="${c.deep}"/>
      </linearGradient>
    </defs>
    <circle cx="32" cy="32" r="28" fill="url(#${uid}-g)"/>
    <path d="M32 6l3.2 14.2L49 14l-8.2 12.2L55 32l-14.2 2.2L49 50l-13.8-6.2L32 58l-3.2-14.2L15 50l8.2-12.2L9 32l14.2-2.2L15 14l13.8 6.2z" fill="url(#${uid}-f)" stroke="#fff" stroke-width="1"/>
  </svg>`;
}

function renderLevels() {
  const grid = document.getElementById("level-up-grid");
  if (!grid) return;

  grid.replaceChildren();
  for (const level of LIQD_LEVELS) {
    const card = document.createElement("article");
    card.className = "level-up-card";
    card.dataset.tier = level.tier;
    card.innerHTML = `
      <div class="level-up-card-top">
        <span class="level-up-icon" aria-hidden="true">${iconSvg(level)}</span>
        <div class="level-up-card-meta">
          <span class="level-up-badge">${level.name}</span>
          <p class="level-up-wager">${formatUsd(level.wager)} Wagered</p>
        </div>
      </div>
      <p class="level-up-copy">${rewardCopy(level)}</p>
    `;
    grid.append(card);
  }
}

renderLevels();
