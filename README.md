# CaptainBonk Website

Streamer site for **CaptainBonk**, based on the structure of [blakjac21-website](https://github.com/mikeconnally25/blakjac21-website) with your branding and links.

## Links

- Kick: https://kick.com/captainbonk
- Discord: https://discord.gg/akt6jhgCu

## Run locally

```bash
cd website
npm install
cp .env.example .env
npm run dev
```

Default port is **3848**. Open http://localhost:3848

On Vercel, static pages are served from the repo root and APIs from `/api/*`. `local-server.js` is for local development only (do not use Express as the Vercel framework preset — use **Other**).

## Kick auth / admin features

House games, chat, and admin tools need Kick OAuth credentials in `.env`.

### Create a Kick developer app

1. Log into Kick as **CaptainBonk** and enable **2FA** (required for the developer portal).
2. Open [kick.com/settings/developer](https://kick.com/settings/developer).
3. Create an app (name can be `CaptainBonk website`).
4. Set the **Redirect URL** to exactly one of:
   - Local: `http://localhost:3848/api/auth/callback`
   - Live (example): `https://website-captainbonk.vercel.app/api/auth/callback`
5. Copy the **Client ID** and **Client Secret**.

### Fill `.env` (local)

```env
KICK_CLIENT_ID=paste_client_id_here
KICK_CLIENT_SECRET=paste_client_secret_here
KICK_REDIRECT_URI=http://localhost:3848/api/auth/callback
SESSION_SECRET=any-long-random-string
ADMIN_KICK_USERNAMES=captainbonk,vzqie,lautaro_arg12,poopooloverboy
ADMIN_UNLOCK_KICK_USER_IDS=18635,164078
ADMIN_ACCESS_KEY=long-random-admin-unlock-secret
```

Website admin is fully separate from regular Kick sign-in. Signing in never grants admin tools. Only Kick accounts on the website unlock allowlist (default: **CaptainBonk** `18635` and **poopooloverboy** `164078`) see the Admin key option and may unlock with `ADMIN_ACCESS_KEY`; the server stores an HMAC admin proof in the session. Without that key configured, website admin stays off for everyone. Kick chat/bot commands still use the broader username allowlist.

Restart `npm run dev`, then open http://localhost:3848 and click **Sign in with Kick**.

### Production (Vercel)

Add the same vars in the Vercel project → Settings → Environment Variables, with:

```env
SITE_URL=https://www.captainbonk.com
KICK_REDIRECT_URI=https://www.captainbonk.com/api/auth/callback
ADMIN_ACCESS_KEY=long-random-admin-unlock-secret
ADMIN_UNLOCK_KICK_USER_IDS=18635,164078
```

`ADMIN_UNLOCK_KICK_USER_IDS` controls who sees **Admin key** (CaptainBonk + poopooloverboy). Override or extend with `ADMIN_UNLOCK_KICK_USERNAMES` if needed.

Update the Kick app Redirect URL to that same production callback (Kick usually allows one redirect per app — switch it when you go live, or create a second Kick app for local).

Without real Client ID/Secret, public pages still load; sign-in stays broken.

## Affiliate roster (LIQD / code `CaptainBonk`)

AFF badges and auto-verify look up LIQD usernames for affiliate code **CaptainBonk**.

Configure one of:

1. **Partner API** — set server secret `LIQD_AFF`. Accounts → **Sync from LIQD** calls `GET https://liqd.com/api/partner/v1/leaderboard` and replaces the roster. A cron refreshes it every 10 minutes when the key is set. The public `/leaderboard/` page reads the same monthly wager totals and shows the top 10. The key stays on the server.
2. **Sync from LIQD page** — if `LIQD_AFF` is missing, **Sync from LIQD** opens the Affiliates player list. Keep Accounts open and paste the console script there.
3. **Paste usernames** — copy the username column from LIQD, then Accounts → **Paste usernames**.
4. **Admin paste** — Accounts → LIQD AFF roster textarea → Save (Redis).
5. **Remote URL** — set `AFFILIATE_ROSTER_URL` to a public Google Sheet gviz URL or a JSON username list.
6. **Sheet id** — `AFFILIATE_SHEET_ID` + optional `AFFILIATE_SHEET_GID`.

Optional overrides: `AFFILIATE_SITE=liqd`, `AFFILIATE_CODE=CaptainBonk`. Weekly raffle wager sheets use `AFFILIATE_RAFFLE_ROSTER_URL` / `AFFILIATE_RAFFLE_SHEET_GID` (no hardcoded Stake sheet).

## Challenges

Admins add challenges on `/challenges/`. Each challenge has a title, reward, Eastern Time start and end dates, a LIQD wager target, and how many people can claim it. Signed-in players who linked a LIQD username see their wager for those dates from the partner leaderboard. The claim button stays locked until that wager meets the target and a claim spot is still open. Claims are listed for admins on the same page, with each player's username and the date they claimed.

## Design

The site uses a shared redesign layer (`css/redesign.css`) over the feature styles: ink stage palette, mint signal, coral actions, and a clearer homepage order — brand hero, live stream, explore directory, house games, then connect. Every existing feature stays wired the same.

## What’s included

Same layout family as the reference site: house games, live Kick player, Discord/Kick links, community chat UI, giveaways, leaderboards, store, slot tools, and related API routes.
