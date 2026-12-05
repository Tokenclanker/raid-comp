// WoW Forever raid comp relay (Cloudflare Worker).
// Looks up a guild roster and each member's active spec from Blizzard's API for the raid comp site, so the
// Battle.net client secret never reaches the browser. Only the raid comp site may call it.
//
// Settings → Variables and Secrets: add two Secrets, BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET.
//
//   GET /guild?name=Out of Network Healers  -> { guild, faction, members: [{ slug, name, level, classId, raceId, rank }] }
//   GET /character?name=saphappy-papi        -> { slug, level, classId, spec, trees: [{ name, points }], talents: [names], gear: { epic, rare, uncommon, slots } }
// Answers are cached for 30 minutes.

const ALLOWED_ORIGINS = ["https://tokenclanker.github.io", "http://localhost:5178"];
const API = "https://us.api.blizzard.com";
const NAMESPACE = "profile-forever-us";
const CACHE_SECONDS = 1800;
const VERSION = 3;   // bump when the answers change shape, so cached answers from an older relay aren't served

let token = null, tokenExpires = 0;

async function getToken(env) {
  if (token && Date.now() < tokenExpires - 60_000) return token;
  const r = await fetch("https://oauth.battle.net/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${env.BLIZZARD_CLIENT_ID}:${env.BLIZZARD_CLIENT_SECRET}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error(`Battle.net sign-in failed (${r.status}). Check the two secrets.`);
  const j = await r.json();
  token = j.access_token;
  tokenExpires = Date.now() + j.expires_in * 1000;
  return token;
}

async function blizzard(env, path) {
  const r = await fetch(`${API}${path}?namespace=${NAMESPACE}&locale=en_US`, {
    headers: { Authorization: `Bearer ${await getToken(env)}` },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Blizzard answered ${r.status} for ${path}`);
  return r.json();
}

const slugify = s => s.toLowerCase().trim().replace(/['’]/g, "").replace(/\s+/g, "-");

async function guild(env, name) {
  const g = await blizzard(env, `/data/wow/guild/${encodeURIComponent(slugify(name))}/roster`);
  if (!g) return { status: 404, body: { error: `No guild called "${name}" found on WoW Forever (US).` } };
  return {
    status: 200,
    body: {
      guild: g.guild?.name,
      faction: g.guild?.faction?.name,
      members: (g.members || []).map(m => {
        const c = m.character || {};
        const slug = c.key?.href?.match(/character\/([^?]+)/)?.[1] || slugify(c.name || "");
        return {
          slug,
          name: slug.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
          level: c.level,
          classId: c.playable_class?.id,
          raceId: c.playable_race?.id,
          rank: m.rank,
        };
      }),
    },
  };
}

async function character(env, name) {
  const slug = encodeURIComponent(slugify(name));
  const [profile, specs, gear] = await Promise.all([
    blizzard(env, `/profile/wow/character/${slug}`),
    blizzard(env, `/profile/wow/character/${slug}/specializations`),
    blizzard(env, `/profile/wow/character/${slug}/equipment`),
  ]);
  if (!profile) return { status: 404, body: { error: `No character "${name}" found (or their profile is hidden).` } };
  const group = specs?.specialization_groups?.find(g => g.is_active) || specs?.specialization_groups?.[0];
  const trees = (group?.specializations || []).map(s => ({
    name: s.specialization?.name,
    points: (s.talents || []).reduce((a, t) => a + (t.talent_rank || 0), 0),
  }));
  const top = [...trees].sort((a, b) => b.points - a.points)[0];
  // Every talent with at least one point, by name: abilities like Trueshot Aura or Leader of the Pack are talents.
  const talents = [...new Set((group?.specializations || []).flatMap(s => (s.talents || [])
    .filter(t => (t.talent_rank || 0) > 0).map(t => t.talent?.name || t.spell_tooltip?.spell?.name).filter(Boolean)))];
  // Gear: how many equipped pieces of each quality (Forever's Armory has no item level).
  const q = {};
  let slots = 0;
  for (const i of gear?.equipped_items || []) {
    if (["SHIRT", "TABARD"].includes(i.slot?.type)) continue;
    slots++;
    q[i.quality?.type] = (q[i.quality?.type] || 0) + 1;
  }
  return {
    status: 200,
    body: {
      slug: profile.slug || slugify(name),
      level: profile.level,
      classId: profile.character_class?.id,
      spec: top && top.points > 0 ? top.name : null,
      trees,
      talents: specs ? talents : null,
      relay: VERSION,
      gear: gear ? { epic: q.EPIC || 0, rare: q.RARE || 0, uncommon: q.UNCOMMON || 0, slots } : null,
    },
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      Vary: "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return new Response("Not allowed", { status: 403, headers: cors });
    if (request.method !== "GET") return new Response("GET only", { status: 405, headers: cors });

    const url = new URL(request.url);
    const name = (url.searchParams.get("name") || "").slice(0, 80);
    const json = (status, body, cache) => new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": cache ? `public, max-age=${CACHE_SECONDS}` : "no-store" },
    });
    if (!name) return json(400, { error: "Add ?name=" });

    const cacheKey = new Request(`${url.origin}${url.pathname}?v=${VERSION}&name=${encodeURIComponent(slugify(name))}`);
    const hit = await caches.default.match(cacheKey);
    if (hit) {
      const res = new Response(hit.body, hit);
      for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
      return res;
    }
    try {
      let out;
      if (url.pathname === "/guild") out = await guild(env, name);
      else if (url.pathname === "/character") out = await character(env, name);
      else return json(404, { error: "Use /guild?name= or /character?name=" });
      const res = json(out.status, out.body, out.status === 200);
      if (out.status === 200) ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
      return res;
    } catch (e) {
      return json(502, { error: String(e.message || e) });
    }
  },
};
