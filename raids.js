// Raid prep: which raid, what resistance it calls for, and the consumables to bring per role.
// Only items that exist in WoW Forever, each checked against its Wowhead Forever tooltip.
// Prices are added by app.js from Tokenclanker/wow-forever-favor's NA Normal (PvE) price data.

// [item id, name, note]
const C = {
  gfpp: [13457, "Greater Fire Protection Potion", "absorbs fire damage for 2 minutes"],
  fpp: [6049, "Fire Protection Potion", "cheaper, absorbs less"],
  heal: [13446, "Major Healing Potion", "emergency heal"],
  bandage: [14530, "Heavy Runecloth Bandage", "between pulls"],
  lip: [3387, "Limited Invulnerability Potion", "immune to physical attacks for 6 seconds"],
  titans: [13510, "Flask of the Titans", "+1200 health, lasts through death"],
  gfort: [250335, "Elixir of Greater Fortitude", "health"],
  gdef: [13445, "Elixir of Greater Defense", "+450 armor"],
  linguine: [250081, "Clam Linguine", "stamina food"],
  rum: [21151, "Rumsey Rum Black Label", "+15 stamina (drink, stacks with food)"],
  chili: [12217, "Dragonbreath Chili", "fire breath on melee hits, stacks with food"],
  stoneshield: [13455, "Greater Stoneshield Potion", "+2000 armor for 2 minutes"],
  rage: [13442, "Mighty Rage Potion", "warriors: rage and strength"],
  mongoose: [13452, "Elixir of the Mongoose", "agility and 2% crit"],
  jujuPower: [12451, "Juju Power", "+30 strength (Winterspring quest reward)"],
  jujuMight: [12460, "Juju Might", "+40 attack power (Winterspring quest reward)"],
  dumplings: [20452, "Smoked Desert Dumplings", "strength food"],
  squid: [13928, "Grilled Squid", "crit food (+1% crit)"],
  frenzy: [250943, "Major Frenzy Potion", "+80 attack power for 30 seconds"],
  stone: [12404, "Dense Sharpening Stone", "bladed weapons"],
  weight: [12643, "Dense Weightstone", "blunt weapons"],
  supreme: [13512, "Flask of Supreme Power", "+150 spell damage, lasts through death"],
  arcane: [13454, "Greater Arcane Elixir", "spell damage"],
  shadow: [9264, "Elixir of Shadow Power", "warlocks and shadow priests (stacks with Greater Arcane)"],
  frost: [17708, "Elixir of Frost Power", "frost mages (stacks with Greater Arcane; an alchemist makes it for you)"],
  nature: [250343, "Elixir of Nature Power", "balance druids and elemental shamans (stacks with Greater Arcane)"],
  wizardOil: [20749, "Brilliant Wizard Oil", "+36 spell damage and healing, +1% spell crit (an enchanter makes it for you)"],
  lobster: [13933, "Lobster Stew", "+28 spell damage food"],
  spellblast: [250937, "Major Spellblasting Potion", "+47 spell damage for 30 seconds"],
  mana: [13444, "Major Mana Potion", "mana back mid-fight"],
  wisdom: [13511, "Flask of Distilled Wisdom", "+2000 mana, lasts through death"],
  cleric: [250333, "Greater Cleric's Elixir", "+40 healing"],
  mageblood: [250341, "Greater Mageblood Elixir", "mana regeneration"],
  sagesTea: [249870, "Sage's Tea", "+44 healing food"],
  manaOil: [20748, "Brilliant Mana Oil", "mana every 5 seconds and +30 healing (an enchanter makes it for you)"],
  rejuv: [18253, "Major Rejuvenation Potion", "health and mana"],
};

// Bind on pickup: never on the auction house, so the page shows that instead of a price. Juju (Wowhead Forever
// tooltips); the Brilliant oils and Elixir of Frost Power (in game, per the guild: Wowhead's Forever pages show no
// binding line, but none was listed or sold on any NA house in a week while plain Wizard Oil sold thousands).
export const BOP = new Set([12451, 12460, 20748, 20749, 17708]);

// Consumables per role, for any raid, most important first. Effects from Wowhead Forever's tooltips and its
// "Consumables and Elixir Stacking" guide (2026-12-14): one flask, one food, one drink, and only one elixir per stat
// (two crit elixirs don't stack; school damage elixirs do stack with Greater Arcane). Intellect elixirs are left out:
// they don't stack with Arcane Intellect.
export const BY_ROLE = {
  tank: [C.titans, C.gfort, C.gdef, C.linguine, C.rum, C.chili, C.stoneshield, C.heal, C.rage, C.lip],
  melee: [C.titans, C.mongoose, C.jujuPower, C.jujuMight, C.dumplings, C.frenzy, C.rage, C.stone, C.weight, C.heal],
  ranged: [C.mongoose, C.jujuMight, C.squid, C.frenzy, C.heal, C.bandage],
  caster: [C.supreme, C.arcane, C.shadow, C.frost, C.nature, C.wizardOil, C.lobster, C.spellblast, C.mana],
  healer: [C.wisdom, C.cleric, C.mageblood, C.sagesTea, C.manaOil, C.mana, C.rejuv],
};

export const RAIDS = {
  "": { name: "Any raid (choose a size)" },
  barrow: {
    name: "Barrow Deeps", size: 10,
    unknown: "Barrow Deeps is new in WoW Forever and opens on December 9, 2026. Blizzard hasn't described its boss mechanics or damage types yet, so there's no resistance advice. Bring the general consumables for your role.",
  },
  hyjal: {
    name: "Hyjal Summit", size: 20,
    unknown: "Hyjal Summit is new in WoW Forever and opens on December 9, 2026. Its boss mechanics and damage types haven't been revealed yet, so there's no resistance advice. Bring the general consumables for your role. Old Burning Crusade Hyjal guides don't apply: it's a different raid.",
  },
  ony: {
    name: "Onyxia's Lair", size: 40,
    resist: [
      { type: "Fire", who: "Everyone, most of all the main tank", why: "Onyxia's fight has three phases with lots of fire: Flame Breath on the tank, Fireballs on random players, and Deep Breath across the room in phase 2." },
    ],
    extra: { all: [C.gfpp, C.fpp] },
    focus: ["fear"],   // Bellowing Roar in phase 3 fears the raid
    notes: "Attunement: the Drakefire Amulet quest chain.",
  },
};
