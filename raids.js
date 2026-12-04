// Raid prep: which raid, what resistance it calls for, and the consumables to bring per role.
// Only items that exist in WoW Forever (Forever renamed or replaced some Classic ones: there is no craftable
// Major Healing Potion, but there is a Major Discolored Healing Potion: a big instant heal you partly lose again). Prices come live from the market tools
// site's auction house data (Tokenclanker/wow-forever-favor, data/prices.json), for the guild's faction.

export const PRICES_URL = "https://tokenclanker.github.io/wow-forever-favor/data/prices.json";

// [item id, name, note]
const C = {
  gfpp: [13457, "Greater Fire Protection Potion", "absorbs fire damage for an hour"],
  fpp: [6049, "Fire Protection Potion", "cheaper, absorbs less"],
  heal: [241650, "Major Discolored Healing Potion", "emergency burst heal; you take most of it back over time"],
  bandage: [14530, "Heavy Runecloth Bandage", "between pulls"],
  lip: [3387, "Limited Invulnerability Potion", "drop threat from physical hits"],
  gfort: [250335, "Elixir of Greater Fortitude", "health"],
  gdef: [13445, "Elixir of Greater Defense", "armor"],
  stoneshield: [13455, "Greater Stoneshield Potion", "big armor boost"],
  titans: [13510, "Flask of the Titans", "health, lasts through death"],
  rage: [13442, "Mighty Rage Potion", "warriors: rage and strength"],
  mongoose: [13452, "Elixir of the Mongoose", "agility and crit"],
  brute: [13453, "Elixir of Brute Force", "strength and stamina"],
  gagi: [9187, "Elixir of Greater Agility", "cheaper agility"],
  stone: [12404, "Dense Sharpening Stone", "bladed weapons"],
  weight: [12643, "Dense Weightstone", "blunt weapons"],
  dumplings: [20452, "Smoked Desert Dumplings", "strength food"],
  squid: [13928, "Grilled Squid", "agility food"],
  arcane: [13454, "Greater Arcane Elixir", "spell damage"],
  shadow: [9264, "Elixir of Shadow Power", "warlocks and shadow priests"],
  frost: [17708, "Elixir of Frost Power", "frost mages"],
  supreme: [13512, "Flask of Supreme Power", "spell damage, lasts through death"],
  wizardOil: [20750, "Wizard Oil", "spell damage on your weapon"],
  tuber: [18254, "Runn Tum Tuber Surprise", "intellect food"],
  mana: [13444, "Major Mana Potion", "mana back mid-fight"],
  mageblood: [250341, "Greater Mageblood Elixir", "mana regeneration"],
  sages: [13447, "Elixir of the Sages", "intellect and spirit"],
  wisdom: [13511, "Flask of Distilled Wisdom", "big mana pool, lasts through death"],
  nightfin: [13931, "Nightfin Soup", "mana regeneration food"],
  rejuv: [18253, "Major Rejuvenation Potion", "health and mana"],
};

// Consumables per role, for any raid.
export const BY_ROLE = {
  tank: [C.gfort, C.gdef, C.stoneshield, C.heal, C.titans, C.rage, C.lip],
  melee: [C.mongoose, C.brute, C.gagi, C.stone, C.weight, C.dumplings, C.heal, C.rage],
  ranged: [C.mongoose, C.gagi, C.squid, C.heal, C.bandage],
  caster: [C.arcane, C.shadow, C.frost, C.supreme, C.wizardOil, C.tuber, C.mana],
  healer: [C.mana, C.mageblood, C.sages, C.wisdom, C.nightfin, C.rejuv],
};

export const RAIDS = {
  "": { name: "Any raid (choose a size)" },
  barrow: {
    name: "Barrow Deeps", size: 10, targets: { tank: 2, healer: 3 },
    unknown: "Barrow Deeps is new in WoW Forever and opens on December 9, 2026. Blizzard hasn't described its boss mechanics or damage types yet, so there's no resistance advice. Bring the general consumables for your role.",
  },
  hyjal: {
    name: "Hyjal Summit", size: 20, targets: { tank: 2, healer: 5 },
    unknown: "Hyjal Summit is new in WoW Forever and opens on December 9, 2026. Its boss mechanics and damage types haven't been revealed yet, so there's no resistance advice. Bring the general consumables for your role. Old Burning Crusade Hyjal guides don't apply: it's a different raid.",
  },
  ony: {
    name: "Onyxia's Lair", size: 40, targets: { tank: 3, healer: 10 },
    resist: [
      { type: "Fire", who: "Everyone, most of all the main tank", why: "Onyxia's fight is the same three phases as Classic, with lots of fire: Flame Breath on the tank, Fireballs on random players, and Deep Breath across the room in phase 2." },
    ],
    extra: { all: [C.gfpp, C.fpp] },
    utility: [["Tremor Totem for the phase 3 fear (Bellowing Roar)", m => m.classId === 7]],
    notes: "Attunement: the Drakefire Amulet quest chain, nearly the same as Classic.",
  },
};
