// Maps hisab-kitab (legacy) reference data onto expen-saur's taxonomy.
// Only the generic codes from the public hisab-kitab template live here; your merchants and any extra rules are read from private files.

/** Legacy subcategory code → [categoryId, subcategoryId?] in the starter taxonomy. */
export const SUBCATEGORY_MAP = {
  FOOD_ONLINE_DELIVERY: ["food", "online-order"],
  FOOD_SNACKS: ["food", "quick-commerce"],
  FOOD_FRUITS: ["food", "fruits"],
  FOOD_PROTEIN: ["food", "protein-essentials"],
  FOOD_WATER: ["housing", "water"],
  FOOD_MILK: ["food", "food-other"],
  FOOD_DRY_FRUITS_NUTS: ["food", "food-other"],
  FOOD_DINEIN: ["food", "food-other"],
  FOOD_CAFE: ["food", "food-other"],
  TRANSPORT_CAB: ["travel", "cab"],
  TRANSPORT_AUTO: ["travel", "auto"],
  TRANSPORT_BUS: ["travel", "bus"],
  TRANSPORT_METRO: ["travel"],
  TRANSPORT_FUEL: ["vehicle", "fuel"],
  TRANSPORT_PETROL: ["vehicle", "fuel"],
  TRANSPORT_INSURANCE: ["vehicle", "vehicle-insurance"],
  TRANSPORT_PARKING: ["vehicle"],
  TRAVEL_FLIGHTS: ["travel", "flight"],
  TRAVEL_HOTELS: ["travel"],
  TRAVEL_TOURS: ["travel"],
  TRAVEL_RAILWAYS: ["travel"],
  HOME_RENT: ["housing", "rent"],
  HOME_LAUNDRY: ["housing", "laundry"],
  HOME_UTILITIES: ["housing"],
  ENT_MOVIES: ["entertainment", "cinema"],
  ENT_EVENTS: ["entertainment"],
  ENT_GAMING: ["entertainment"],
  ENT_BOOKS: ["entertainment"],
  EDU_COURSES: ["subscriptions", "subscription-other"],
  EDU_UPSKILLING: ["subscriptions", "subscription-other"],
  RECHARGE_MOBILE: ["subscriptions", "recharges"],
  RECHARGE_DATA: ["subscriptions", "recharges"],
  RECHARGE_SUBSCRIPTIONS: ["subscriptions", "subscription-other"],
  SHOP_CLOTHES: ["shopping", "clothes"],
  SHOP_ELECTRONICS: ["shopping", "electronics"],
  SHOP_TOILETRIES: ["housing", "toiletries"],
  SHOP_HOME_APPLIANCES: ["shopping", "home-kitchen"],
  SHOP_BOTTLES: ["shopping", "home-kitchen"],
  SHOP_GROCERIES: ["food", "food-other"],
  SHOP_TOYS: ["shopping", "shopping-other"],
  SHOP_STATIONERY: ["shopping", "shopping-other"],
  SHOP_MISC: ["shopping", "shopping-other"],
  HEALTH_DOCTOR: ["health"],
  HEALTH_MEDICINES: ["health", "medicines"],
  HEALTH_TESTS: ["health", "lab-test"],
  HEALTH_INSURANCE: ["health", "health-insurance"],
  SPORTS_GYM: ["health", "gym"],
  SPORTS_EQUIPMENT: ["shopping", "sports-gear"],
  PERSONAL_HAIRCUT: ["shopping", "personal-care"],
}

/** Legacy category code → fallback when the subcategory is unknown. */
export const CATEGORY_MAP = {
  FOOD_DINING: ["food"],
  TRANSPORT: ["travel"],
  TRAVEL: ["travel"],
  HOUSING_UTILITIES: ["housing"],
  ENTERTAINMENT: ["entertainment"],
  EDUCATION: ["subscriptions", "subscription-other"],
  RECHARGES: ["subscriptions"],
  SHOPPING: ["shopping"],
  HEALTHCARE: ["health"],
  SPORTS: ["entertainment", "sports"],
  PERSONAL_CARE: ["shopping", "personal-care"],
}

/**
 * Extra mappings kept in a private, gitignored rules file (they can reveal personal habits):
 * { "subcategories": {CODE: [cat, sub]}, "categories": {CODE: [cat]}, "names": [["regex", [cat, sub]]] }
 */
export const emptyRules = () => ({ subcategories: {}, categories: {}, names: [] })

export function mapLegacy(name, def, rules = emptyRules()) {
  for (const [pattern, target] of rules.names ?? []) if (new RegExp(pattern, "i").test(name)) return target
  const sub = def?.subcategory && (rules.subcategories?.[def.subcategory] ?? SUBCATEGORY_MAP[def.subcategory])
  if (sub) return sub
  return (def?.category && (rules.categories?.[def.category] ?? CATEGORY_MAP[def.category])) || []
}

const slug = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "merchant"

const readable = (code) =>
  code
    .toLowerCase()
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")

/**
 * Converts legacy merchants.json (+ aliases.json) to expen-saur merchants.
 * Archived duplicates (statement names like "BLINK_COMMERCE_PVT_LTD") become aliases of the active merchant with the same display name.
 */
export function convertMerchants(legacyMerchants, legacyAliases = {}, rules = emptyRules()) {
  const entries = Object.entries(legacyMerchants)
  const byName = new Map()
  const out = []
  const ids = new Set()

  for (const [code, m] of entries) {
    if (m.archived || !m.name) continue
    const key = m.name.trim().toLowerCase()
    if (byName.has(key)) {
      byName.get(key).aliases.add(readable(code))
      continue
    }
    let id = slug(m.name)
    for (let i = 2; ids.has(id); i++) id = `${slug(m.name)}-${i}`
    ids.add(id)
    const [categoryId, subcategoryId] = mapLegacy(m.name, m.default, rules)
    const merchant = { id, name: m.name.trim(), aliases: new Set(), legacyCode: code }
    if (categoryId) merchant.categoryId = categoryId
    if (subcategoryId) merchant.subcategoryId = subcategoryId
    byName.set(key, merchant)
    out.push(merchant)
  }

  const byCode = new Map(out.map((m) => [m.legacyCode, m]))
  for (const [code, m] of entries) {
    if (!m.archived || !m.name) continue
    const target = byName.get(m.name.trim().toLowerCase())
    if (target && readable(code).toLowerCase() !== target.name.toLowerCase()) target.aliases.add(readable(code))
  }
  for (const [alias, a] of Object.entries(legacyAliases)) {
    if (a?.kind !== "merchant") continue
    const target = byCode.get(a.value)
    if (target && alias.toLowerCase() !== target.name.toLowerCase()) target.aliases.add(alias)
  }

  return out
    .map(({ aliases, legacyCode: _legacy, ...m }) => ({ ...m, ...(aliases.size ? { aliases: [...aliases].sort() } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Legacy {CODE: {name}} maps (locations, people, tags) → [{id, name}]. */
export function convertNamed(legacy = {}) {
  return Object.values(legacy)
    .filter((v) => v?.name && !v.archived)
    .map((v) => ({ id: slug(v.name), name: v.name }))
}
