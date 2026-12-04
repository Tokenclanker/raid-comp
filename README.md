# Raid Comp · WoW Forever

Type a WoW Forever (US) guild name and get a 40, 20 or 10 person raid comp from the Armory: the tanks and healers you
ask for, damage spots filled so as few people as possible want the same gear and tier set, groups of 5 with a shaman
or paladin per group, and a copy-for-Discord export. Nothing is saved.

Live: https://tokenclanker.github.io/raid-comp/

- `index.html`, `app.js`, `style.css`: the site (plain HTML and JavaScript, no build step).
- `relay-worker.js`: the Cloudflare Worker that looks up the roster and talents with Blizzard's API, so the
  Battle.net client secret never reaches the browser. Its two secrets (`BLIZZARD_CLIENT_ID`,
  `BLIZZARD_CLIENT_SECRET`) live only in Cloudflare. Only this site may call it.

World of Warcraft® and Blizzard Entertainment® are trademarks of Blizzard Entertainment, Inc. This fan site is not
affiliated with or endorsed by Blizzard.
