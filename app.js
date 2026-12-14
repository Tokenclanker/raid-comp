// WoW Forever raid comp organizer.
// Type a guild name: the roster and each member's active spec come from Blizzard's Armory data through a small
// relay (relay/worker.js, a Cloudflare Worker that keeps the Battle.net secret). Nothing is saved: the comp lives
// in this page until you copy it out. Recommends a 40 or 20 person raid with your tank / healer counts, picking
// damage dealers so as few people as possible want the same gear and tier set.

import { RAIDS, BY_ROLE, BOP } from "./raids.js";
import { EFFECTS, KIND_LABEL, MECHANICS_VERSION, coverage, provides, reason } from "./mechanics.js";

const RELAY = "https://wow-forever-relay.justin-kelley.workers.dev";
const PARALLEL = 6;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- Classes, specs, roles ---------------------------------------------------------------------------------------
const CLASSES = {
  1: { name: "Warrior", color: "#C69B6D" },
  2: { name: "Paladin", color: "#F48CBA" },
  3: { name: "Hunter", color: "#AAD372" },
  4: { name: "Rogue", color: "#FFF468" },
  5: { name: "Priest", color: "#D8D8D8" },
  7: { name: "Shaman", color: "#0070DD" },
  8: { name: "Mage", color: "#3FC7EB" },
  9: { name: "Warlock", color: "#8788EE" },
  11: { name: "Druid", color: "#FF7C0A" },
};
const ROLES = {
  tank: { name: "Tank", icon: "🛡" },
  healer: { name: "Healer", icon: "✚" },
  melee: { name: "Melee", icon: "⚔" },
  ranged: { name: "Ranged", icon: "➶" },
  caster: { name: "Caster", icon: "✦" },
};
const DPS = new Set(["melee", "ranged", "caster"]);
const ROLE_ORDER = { tank: 0, healer: 1, melee: 2, ranged: 3, caster: 4 };

// Role from class + the talent tree with the most points (Armory "active spec"); no talents yet: the class's usual role.
function defaultRole(classId, spec) {
  const s = (spec || "").toLowerCase();
  switch (classId) {
    case 1: return s.includes("protection") ? "tank" : "melee";
    case 2: return s.includes("protection") ? "tank" : s.includes("retribution") ? "melee" : "healer";
    case 3: return "ranged";
    case 4: return "melee";
    case 5: return s.includes("shadow") ? "caster" : "healer";
    case 7: return s.includes("elemental") ? "caster" : s.includes("enhancement") ? "melee" : "healer";
    case 8: case 9: return "caster";
    case 11: return s.includes("balance") ? "caster" : s.includes("feral") ? "melee" : "healer";
    default: return "melee";
  }
}

// Who wants the same gear. Tier sets are per class, so the class itself is a second kind of competition.
const LOOT = {
  plate: "Plate strength (warriors, prot / ret paladins)",
  healMail: "Mail / plate healing (holy paladins, resto shamans)",
  healCloth: "Cloth / leather healing (priests, resto druids)",
  spell: "Spell damage (mages, warlocks, shadow priests, balance, elemental)",
  agiLeather: "Leather agility (rogues, feral druids)",
  agiMail: "Mail agility (hunters, enhancement shamans)",
};
const LOOT_SHORT = {
  plate: "plate strength gear", healMail: "mail/plate healing gear", healCloth: "cloth/leather healing gear",
  spell: "spell damage gear", agiLeather: "leather agility gear", agiMail: "mail agility gear",
};
function lootGroup(m) {
  const c = m.classId, r = m.role;
  if (c === 1) return "plate";
  if (c === 2) return r === "healer" ? "healMail" : "plate";
  if (c === 3) return "agiMail";
  if (c === 4) return "agiLeather";
  if (c === 5) return r === "healer" ? "healCloth" : "spell";
  if (c === 7) return r === "healer" ? "healMail" : r === "melee" ? "agiMail" : "spell";
  if (c === 8 || c === 9) return "spell";
  if (c === 11) return r === "healer" ? "healCloth" : r === "caster" ? "spell" : "agiLeather";
  return "plate";
}

// ---- State ---------------------------------------------------------------------------------------------------------
// The standard group of 5: 1 tank, 1 healer, 3 damage. Targets default to one tank and one healer per group.
const SIZES = [40, 20, 10];
const DEFAULT_TARGETS = Object.fromEntries(SIZES.map(s => [s, { tank: s / 5, healer: s / 5 }]));
const state = {
  guild: "", faction: "",
  members: [],         // { slug, name, level, classId, spec, trees, role, autoRole, coming }
  belowLevel: 0,
  size: 40, minLevel: 60, raid: "",
  targets: { ...DEFAULT_TARGETS[40] },
  groups: [],          // arrays of slugs
  bench: [],
  short: {},
  picked: null,        // slug picked for a swap
  ranksOut: new Set(), // guild ranks left out (alts, social ranks)
  needGear: true,      // damage spots: among equal loot competition, the less-geared player first
  pending: null,       // edits from a shared link, applied once the roster has loaded
  mode: "raid",        // "raid": fixed size, bench; "dungeon": everyone ticked, split into groups of 4-5
  caps: [],            // size of each group
  history: [],         // earlier layouts, for Undo
};
const bySlug = slug => state.members.find(m => m.slug === slug);

