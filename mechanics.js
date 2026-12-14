// Raid buffs, party buffs, boss debuffs, dispels and utility: who provides each, and how sure we are.
//
// A character only counts as a provider when they actually have it:
//   level: learned from the class trainer at this level in WoW Forever (each checked on Wowhead Forever's spell
//          pages, 2026-12-14; Curse of the Elements is 20 in Forever, per warcraft.wiki.gg and conquestcapped.com);
//   talent: needs this talent, checked by name against the character's talents on the Armory. Talents not readable
//          (hidden profile): CONDITIONAL, never COVERED;
//   conditional: a provider exists but something we can't check is needed (a book, a pet, a race);
//   unknown: we don't know whether WoW Forever works this way.
// Status of each effect: COVERED (a provider who has it), CONDITIONAL (only providers with an unchecked condition),
// MISSING (no provider), UNKNOWN (only providers whose mechanics aren't verified for Forever).

export const MECHANICS_VERSION = "WoW Forever trainer levels, checked against each character's Armory talents · reviewed 2026-12-14";

const WAR = 1, PAL = 2, HUN = 3, ROG = 4, PRI = 5, SHA = 7, MAG = 8, LOC = 9, DRU = 11;

export const EFFECTS = [
  // ---- Raid buffs (cast on anyone, so one provider covers the raid)
  { id: "fort", kind: "raid", name: "Power Word: Fortitude", providers: [{ c: PRI, level: 1 }] },
  { id: "ai", kind: "raid", name: "Arcane Intellect", providers: [{ c: MAG, level: 1 }] },
  { id: "motw", kind: "raid", name: "Mark of the Wild", providers: [{ c: DRU, level: 1 }] },
  { id: "spirit", kind: "raid", name: "Divine Spirit", providers: [{ c: PRI, talent: "Divine Spirit" }] },
  { id: "shadowprot", kind: "raid", name: "Shadow Protection", providers: [{ c: PRI, level: 30 }] },
  { id: "might", kind: "raid", name: "Blessing of Might / Wisdom", providers: [{ c: PAL, level: 4 }] },
  { id: "kings", kind: "raid", name: "Blessing of Kings", providers: [{ c: PAL, talent: "Blessing of Kings" }] },

  // ---- Party buffs (only reach the caster's own group of 5)
  { id: "wf", kind: "party", name: "Windfury Totem", for: "melee", providers: [{ c: SHA, level: 32 }] },
  { id: "soe", kind: "party", name: "Strength of Earth Totem", for: "melee", providers: [{ c: SHA, level: 10 }] },
  { id: "goa", kind: "party", name: "Grace of Air Totem", for: "physical", providers: [{ c: SHA, level: 42 }] },
  { id: "manaspring", kind: "party", name: "Mana Spring Totem", for: "mana", providers: [{ c: SHA, level: 26 }] },
  { id: "manatide", kind: "party", name: "Mana Tide Totem", for: "mana", providers: [{ c: SHA, talent: "Mana Tide Totem" }] },
  { id: "bshout", kind: "party", name: "Battle Shout", for: "melee", providers: [{ c: WAR, level: 1 }] },
  { id: "tsa", kind: "party", name: "Trueshot Aura", for: "physical", providers: [{ c: HUN, talent: "Trueshot Aura" }] },
  { id: "lotp", kind: "party", name: "Leader of the Pack", for: "melee", providers: [{ c: DRU, talent: "Leader of the Pack" }] },
  { id: "moonkin", kind: "party", name: "Moonkin Aura", for: "caster", providers: [{ c: DRU, talent: "Moonkin Form" }] },
  { id: "aura", kind: "party", name: "Paladin aura", for: "all", providers: [{ c: PAL, level: 1 }] },
  { id: "bloodpact", kind: "party", name: "Blood Pact (Imp)", for: "all", providers: [{ c: LOC, level: 4 }] },

  // ---- Boss debuffs
  { id: "sunder", kind: "debuff", name: "Sunder Armor", note: "doesn't stack with Expose Armor", providers: [{ c: WAR, level: 10 }] },
  { id: "expose", kind: "debuff", name: "Expose Armor", note: "doesn't stack with Sunder Armor", providers: [{ c: ROG, level: 14 }] },
  { id: "ff", kind: "debuff", name: "Faerie Fire", providers: [{ c: DRU, level: 18 }] },
  { id: "cor", kind: "debuff", name: "Curse of Recklessness", curse: true, providers: [{ c: LOC, level: 14 }] },
  { id: "coe", kind: "debuff", name: "Curse of the Elements", curse: true, providers: [{ c: LOC, level: 20 }] },
  // No Curse of Shadow: WoW Forever's warlock trainer doesn't teach it (warcraft.wiki.gg, conquestcapped.com).
  { id: "demo", kind: "debuff", name: "Demoralizing Shout / Roar", providers: [{ c: WAR, level: 14 }, { c: DRU, level: 10 }] },
  { id: "tclap", kind: "debuff", name: "Thunder Clap", providers: [{ c: WAR, level: 6 }] },
  { id: "jow", kind: "debuff", name: "Judgement of Wisdom / Light", providers: [{ c: PAL, level: 30 }] },
  { id: "mark", kind: "debuff", name: "Hunter's Mark", providers: [{ c: HUN, level: 6 }] },
  { id: "wc", kind: "debuff", name: "Winter's Chill", providers: [{ c: MAG, talent: "Winter's Chill" }] },
  { id: "scorch", kind: "debuff", name: "Improved Scorch", providers: [{ c: MAG, talent: "Improved Scorch" }] },
  { id: "weaving", kind: "debuff", name: "Shadow Weaving", providers: [{ c: PRI, talent: "Shadow Weaving" }] },
  { id: "isb", kind: "debuff", name: "Improved Shadow Bolt", providers: [{ c: LOC, talent: "Improved Shadow Bolt" }] },

  // ---- Dispels (on your own raid)
  { id: "dmagic", kind: "dispel", name: "Magic", providers: [{ c: PRI, level: 18 }, { c: PAL, level: 42 }] },
  { id: "dcurse", kind: "dispel", name: "Curse", providers: [{ c: MAG, level: 18 }, { c: DRU, level: 24 }] },
  { id: "dpoison", kind: "dispel", name: "Poison", providers: [{ c: DRU, level: 14 }, { c: SHA, level: 16 }, { c: PAL, level: 8 }] },
  { id: "ddisease", kind: "dispel", name: "Disease", providers: [{ c: PRI, level: 14 }, { c: SHA, level: 22 }, { c: PAL, level: 8 }] },

  // ---- Utility
  { id: "brez", kind: "utility", name: "Battle resurrection", providers: [{ c: DRU, level: 20 }, { c: LOC, level: 18, label: "Soulstone (placed before the pull)" }] },
  { id: "innervate", kind: "utility", name: "Innervate", providers: [{ c: DRU, level: 40 }] },
  { id: "pi", kind: "utility", name: "Power Infusion", providers: [{ c: PRI, talent: "Power Infusion" }] },
  { id: "summon", kind: "utility", name: "Summons and Healthstones", providers: [{ c: LOC, level: 20 }] },
  { id: "tranq", kind: "utility", name: "Tranquilizing Shot", providers: [{ c: HUN, level: 60, conditional: "learned from a tome that drops from Lucifron in Molten Core" }] },
  { id: "fear", kind: "utility", name: "Fear protection", providers: [{ c: SHA, level: 18, label: "Tremor Totem" }, { c: PRI, level: 20, label: "Fear Ward", conditional: "dwarf priests only; the Armory data we read has no race" }] },
];

