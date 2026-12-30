import { describe, expect, it } from "vitest"

// @ts-expect-error plain .mjs script without type declarations
import { convertMerchants, mapLegacy } from "../../../scripts/lib/legacy-map.mjs"
import { defaultConfig } from "../defaults"

type Converted = { id: string; name: string; categoryId?: string; subcategoryId?: string; aliases?: string[] }

describe("hisab-kitab migration", () => {
  it("maps legacy codes onto ids that exist in the starter taxonomy", () => {
    const config = defaultConfig()
    const cats = new Set(config.categories.map((c) => c.id))
    const subs = new Map(config.subcategories.map((s) => [s.id, s.categoryId]))
    const samples = [
      ["Any", { category: "FOOD_DINING", subcategory: "FOOD_DINEIN" }],
      ["Any", { category: "TRANSPORT", subcategory: "TRANSPORT_FUEL" }],
      ["Any", { category: "SPORTS", subcategory: "SPORTS_BADMINTON" }],
      ["Any", { category: "SPORTS", subcategory: "SPORTS_GYM" }],
      ["Any", { category: "SPORTS", subcategory: "SPORTS_EQUIPMENT" }],
      ["Any", { category: "SHOPPING", subcategory: "SHOP_TOILETRIES" }],
      ["Any", { category: "PERSONAL_CARE", subcategory: "PERSONAL_HAIRCUT" }],
      ["Any", { category: "PERSONAL_CARE", subcategory: "PERSONAL_OTHER" }],
    ] as const
    for (const [name, def] of samples) {
      const [cat, sub] = mapLegacy(name, def) as [string, string?]
      expect(cats.has(cat)).toBe(true)
      if (sub) expect(subs.get(sub)).toBe(cat)
    }
    expect(mapLegacy("Any", { category: "SPORTS", subcategory: "SPORTS_GYM" })).toEqual(["fitness", "gym"])
    expect(mapLegacy("Any", { category: "SPORTS", subcategory: "SPORTS_EQUIPMENT" })).toEqual(["fitness", "sports-gear"])
    expect(mapLegacy("Any", { category: "SPORTS", subcategory: "SPORTS_BADMINTON" })).toEqual(["fitness", "sports"])
    expect(mapLegacy("Any", { category: "SHOPPING", subcategory: "SHOP_TOILETRIES" })).toEqual(["personal-care", "toiletries"])
    expect(mapLegacy("Any", { category: "PERSONAL_CARE", subcategory: "PERSONAL_HAIRCUT" })).toEqual(["personal-care", "haircut-salon"])
    expect(mapLegacy("Any", { category: "PERSONAL_CARE", subcategory: "PERSONAL_OTHER" })).toEqual(["personal-care"])
  })

  it("lets private rules override the built-in mapping", () => {
    const rules = { subcategories: { CUSTOM_CODE: ["food", "fruits"] }, categories: {}, names: [["acme ai", ["subscriptions", "ai-subscription"]]] }
    expect(mapLegacy("Acme AI Plus", { category: "RECHARGES", subcategory: "RECHARGE_SUBSCRIPTIONS" }, rules)).toEqual(["subscriptions", "ai-subscription"])
    expect(mapLegacy("Shop", { category: "FOOD_DINING", subcategory: "CUSTOM_CODE" }, rules)).toEqual(["food", "fruits"])
    expect(mapLegacy("Shop", { category: "FOOD_DINING", subcategory: "CUSTOM_CODE" })).toEqual(["food"])
  })

  it("folds archived duplicates and short aliases into the active merchant", () => {
    const out = convertMerchants(
      {
        SHOP_X: { name: "Shop X", default: { category: "SHOPPING", subcategory: "SHOP_CLOTHES" } },
        SHOP_X_PVT_LTD: { name: "Shop X", archived: true },
        GONE: { name: "Gone Cafe", archived: true },
      },
      { SX: { kind: "merchant", value: "SHOP_X" }, cash: { kind: "source", value: "cash" } }
    ) as Converted[]
    expect(out).toEqual([{ id: "shop-x", name: "Shop X", categoryId: "shopping", subcategoryId: "clothes", aliases: ["SX", "Shop X Pvt Ltd"] }])
  })
})