// ---- Loading -------------------------------------------------------------------------------------------------------
async function relay(path, name) {
  const r = await fetch(`${RELAY}/${path}?name=${encodeURIComponent(name)}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The Armory lookup failed (${r.status}).`);
  return j;
}

async function loadGuild(name) {
  name = name.trim();
  if (!name) return;
  setStatus(`Looking up <b>${esc(name)}</b>…`);
  $("#results").hidden = true;
  let g;
  try { g = await relay("guild", name); }
  catch (e) { setStatus(esc(e.message), true); return; }
  state.guild = g.guild; state.faction = g.faction;
  const all = (g.members || []).filter(m => CLASSES[m.classId]);
  const eligible = all.filter(m => (m.level || 0) >= state.minLevel);
  state.belowLevel = all.length - eligible.length;
  state.members = eligible.map(m => ({ ...m, spec: null, trees: [], talents: null, coming: true }));
  state.history = [];
  syncHash();

  // Specs: a few lookups at a time.
  let done = 0;
  const queue = [...state.members];
  const progress = () => setStatus(`Reading talents: <b>${done}</b> of ${state.members.length} members of <b>${esc(state.guild)}</b>…`);
  progress();
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let m; (m = queue.shift());) {
      try { const c = await relay("character", m.slug); m.spec = c.spec; m.trees = c.trees || []; m.gear = c.gear || null; m.talents = c.talents ?? null; }
      catch { /* hidden profile: class default */ }
      done++; progress();
    }
  }));
  for (const m of state.members) m.role = m.autoRole = defaultRole(m.classId, m.spec);
  applyPending();
  renderRanks();
  setStatus(`<b>${esc(state.guild)}</b> (${esc(state.faction)}): ${state.members.length} members at level ${state.minLevel}+${state.belowLevel ? `, ${state.belowLevel} below` : ""}.`);
  recommend();
  $("#results").hidden = false;
}

function setStatus(html, err = false) {
  const s = $("#status");
  s.innerHTML = html;
  s.classList.toggle("err", err);
}

// ---- Recommendation ------------------------------------------------------------------------------------------------
const lootCount = list => {
  const g = {}, c = {};
  for (const m of list) { const k = lootGroup(m); g[k] = (g[k] || 0) + 1; c[m.classId] = (c[m.classId] || 0) + 1; }
  return { g, c };
};

// Split n people into k groups as evenly as possible (12 -> 4, 4, 4; 13 -> 5, 4, 4).
const evenCaps = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));

function recommend(keepHistory) {
  if (!keepHistory && state.groups.length) pushHistory();
  const pool = state.members.filter(m => m.coming && !state.ranksOut.has(m.rank));
  const dungeon = state.mode === "dungeon";
  if (dungeon) {
    // Dungeon groups: everyone ticked, in as few groups of 5 as it takes, a tank and a healer for each.
    const k = Math.max(1, Math.ceil(pool.length / 5));
    state.size = pool.length;
    state.targets = { tank: k, healer: k };
    $("#tanks").value = k; $("#healers").value = k;
  }
  const size = state.size;
  const rank = (a, b) => (b.level || 0) - (a.level || 0) || a.name.localeCompare(b.name);
  // Damage dealers with the same loot competition: the one who needs gear more first (fewer epics and rares).
  const dpsRank = state.needGear ? (a, b) => (a.level !== b.level ? rank(a, b) : gearScore(a) - gearScore(b) || rank(a, b)) : rank;
  const pick = [], used = new Set();
  for (const m of state.members) m.why = "";
  const take = (role, n) => {
    const got = pool.filter(m => m.role === role && !used.has(m.slug)).sort(rank).slice(0, n);
    got.forEach(m => {
      used.add(m.slug); pick.push(m);
      m.why = `${ROLES[role].name} spot: ${m.role === m.autoRole ? "role from talents" : "role you set"}, highest level first`;
    });
    return got.length;
  };
  const tanks = take("tank", state.targets.tank);
  const heals = take("healer", state.targets.healer);
  // Damage dealers one at a time: the candidate whose gear group and tier set (class) are least crowded so far.
  const dpsWanted = size - pick.length;
  let dps = 0;
  while (dps < dpsWanted) {
    const cands = pool.filter(m => DPS.has(m.role) && !used.has(m.slug));
    if (!cands.length) break;
    const { g, c } = lootCount(pick);
    let best = null, bestScore = Infinity;
    for (const m of cands.sort(dpsRank)) {
      const k = lootGroup(m), score = 2 * (g[k] || 0) + (c[m.classId] || 0);
      if (score < bestScore) { best = m; bestScore = score; }
    }
    const k = lootGroup(best);
    best.why = `Damage spot: adds the least loot competition (${g[k] || 0} already want ${LOOT_SHORT[k]}, ${c[best.classId] || 0} other ${CLASSES[best.classId].name.toLowerCase()}s for the tier set)`
      + (state.needGear && best.gear ? `; ${best.gear.epic} epic and ${best.gear.rare} rare pieces` : "");
    used.add(best.slug); pick.push(best); dps++;
  }
  // Dungeon groups: everyone ticked goes in, so spare tanks and healers fill the remaining spots.
  if (dungeon) for (const m of pool.filter(m => !used.has(m.slug)).sort(rank)) {
    m.why = `Spare ${ROLES[m.role].name.toLowerCase()}: more ${m.role}s than groups, so they fill a damage spot`;
    used.add(m.slug); pick.push(m);
  }
  state.short = {
    tank: state.targets.tank - tanks,
    healer: state.targets.healer - heals,
    dps: dungeon ? 0 : dpsWanted - dps,
  };
  const k = dungeon ? Math.max(1, Math.ceil(size / 5)) : size / 5;
  state.caps = dungeon ? evenCaps(size, k) : Array(k).fill(5);
  state.groups = arrange(pick, state.caps);
  const benched = pool.filter(m => !used.has(m.slug)).sort(rank);
  for (const m of benched) m.why = m.role === "tank" || m.role === "healer"
    ? `Bench: all ${state.targets[m.role]} ${m.role} spots are filled by higher-level players`
    : `Bench: the damage spots went to players who add less loot competition`;
  state.bench = benched.map(m => m.slug);
  state.picked = null;
  render();
  syncHash();
}