export const KIND_LABEL = {
  raid: "Raid buffs", party: "Party buffs (own group only)", debuff: "Boss debuffs", dispel: "Dispels", utility: "Utility",
};

// Does this character provide it? "yes" | "conditional" | "unknown" | null
export function provides(m, p) {
  if (m.classId !== p.c) return null;
  if (p.level && (m.level || 0) < p.level) return null;
  if (p.talent) {
    if (!Array.isArray(m.talents)) return "conditional";        // talents not readable
    if (!m.talents.includes(p.talent)) return null;
  }
  if (p.unknown) return "unknown";
  if (p.conditional) return "conditional";
  return "yes";
}

// Status of one effect for a list of characters, with who provides it.
export function coverage(effect, list) {
  const yes = [], cond = [], unk = [];
  for (const m of list) for (const p of effect.providers) {
    const r = provides(m, p);
    if (r === "yes") yes.push({ m, p });
    else if (r === "conditional") cond.push({ m, p });
    else if (r === "unknown") unk.push({ m, p });
  }
  const status = yes.length ? "covered" : cond.length ? "conditional" : unk.length ? "unknown" : "missing";
  return { status, yes, cond, unk };
}

// Why a provider is only conditional / unknown, for the explanation.
export function reason(e, entries) {
  return [...new Set(entries.map(({ m, p }) => p.unknown || p.conditional || (p.talent && !Array.isArray(m.talents) ? `needs the ${p.talent} talent; talents not readable` : "")).filter(Boolean))].join("; ");
}
