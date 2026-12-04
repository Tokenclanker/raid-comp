// WoW Forever raid comp organizer.
// Type a guild name: the roster and each member's active spec come from Blizzard's Armory data through a small
// relay (relay/worker.js, a Cloudflare Worker that keeps the Battle.net secret). Nothing is saved: the comp lives
// in this page until you copy it out. Recommends a 40 or 20 person raid with your tank / healer counts, picking
// damage dealers so as few people as possible want the same gear and tier set.

import { RAIDS, BY_ROLE } from "./raids.js";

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

// Raid utility worth having at least one of.
const UTILITY = [
  ["Fortitude", m => m.classId === 5],
  ["Arcane Intellect", m => m.classId === 8],
  ["Mark of the Wild", m => m.classId === 11],
  ["Decurse", m => m.classId === 8 || m.classId === 11],
  ["Totems or Blessings", m => m.classId === 7 || m.classId === 2],
  ["Tranquilizing Shot", m => m.classId === 3 && m.level >= 60],
  ["Summons and Healthstones", m => m.classId === 9],
  ["Battle Rez", m => m.classId === 11 && m.level >= 20],
];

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
  state.members = eligible.map(m => ({ ...m, spec: null, trees: [], coming: true }));
  syncHash();

  // Specs: a few lookups at a time.
  let done = 0;
  const queue = [...state.members];
  const progress = () => setStatus(`Reading talents: <b>${done}</b> of ${state.members.length} members of <b>${esc(state.guild)}</b>…`);
  progress();
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let m; (m = queue.shift());) {
      try { const c = await relay("character", m.slug); m.spec = c.spec; m.trees = c.trees || []; m.gear = c.gear || null; }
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

function recommend() {
  const size = state.size, pool = state.members.filter(m => m.coming && !state.ranksOut.has(m.rank));
  const rank = (a, b) => (b.level || 0) - (a.level || 0) || a.name.localeCompare(b.name);
  // Damage dealers with the same loot competition: the one who needs gear more first (fewer epics and rares).
  const dpsRank = state.needGear ? (a, b) => (a.level !== b.level ? rank(a, b) : gearScore(a) - gearScore(b) || rank(a, b)) : rank;
  const pick = [], used = new Set();
  const take = (role, n) => {
    const got = pool.filter(m => m.role === role && !used.has(m.slug)).sort(rank).slice(0, n);
    got.forEach(m => { used.add(m.slug); pick.push(m); });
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
    used.add(best.slug); pick.push(best); dps++;
  }
  state.short = {
    tank: state.targets.tank - tanks,
    healer: state.targets.healer - heals,
    dps: dpsWanted - dps,
  };
  state.groups = arrange(pick, size / 5);
  state.bench = pool.filter(m => !used.has(m.slug)).sort(rank).map(m => m.slug);
  state.picked = null;
  render();
  syncHash();
}

// Groups of 5: physical damage together, casters together, healers filling in; one shaman or paladin per group
// where there are enough (totems and auras only reach their own group).
function arrange(list, n) {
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
  const free = g => 5 - g.length;
  let gi = 0;
  const place = arr => { for (const m of arr) { while (gi < n && free(groups[gi]) === 0) gi++; if (gi < n) groups[gi].push(m); else return false; } return true; };
  place(phys);
  if (gi + 1 < n && groups[gi].length > 1 && cast.length) gi++;   // casters start a fresh group when there's one left
  place(cast);
  gi = 0; place([...heal, ...extraSupport]);
  // Anyone not placed yet (small raids) goes into the first group with room.
  const placed = new Set(groups.flat());
  for (const m of list) if (!placed.has(m)) groups.find(g => g.length < 5)?.push(m);
  optimize(groups);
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
  const melee = n("melee") + n("tank"), phys = melee + n("ranged"), mana = n("caster") + n("healer");
  let buff = 0;
  if (has(m => m.classId === 7)) buff += 2 * phys + 1.5 * mana;                     // totems
  if (has(m => m.classId === 1)) buff += 1.5 * melee;                                // Battle Shout
  if (has(m => m.classId === 3)) buff += phys;                                       // Trueshot Aura
  if (has(m => m.classId === 11 && m.role === "melee")) buff += melee;               // Leader of the Pack
  if (has(m => m.classId === 11 && m.role === "caster")) buff += n("caster");        // Moonkin aura
  if (has(m => m.classId === 2)) buff += 0.5 * g.length;                             // paladin aura
  return s + 0.2 * buff;
}

// What a group header says: its shape, and any drops two of its members would both want.
function groupNote(g) {
  const n = r => g.filter(m => m.role === r).length, dps = g.length - n("tank") - n("healer");
  const ok = n("tank") === 1 && n("healer") === 1 && dps === 3;
  const loot = {}, cls = {};
  for (const m of g) { (loot[lootGroup(m)] ||= []).push(m); (cls[m.classId] ||= []).push(m); }
  const clash = [
    ...Object.entries(cls).filter(([, l]) => l.length > 1).map(([c, l]) => `${l.length} ${CLASSES[c].name.toLowerCase()}s share a tier set`),
    ...Object.entries(loot).filter(([k, l]) => l.length > 1 && new Set(l.map(m => m.classId)).size > 1).map(([k, l]) => `${l.length} want ${LOOT_SHORT[k]}`),
  ];
  return { shape: `${n("tank")} tank · ${n("healer")} healer · ${dps} damage`, ok, clash };
}

// Swap players between groups (or into an empty slot) while that raises the total score.
function optimize(groups) {
  for (let pass = 0; pass < 300; pass++) {
    let best = 0, move = null;
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const A = groups[a], B = groups[b], base = groupScore(A) + groupScore(B);
      const ia = [...A.keys(), ...(A.length < 5 ? [-1] : [])], ib = [...B.keys(), ...(B.length < 5 ? [-1] : [])];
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
    title="${esc(`${m.name}: ${m.spec || "no talents read"} ${CLASSES[m.classId].name}, level ${m.level}`)}">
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
    <div class="stat"><span>In the raid</span><b>${inRaid.length}</b><small>of ${state.size}${state.bench.length ? ` · ${state.bench.length} on the bench` : ""}</small></div>
    ${warn.length ? `<p class="warn">Not enough people: ${warn.join(", ")}. ${state.minLevel > 1 ? "Try a lower minimum level, or mark more people as coming." : ""}</p>` : ""}`;

  // Groups
  $("#groups").innerHTML = state.groups.map((g, i) => {
    const note = groupNote(g.map(bySlug).filter(Boolean));
    return `
    <div class="group${note.ok && !note.clash.length ? " good" : ""}" data-group="${i}">
      <h3>Group ${i + 1}</h3>
      <p class="gnote"><span class="${note.ok ? "okc" : "warnc"}">${note.ok ? "✓ " : ""}${note.shape}</span>${note.clash.map(c => `<span class="warnc">⚠ ${esc(c)}</span>`).join("")}</p>
      ${[...g].sort((x, y) => ROLE_ORDER[bySlug(x)?.role] - ROLE_ORDER[bySlug(y)?.role]).map(chip).join("")}
      ${Array.from({ length: 5 - g.length }, () => `<button class="chip empty" data-group="${i}">empty slot</button>`).join("")}
    </div>`;
  }).join("");
  $("#bench").innerHTML = state.bench.map(chip).join("") || `<span class="muted">Nobody on the bench.</span>`;
  $("#hint").textContent = state.picked
    ? `Moving ${bySlug(state.picked)?.name}: tap someone to swap, or an empty slot. Tap them again to cancel.`
    : "Tap a player, then another player or an empty slot, to swap them.";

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

  // Utility
  $("#utility").innerHTML = [...UTILITY, ...(RAIDS[state.raid]?.utility || [])].map(([name, has]) => {
    const ok = inRaid.some(has);
    return `<li class="${ok ? "ok" : "miss"}">${ok ? "✓" : "✗"} ${name}</li>`;
  }).join("");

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
      <td>${raidSet.has(m.slug) ? `<span class="in">In the raid</span>` : state.ranksOut.has(m.rank) ? `<span class="muted">Rank left out</span>` : m.coming ? `<span class="muted">Bench</span>` : `<span class="muted">Not coming</span>`}</td>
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

// ---- Shareable links: settings and edits in the address (nothing is stored) -------------------------------------
function syncHash() {
  if (!state.guild) return;
  const p = [`g=${encodeURIComponent(state.guild)}`, `s=${state.size}`, `lvl=${state.minLevel}`];
  if (state.raid) p.push(`r=${state.raid}`);
  const d = DEFAULT_TARGETS[state.size];
  if (state.targets.tank !== d.tank) p.push(`tk=${state.targets.tank}`);
  if (state.targets.healer !== d.healer) p.push(`hl=${state.targets.healer}`);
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

// ---- Raid prep (resistances and consumables) -----------------------------------------------------------------
function renderPrep(inRaid) {
  const r = RAIDS[state.raid] || RAIDS[""];
  const box = $("#prep");
  const count = role => inRaid.filter(m => m.role === role).length;
  const list = items => items.map(([id, name, note]) =>
    `<li><a href="https://www.wowhead.com/forever/item=${id}" target="_blank" rel="noopener">${esc(name)}</a> <small class="muted">${esc(note)}</small></li>`).join("");
  const head = state.raid ? esc(r.name) : "Any raid";
  let html = `<h2>Prepare for ${head}</h2>`;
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
    `**${state.guild}: ${state.size}-person raid** (${n("tank")} tanks, ${n("healer")} healers, ${n("dps")} damage)`,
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
  if (b.classList.contains("empty")) {
    if (!state.picked) return;
    const [list, j] = where(state.picked);
    list.splice(j, 1);
    state.groups[+b.dataset.group].push(state.picked);
    state.picked = null; render(); return;
  }
  const slug = b.dataset.slug;
  if (!state.picked) { state.picked = slug; render(); return; }
  if (state.picked === slug) { state.picked = null; render(); return; }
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
      state.size = r.size; state.targets = { ...DEFAULT_TARGETS[r.size] };
      $("#size").value = state.size; $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
    }
    if (state.members.length) { recommend(); syncHash(); }
  };
  $("#size").onchange = () => {
    state.size = +$("#size").value;
    state.targets = { ...DEFAULT_TARGETS[state.size] };
    $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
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
  if (+h.get("lvl")) state.minLevel = Math.max(1, Math.min(60, +h.get("lvl")));
  readPending(h);
  $("#needGear").checked = state.needGear;
  state.targets = { ...DEFAULT_TARGETS[state.size] };
  $("#raid").innerHTML = Object.entries(RAIDS).map(([k, r]) => `<option value="${k}">${esc(r.name)}${r.size ? ` (${r.size})` : ""}</option>`).join("");
  if (RAIDS[h.get("r")]?.size) { state.raid = h.get("r"); state.size = RAIDS[state.raid].size; state.targets = { ...DEFAULT_TARGETS[state.size] }; }
  $("#raid").value = state.raid;
  $("#size").value = state.size; $("#minLevel").value = state.minLevel;
  $("#tanks").value = state.targets.tank; $("#healers").value = state.targets.healer;
  if (h.get("g")) { $("#guild").value = h.get("g"); loadGuild(h.get("g")); }
}
init();