// Groups of 5: physical damage together, casters together, healers filling in; one shaman or paladin per group
// where there are enough (totems and auras only reach their own group).
function arrange(list, caps) {
  const n = caps.length;
  const groups = Array.from({ length: n }, () => []);
  const support = list.filter(m => (m.classId === 7 || m.classId === 2) && m.role !== "tank");
  const rest = list.filter(m => !support.includes(m));
  const phys = rest.filter(m => m.role === "tank" || m.role === "melee" || m.role === "ranged")
    .sort((a, b) => ["tank", "melee", "ranged"].indexOf(a.role) - ["tank", "melee", "ranged"].indexOf(b.role));
  const cast = rest.filter(m => m.role === "caster"), heal = rest.filter(m => m.role === "healer");
  // Support first: melee-minded ones (enhancement / ret) to the physical groups.
  support.sort((a, b) => (DPS.has(b.role) && b.role !== "caster") - (DPS.has(a.role) && a.role !== "caster"));
  support.slice(0, n).forEach((m, i) => groups[i].push(m));
  const extraSupport = support.slice(n);
  const free = i => caps[i] - groups[i].length;
  let gi = 0;
  const place = arr => { for (const m of arr) { while (gi < n && free(gi) <= 0) gi++; if (gi < n) groups[gi].push(m); else return false; } return true; };
  place(phys);
  if (gi + 1 < n && groups[gi].length > 1 && cast.length) gi++;   // casters start a fresh group when there's one left
  place(cast);
  gi = 0; place([...heal, ...extraSupport]);
  // Anyone not placed yet (small raids) goes into the first group with room.
  const placed = new Set(groups.flat());
  for (const m of list) if (!placed.has(m)) groups.find((g, i) => g.length < caps[i])?.push(m);
  optimize(groups, caps);
  return groups.map(g => g.map(m => m.slug));
}

// How well a group of 5 works as a team, in order of weight:
//   1. the standard shape: 1 tank, 1 healer, 3 damage;
//   2. nobody in the group wants the same drops: same kind of gear, or the same class (tier set);
//   3. party buffs that reach the people who use them (a tiebreaker).
function groupScore(g) {
  if (!g.length) return 0;
  const n = r => g.filter(m => m.role === r).length;
  const has = f => g.some(f);
  let s = 0;
  s -= 20 * Math.abs(n("tank") - 1) + 20 * Math.abs(n("healer") - 1);
  const loot = {}, cls = {};
  for (const m of g) { const k = lootGroup(m); loot[k] = (loot[k] || 0) + 1; cls[m.classId] = (cls[m.classId] || 0) + 1; }
  for (const c of Object.values(loot)) if (c > 1) s -= 6 * (c - 1);
  for (const c of Object.values(cls)) if (c > 1) s -= 4 * (c - 1);
  return s + 0.2 * partyValue(g);
}

// Party buffs the group really gets (talents checked), worth more the more members use them.
// A shaman drops one totem per element, so Windfury and Grace of Air (both air) count once.
const PARTY = EFFECTS.filter(e => e.kind === "party");
const TOTEM_ELEMENT = { wf: "air", goa: "air", soe: "earth", manaspring: "water", manatide: "water" };
function partyBuffs(g) {
  return PARTY.map(e => ({ e, who: g.filter(m => e.providers.some(p => provides(m, p) === "yes")) })).filter(x => x.who.length);
}
function partyValue(g) {
  const n = r => g.filter(m => m.role === r).length;
  const users = { melee: n("melee") + n("tank"), physical: n("melee") + n("tank") + n("ranged"), mana: n("caster") + n("healer"), caster: n("caster"), all: g.length };
  const best = {};
  let v = 0;
  for (const { e } of partyBuffs(g)) {
    const val = users[e.for] || 0, el = TOTEM_ELEMENT[e.id];
    if (el) best[el] = Math.max(best[el] || 0, val); else v += val;
  }
  return v + Object.values(best).reduce((x, y) => x + y, 0);
}

// What a group header says: its shape, and any drops two of its members would both want.
function groupNote(g) {
  const n = r => g.filter(m => m.role === r).length, dps = g.length - n("tank") - n("healer");
  const ok = n("tank") === 1 && n("healer") === 1 && dps === g.length - 2;
  const loot = {}, cls = {};
  for (const m of g) { (loot[lootGroup(m)] ||= []).push(m); (cls[m.classId] ||= []).push(m); }
  const clash = [
    ...Object.entries(cls).filter(([, l]) => l.length > 1).map(([c, l]) => `${l.length} ${CLASSES[c].name.toLowerCase()}s share a tier set`),
    ...Object.entries(loot).filter(([k, l]) => l.length > 1 && new Set(l.map(m => m.classId)).size > 1).map(([k, l]) => `${l.length} want ${LOOT_SHORT[k]}`),
  ];
  return { shape: `${n("tank")} tank · ${n("healer")} healer · ${dps} damage`, ok, clash, buffs: partyBuffs(g).map(x => x.e.name) };
}

// Swap players between groups (or into an empty slot) while that raises the total score.
function optimize(groups, caps) {
  for (let pass = 0; pass < 300; pass++) {
    let best = 0, move = null;
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const A = groups[a], B = groups[b], base = groupScore(A) + groupScore(B);
      const ia = [...A.keys(), ...(A.length < caps[a] ? [-1] : [])], ib = [...B.keys(), ...(B.length < caps[b] ? [-1] : [])];
      for (const i of ia) for (const j of ib) {
        if (i < 0 && j < 0) continue;
        const A2 = [...A], B2 = [...B];
        if (i >= 0 && j >= 0) [A2[i], B2[j]] = [B[j], A[i]];
        else if (i >= 0) { B2.push(A[i]); A2.splice(i, 1); }
        else { A2.push(B[j]); B2.splice(j, 1); }
        const gain = groupScore(A2) + groupScore(B2) - base;
        if (gain > best + 1e-9) { best = gain; move = [a, b, A2, B2]; }
      }
    }
    if (!move) break;
    groups[move[0]] = move[2]; groups[move[1]] = move[3];
  }
}

// ---- Rendering -----------------------------------------------------------------------------------------------------
const classTag = m => `<span class="cls" style="--c:${CLASSES[m.classId].color}">${CLASSES[m.classId].name}</span>`;
const roleTag = r => `<span class="role r-${r}" title="${ROLES[r].name}">${ROLES[r].icon}</span>`;
const specText = m => m.spec ? esc(m.spec) : `<span class="muted">no talents read</span>`;

function chip(slug) {
  const m = bySlug(slug);
  if (!m) return "";
  return `<button class="chip${state.picked === slug ? " picked" : ""}" data-slug="${esc(slug)}" style="--c:${CLASSES[m.classId].color}"
    title="${esc(`${m.name}: ${m.spec || "no talents read"} ${CLASSES[m.classId].name}, level ${m.level}${m.why ? `\n${m.why}` : ""}`)}">
    ${roleTag(m.role)}<span class="nm">${esc(m.name.split(" ")[0])}<span class="sur">${esc(m.name.slice(m.name.split(" ")[0].length))}</span></span><small>${esc(m.spec || CLASSES[m.classId].name)}</small></button>`;
}

function render() {
  const inRaid = state.groups.flat().map(bySlug).filter(Boolean);
  const count = r => inRaid.filter(m => (r === "dps" ? DPS.has(m.role) : m.role === r)).length;

  // Summary
  const sh = state.short;
  const warn = [
    sh.tank > 0 && `${sh.tank} tank${sh.tank > 1 ? "s" : ""} short`,
    sh.healer > 0 && `${sh.healer} healer${sh.healer > 1 ? "s" : ""} short`,
    sh.dps > 0 && `${sh.dps} damage dealer${sh.dps > 1 ? "s" : ""} short`,
  ].filter(Boolean);
  $("#summary").innerHTML = `
    <div class="stat"><span>${ROLES.tank.icon} Tanks</span><b>${count("tank")}</b><small>of ${state.targets.tank}</small></div>
    <div class="stat"><span>${ROLES.healer.icon} Healers</span><b>${count("healer")}</b><small>of ${state.targets.healer}</small></div>
    <div class="stat"><span>⚔ Damage</span><b>${count("dps")}</b><small>${count("melee")} melee · ${count("ranged")} ranged · ${count("caster")} caster</small></div>
    <div class="stat"><span>${state.mode === "dungeon" ? "In groups" : "In the raid"}</span><b>${inRaid.length}</b><small>${state.mode === "dungeon" ? `${state.groups.length} group${state.groups.length === 1 ? "" : "s"} of ${[...new Set(state.caps)].sort().reverse().join(" or ")}` : `of ${state.size}${state.bench.length ? ` · ${state.bench.length} on the bench` : ""}`}</small></div>
    ${warn.length ? `<p class="warn">Not enough people: ${warn.join(", ")}. ${state.minLevel > 1 ? "Try a lower minimum level, or mark more people as coming." : ""}</p>` : ""}`;

  // Groups
  $("#groups").innerHTML = state.groups.map((g, i) => {
    const note = groupNote(g.map(bySlug).filter(Boolean));
    return `
    <div class="group${note.ok && !note.clash.length ? " good" : ""}" data-group="${i}">
      <h3>Group ${i + 1}</h3>
      <p class="gnote"><span class="${note.ok ? "okc" : "warnc"}">${note.ok ? "✓ " : ""}${note.shape}</span>${note.clash.map(c => `<span class="warnc">⚠ ${esc(c)}</span>`).join("")}${note.buffs.length ? `<span class="gbuffs">${note.buffs.map(esc).join(" · ")}</span>` : ""}</p>
      ${[...g].sort((x, y) => ROLE_ORDER[bySlug(x)?.role] - ROLE_ORDER[bySlug(y)?.role]).map(chip).join("")}
      ${Array.from({ length: Math.max(0, (state.caps[i] || 5) - g.length) }, () => `<button class="chip empty" data-group="${i}">empty slot</button>`).join("")}
    </div>`;
  }).join("");
  const pickedInGroup = state.picked && state.groups.some(g => g.includes(state.picked));
  $("#benchBox").hidden = state.mode === "dungeon" && !state.bench.length && !pickedInGroup;
  $("#bench").innerHTML = (pickedInGroup ? `<button class="chip empty to-bench">Move ${esc(bySlug(state.picked)?.name.split(" ")[0] || "")} to the bench</button>` : "")
    + (state.bench.map(chip).join("") || (pickedInGroup ? "" : `<span class="muted">Nobody on the bench.</span>`));
  $("#undo").disabled = !state.history.length;
  $("#hint").textContent = state.picked
    ? `Moving ${bySlug(state.picked)?.name}: tap someone to swap, an empty slot to move them there${state.groups.some(g => g.includes(state.picked)) ? ", or \"Move to the bench\"" : ""}. Tap them again to cancel.`
    : "Tap a player, then another player or an empty slot, to swap them. To sit someone out, tap them, then \"Move to the bench\".";

  // Loot pressure
  const { g, c } = lootCount(inRaid);
  const maxG = Math.max(1, ...Object.values(g));
  $("#loot").innerHTML = Object.entries(LOOT).map(([k, label]) => {
    const n = g[k] || 0;
    return `<div class="bar"><span>${label}</span><div class="track"><i style="width:${(n / maxG) * 100}%"></i></div><b>${n}</b></div>`;
  }).join("");
  $("#tier").innerHTML = Object.entries(CLASSES).map(([id, cl]) => {
    const n = c[id] || 0;
    return `<span class="tier${n >= 6 ? " hot" : ""}" style="--c:${cl.color}">${cl.name} <b>${n}</b></span>`;
  }).join("");

  renderCoverage(inRaid);

  renderPrep(inRaid);

  // Roster
  const order = { tank: 0, healer: 1, melee: 2, ranged: 3, caster: 4 };
  const raidSet = new Set(state.groups.flat());
  $("#roster").innerHTML = [...state.members].sort((a, b) => order[a.role] - order[b.role] || a.classId - b.classId || a.name.localeCompare(b.name)).map(m => `
    <tr>
      <td><label class="chk"><input type="checkbox" data-coming="${esc(m.slug)}"${m.coming ? " checked" : ""}> <b>${esc(m.name)}</b></label></td>
      <td>${classTag(m)}</td>
      <td class="num">${m.level}</td>
      <td>${specText(m)}${m.trees?.length ? ` <small class="muted">${m.trees.map(t => t.points).join(" / ")}</small>` : ""}</td>
      <td><select data-role="${esc(m.slug)}">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}"${m.role === k ? " selected" : ""}>${r.name}${k === m.autoRole ? " (from talents)" : ""}</option>`).join("")}</select></td>
      <td class="gear">${gearText(m)}</td>
      <td title="${esc(m.why || "")}">${raidSet.has(m.slug) ? `<span class="in">${state.mode === "dungeon" ? "In a group" : "In the raid"}</span>` : state.ranksOut.has(m.rank) ? `<span class="muted">Rank left out</span>` : m.coming ? `<span class="muted">Bench</span>` : `<span class="muted">Not coming</span>`}</td>
    </tr>`).join("");
}

// ---- Gear and ranks -----------------------------------------------------------------------------------------------
const gearScore = m => m.gear ? 2 * m.gear.epic + m.gear.rare : 99;   // unknown gear sorts last
function gearText(m) {
  if (!m.gear) return `<span class="muted">—</span>`;
  const { epic, rare } = m.gear;
  return epic || rare ? `${epic ? `<span class="q-epic">${epic} epic</span>` : ""}${epic && rare ? " · " : ""}${rare ? `<span class="q-rare">${rare} rare</span>` : ""}` : `<span class="muted">none yet</span>`;
}

function renderRanks() {
  const counts = {};
  for (const m of state.members) counts[m.rank] = (counts[m.rank] || 0) + 1;
  const ranks = Object.keys(counts).map(Number).sort((x, y) => x - y);
  $("#ranks").innerHTML = ranks.map(r => `<label class="rank-chk"><input type="checkbox" data-rank="${r}"${state.ranksOut.has(r) ? "" : " checked"}>
    ${r === 0 ? "Guild Master" : `Rank ${r}`} <small class="muted">${counts[r]}</small></label>`).join("");
}

// Dungeon mode: group count and tanks / healers follow from who's ticked.
function setModeUI() {
  const d = state.mode === "dungeon";
  $("#tanks").disabled = d; $("#healers").disabled = d;
  $("#raidLbl").hidden = d;
  if (d) { state.raid = ""; $("#raid").value = ""; }
}

// ---- Shareable links: settings and edits in the address (nothing is stored) -------------------------------------
function syncHash() {
  if (!state.guild) return;
  const p = [`g=${encodeURIComponent(state.guild)}`, `s=${state.mode === "dungeon" ? "d" : state.size}`, `lvl=${state.minLevel}`];
  if (state.raid) p.push(`r=${state.raid}`);
  const d = DEFAULT_TARGETS[state.size];
  if (d && state.mode === "raid" && state.targets.tank !== d.tank) p.push(`tk=${state.targets.tank}`);
  if (d && state.mode === "raid" && state.targets.healer !== d.healer) p.push(`hl=${state.targets.healer}`);
  if (state.ranksOut.size) p.push(`xr=${[...state.ranksOut].join(".")}`);
  if (!state.needGear) p.push("ng=0");
  const roles = state.members.filter(m => m.role !== m.autoRole).map(m => `${m.slug}~${m.role}`);
  if (roles.length) p.push(`ro=${roles.join(".")}`);
  const out = state.members.filter(m => !m.coming).map(m => m.slug);
  if (out.length) p.push(`nc=${out.join(".")}`);
  history.replaceState(null, "", "#" + p.join("&"));
}

function readPending(h) {
  state.pending = {
    tk: h.get("tk"), hl: h.get("hl"),
    roles: (h.get("ro") || "").split(".").filter(Boolean).map(x => x.split("~")),
    out: (h.get("nc") || "").split(".").filter(Boolean),
  };
  state.ranksOut = new Set((h.get("xr") || "").split(".").filter(x => x !== "").map(Number));
  if (h.get("ng") === "0") state.needGear = false;
}

function applyPending() {
  const p = state.pending;
  if (!p) return;
  state.pending = null;
  if (p.tk != null) state.targets.tank = Math.max(0, Math.min(state.size, +p.tk || 0));
  if (p.hl != null) state.targets.healer = Math.max(0, Math.min(state.size, +p.hl || 0));
  $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
  for (const [slug, role] of p.roles) { const m = bySlug(slug); if (m && ROLES[role]) m.role = role; }
  for (const slug of p.out) { const m = bySlug(slug); if (m) m.coming = false; }
}

// ---- Coverage: raid buffs, party buffs, debuffs, dispels, utility -------------------------------------------------
const STATUS = {
  covered: ["✓", "Covered"], conditional: ["?", "Conditional"], unknown: ["?", "Unknown for Forever"], missing: ["✗", "Missing"],
};
function renderCoverage(inRaid) {
  const groupOf = slug => state.groups.findIndex(g => g.includes(slug)) + 1;
  const focus = new Set(RAIDS[state.raid]?.focus || []);
  const names = list => { const n = [...new Set(list.map(({ m }) => m.name.split(" ")[0]))]; return n.slice(0, 4).join(", ") + (n.length > 4 ? ` +${n.length - 4}` : ""); };
  const warlocks = inRaid.filter(m => m.classId === 9).length;
  const html = Object.entries(KIND_LABEL).map(([kind, label]) => {
    const items = EFFECTS.filter(e => e.kind === kind).map(e => {
      const cov = coverage(e, inRaid);
      const [icon, word] = STATUS[cov.status];
      let detail = cov.yes.length ? names(cov.yes) : cov.cond.length ? reason(e, cov.cond) : cov.unk.length ? reason(e, cov.unk) : "nobody in this raid";
      if (kind === "party" && cov.yes.length) detail = `in group ${[...new Set(cov.yes.map(({ m }) => groupOf(m.slug)))].filter(Boolean).sort((x, y) => x - y).join(", ")}: ${names(cov.yes)}`;
      if (e.curse && cov.status === "covered") detail += ` · ${warlocks} warlock${warlocks === 1 ? "" : "s"} for 3 curses (one curse each)`;
      return `<li class="st-${cov.status}" title="${esc(word)}"><span class="st">${icon}</span><span><b>${esc(e.name)}</b>${focus.has(e.id) ? ` <span class="focus">needed for ${esc(RAIDS[state.raid].name)}</span>` : ""}
        <small>${esc(detail)}${e.note ? ` · ${esc(e.note)}` : ""}</small></span></li>`;
    }).join("");
    return `<div class="cov"><h3 class="sub">${label}</h3><ul>${items}</ul></div>`;
  }).join("");
  $("#coverage").innerHTML = html;
  $("#mechVersion").textContent = MECHANICS_VERSION;
}

function pushHistory() {
  state.history.push(JSON.stringify({ groups: state.groups, bench: state.bench, caps: state.caps }));
  if (state.history.length > 30) state.history.shift();
}
function undo() {
  const last = state.history.pop();
  if (!last) return;
  Object.assign(state, JSON.parse(last), { picked: null });
  render();
}

// ---- Consumable prices: Tokenclanker/wow-forever-favor's price bot, NA Normal (PvE) auction houses, about hourly ------
const PRICES_URL = "https://tokenclanker.github.io/wow-forever-favor/data/prices.json";
let prices = null, pricesState = "";            // "" | "loading" | "failed"
function loadPrices() {
  if (prices || pricesState) return;
  pricesState = "loading";
  fetch(PRICES_URL).then(r => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(p => { prices = p; pricesState = ""; render(); })
    .catch(() => { pricesState = "failed"; render(); });
}
const priceFaction = () => (/alliance/i.test(state.faction) ? "alliance" : "horde");
// Average of the 5 cheapest units listed (one lowball listing doesn't set the price), in copper; null when none listed.
function unitPrice(id) {
  const book = prices?.factions?.[priceFaction()]?.items?.[id];
  if (!book?.length) return null;
  let got = 0, total = 0;
  for (const [p, q] of book) { const t = Math.min(q, 5 - got); total += t * p; got += t; if (got >= 5) break; }
  return Math.round(total / got);
}
function goldText(c) {
  const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), cp = c % 100;
  return g ? `${g}g${s ? ` ${s}s` : ""}` : s ? `${s}s${cp ? ` ${cp}c` : ""}` : `${cp}c`;
}
function priceNote() {
  if (pricesState === "failed") return `<p class="muted small">Prices couldn't be loaded right now.</p>`;
  if (!prices) return `<p class="muted small">Loading auction house prices…</p>`;
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(prices.updated)) / 60000));
  const ago = mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
  const side = priceFaction() === "alliance" ? "Alliance" : "Horde";
  return `<p class="muted small">Prices: NA Normal (PvE) ${side} auction house, average of the 5 cheapest listed, updated ${ago}.</p>`;
}

// ---- Raid prep (resistances and consumables) -----------------------------------------------------------------
function renderPrep(inRaid) {
  loadPrices();
  const r = RAIDS[state.raid] || RAIDS[""];
  const box = $("#prep");
  const count = role => inRaid.filter(m => m.role === role).length;
  const price = id => { if (BOP.has(id)) return `<span class="price muted">bind on pickup</span>`; if (!prices) return ""; const c = unitPrice(id); return c == null ? `<span class="price muted">not listed</span>` : `<span class="price">${goldText(c)}</span>`; };
  const list = items => items.map(([id, name, note]) =>
    `<li><a href="https://www.wowhead.com/forever/item=${id}" target="_blank" rel="noopener">${esc(name)}</a>${price(id)} <small class="muted">${esc(note)}</small></li>`).join("");
  const head = state.raid ? esc(r.name) : "Any raid";
  let html = `<h2>Prepare for ${head}</h2>${priceNote()}`;
  if (r.notes) html += `<p class="muted">${esc(r.notes)}</p>`;
  if (r.unknown) html += `<p class="note">${esc(r.unknown)}</p>`;
  if (r.resist?.length) html += `<h3 class="sub">Resistance</h3><ul class="resist">${r.resist.map(x =>
    `<li><b>${esc(x.type)} resistance</b>: ${esc(x.who)}. <span class="muted">${esc(x.why)}</span></li>`).join("")}</ul>`;
  if (r.extra?.all) html += `<h3 class="sub">Everyone (${inRaid.length})</h3><ul class="cons">${list(r.extra.all)}</ul>`;
  const roles = [["tank", "Tanks"], ["healer", "Healers"], ["melee", "Melee"], ["ranged", "Ranged (hunters)"], ["caster", "Casters"]];
  html += `<div class="cons-grid">${roles.filter(([k]) => count(k)).map(([k, label]) =>
    `<div><h3 class="sub">${label} (${count(k)})</h3><ul class="cons">${list(BY_ROLE[k])}</ul></div>`).join("")}</div>`;
  box.innerHTML = html;
}

// ---- Export --------------------------------------------------------------------------------------------------------
function exportText() {
  const line = slug => { const m = bySlug(slug); return `${m.name} (${m.spec ? m.spec + " " : ""}${CLASSES[m.classId].name})`; };
  const inRaid = state.groups.flat().map(bySlug);
  const n = r => inRaid.filter(m => (r === "dps" ? DPS.has(m.role) : m.role === r)).length;
  return [
    state.mode === "dungeon"
      ? `**${state.guild}: ${state.groups.length} dungeon group${state.groups.length === 1 ? "" : "s"}** (${state.size} players)`
      : `**${state.guild}: ${state.size}-person raid** (${n("tank")} tanks, ${n("healer")} healers, ${n("dps")} damage)`,
    ...state.groups.map((g, i) => `Group ${i + 1}: ${g.map(line).join(", ")}`),
    state.bench.length ? `Bench: ${state.bench.map(line).join(", ")}` : "",
  ].filter(Boolean).join("\n");
}

// ---- Events --------------------------------------------------------------------------------------------------------
function where(slug) {
  for (let i = 0; i < state.groups.length; i++) { const j = state.groups[i].indexOf(slug); if (j >= 0) return [state.groups[i], j]; }
  const j = state.bench.indexOf(slug);
  return j >= 0 ? [state.bench, j] : null;
}

function onChipClick(e) {
  const b = e.target.closest(".chip");
  if (!b) return;
  if (b.classList.contains("to-bench")) {
    if (!state.picked) return;
    pushHistory();
    const [list, j] = where(state.picked);
    list.splice(j, 1);
    state.bench.unshift(state.picked);
    const m = bySlug(state.picked);
    if (m) m.why = "Moved to the bench by you";
    state.picked = null; render(); return;
  }
  if (b.classList.contains("empty")) {
    if (!state.picked) return;
    pushHistory();
    const [list, j] = where(state.picked);
    list.splice(j, 1);
    state.groups[+b.dataset.group].push(state.picked);
    state.picked = null; render(); return;
  }
  const slug = b.dataset.slug;
  if (!state.picked) { state.picked = slug; render(); return; }
  if (state.picked === slug) { state.picked = null; render(); return; }
  pushHistory();
  const [la, ia] = where(state.picked), [lb, ib] = where(slug);
  [la[ia], lb[ib]] = [lb[ib], la[ia]];
  state.picked = null; render();
}

function bind() {
  $("#form").onsubmit = e => {
    e.preventDefault();
    if ($("#guild").value.trim().toLowerCase() !== state.guild.toLowerCase()) { state.pending = null; state.ranksOut = new Set(); }
    loadGuild($("#guild").value);
  };
  $("#raid").onchange = () => {
    state.raid = $("#raid").value;
    const r = RAIDS[state.raid];
    if (r?.size) {
      state.mode = "raid"; setModeUI();
      state.size = r.size; state.targets = { ...DEFAULT_TARGETS[r.size] };
      $("#size").value = state.size; $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
    }
    if (state.members.length) { recommend(); syncHash(); }
  };
  $("#size").onchange = () => {
    if ($("#size").value === "dungeon") { state.mode = "dungeon"; setModeUI(); }
    else {
      state.mode = "raid"; setModeUI();
      state.size = +$("#size").value;
      state.targets = { ...DEFAULT_TARGETS[state.size] };
      $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
    }
    if (state.members.length) { recommend(); syncHash(); }
  };
  const num = (el, key) => { el.onchange = () => { state.targets[key] = Math.max(0, Math.min(state.size, el.value | 0)); el.value = state.targets[key]; if (state.members.length) recommend(); }; };
  num($("#tanks"), "tank"); num($("#healers"), "healer");
  $("#minLevel").onchange = () => {
    state.minLevel = Math.max(1, Math.min(60, $("#minLevel").value | 0));
    $("#minLevel").value = state.minLevel;
    if (state.guild) { syncHash(); readPending(new URLSearchParams(location.hash.slice(1))); loadGuild(state.guild); }
  };
  $("#rebuild").onclick = () => recommend();
  $("#undo").onclick = undo;
  $("#allIn").onclick = () => { for (const m of state.members) m.coming = true; recommend(); };
  $("#allOut").onclick = () => { for (const m of state.members) m.coming = false; recommend(); };
  $("#groups").onclick = onChipClick;
  $("#bench").onclick = onChipClick;
  $("#ranks").onchange = e => {
    const r = +e.target.dataset.rank;
    e.target.checked ? state.ranksOut.delete(r) : state.ranksOut.add(r);
    recommend();
  };
  $("#needGear").onchange = () => { state.needGear = $("#needGear").checked; if (state.members.length) recommend(); };
  $("#link").onclick = async () => {
    syncHash();
    try { await navigator.clipboard.writeText(location.href); $("#link").textContent = "Link copied!"; }
    catch { prompt("Copy this link:", location.href); }
    setTimeout(() => ($("#link").textContent = "Copy link"), 2000);
  };
  $("#roster").onchange = e => {
    const t = e.target;
    if (t.dataset.coming) { bySlug(t.dataset.coming).coming = t.checked; recommend(); }
    if (t.dataset.role) { bySlug(t.dataset.role).role = t.value; recommend(); }
  };
  $("#copy").onclick = async () => {
    const text = exportText();
    $("#exportText").value = text;
    try { await navigator.clipboard.writeText(text); $("#copy").textContent = "Copied!"; }
    catch { $("#exportBox").open = true; $("#exportText").select(); $("#copy").textContent = "Select and copy below"; }
    setTimeout(() => ($("#copy").textContent = "Copy for Discord"), 2000);
  };
}

function init() {
  bind();
  const h = new URLSearchParams(location.hash.slice(1));
  if (DEFAULT_TARGETS[h.get("s")]) state.size = +h.get("s");
  if (h.get("s") === "d") state.mode = "dungeon";
  if (+h.get("lvl")) state.minLevel = Math.max(1, Math.min(60, +h.get("lvl")));
  readPending(h);
  $("#needGear").checked = state.needGear;
  state.targets = { ...DEFAULT_TARGETS[state.size] };
  $("#raid").innerHTML = Object.entries(RAIDS).map(([k, r]) => `<option value="${k}">${esc(r.name)}${r.size ? ` (${r.size})` : ""}</option>`).join("");
  if (RAIDS[h.get("r")]?.size) { state.raid = h.get("r"); state.size = RAIDS[state.raid].size; state.targets = { ...DEFAULT_TARGETS[state.size] }; }
  $("#raid").value = state.raid;
  $("#size").value = state.mode === "dungeon" ? "dungeon" : state.size; $("#minLevel").value = state.minLevel;
  setModeUI();
  $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
  if (h.get("g")) { $("#guild").value = h.get("g"); loadGuild(h.get("g")); }
}
init();
