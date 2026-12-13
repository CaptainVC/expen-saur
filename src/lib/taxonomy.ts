import type { AppConfig, Category, Merchant, PaymentSource, ReimbursementKind, ReimbursementSubcategory, Subcategory, Transaction, TxnType, TypeKind } from "./types"

export type Lookup = {
  types: Map<string, TxnType>
  categories: Map<string, Category>
  subcategories: Map<string, Subcategory>
  reimbursementSubcategories: Map<string, ReimbursementSubcategory>
  sources: Map<string, PaymentSource>
  merchants: Map<string, Merchant>
  merchantIcons: Map<string, string>
  tags: Map<string, string>
  locations: Map<string, string>
  people: Map<string, string>
}

const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]))
const names = (items: { id: string; name: string }[]) => new Map(items.map((i) => [i.id, i.name]))

export function buildLookup(config: AppConfig, merchants: Merchant[], merchantIcons?: Record<string, string>): Lookup {
  return {
    types: byId(config.types),
    categories: byId(config.categories),
    subcategories: byId(config.subcategories),
    reimbursementSubcategories: byId(config.reimbursementSubcategories ?? []),
    sources: byId(config.sources),
    merchants: byId(merchants),
    merchantIcons: new Map(Object.entries(merchantIcons ?? {})),
    tags: names(config.tags),
    locations: names(config.locations),
    people: names(config.people),
  }
}

export const UNKNOWN = "Unknown"

export function kindOf(t: Transaction, lookup: Lookup): TypeKind {
  return lookup.types.get(t.typeId)?.kind ?? "expense"
}

export const isRefund = (t: Transaction, lookup: Lookup) => t.refund === true || lookup.categories.get(t.categoryId)?.refund === true

/** A refund attached to an expense-kind category so it nets against that category, merchant and budget. */
export const isCategorizedRefund = (t: Transaction, lookup: Lookup) => isRefund(t, lookup) && kindOf(t, lookup) === "expense"

export const isSpend = (t: Transaction, lookup: Lookup) => kindOf(t, lookup) === "expense" && !isRefund(t, lookup)

/** Orthogonal reimbursement classification, with fallback to legacy reimbursable/non-reimbursable categories. */
export function reimbursementKindOf(t: Transaction, lookup: Lookup): ReimbursementKind | undefined {
  if (t.reimbursementKind) return t.reimbursementKind
  if (lookup.categories.get(t.categoryId)?.reimbursable) return "reimbursable"
  if (t.categoryId === "non-reimbursable") return "non-reimbursable"
  return undefined
}

export const isReimbursable = (t: Transaction, lookup: Lookup) => reimbursementKindOf(t, lookup) === "reimbursable"
export const isNonReimbursable = (t: Transaction, lookup: Lookup) => reimbursementKindOf(t, lookup) === "non-reimbursable"
export const isForOthers = (t: Transaction, lookup: Lookup) => reimbursementKindOf(t, lookup) !== undefined

export const typeName = (id: string | undefined, l: Lookup) => (id && l.types.get(id)?.name) || UNKNOWN
export const categoryName = (id: string | undefined, l: Lookup) => (id && l.categories.get(id)?.name) || UNKNOWN
export const subcategoryName = (id: string | undefined, l: Lookup) => (id ? l.subcategories.get(id)?.name : undefined) ?? "—"
export const reimbursementSubcategoryName = (id: string | undefined, l: Lookup) => (id ? l.reimbursementSubcategories.get(id)?.name : undefined) ?? "—"
export const sourceName = (id: string | undefined, l: Lookup) => (id && l.sources.get(id)?.name) || UNKNOWN
export const merchantName = (id: string | undefined, l: Lookup) => (id ? l.merchants.get(id)?.name : undefined)

/** Human label for a transaction row: merchant, then one-off payee, then description, then category. */
export function txnTitle(t: Transaction, l: Lookup): string {
  return merchantName(t.merchantId, l) || t.payee || t.description || subcategoryName(t.subcategoryId, l).replace("—", "") || categoryName(t.categoryId, l)
}

const active = <T extends { archived?: boolean }>(items: T[], keepId?: string) =>
  items.filter((i) => !i.archived || (i as unknown as { id: string }).id === keepId)

export const categoriesForType = (config: AppConfig, typeId: string, keepId?: string) =>
  active(
    config.categories.filter((c) => c.typeId === typeId),
    keepId
  )

export const subcategoriesFor = (config: AppConfig, categoryId: string, keepId?: string) =>
  active(
    config.subcategories.filter((s) => s.categoryId === categoryId),
    keepId
  )

export const reimbursementSubcategoriesFor = (config: AppConfig, kind: ReimbursementKind, keepId?: string) =>
  active(
    (config.reimbursementSubcategories ?? []).filter((s) => s.kind === kind),
    keepId
  )

export const activeItems = active

export type ConfigIssue = { level: "error" | "warning"; message: string }

/** Referential checks so a hand-edited config.json doesn't silently break the app. */
export function validateConfig(config: AppConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = []
  const ids = new Set<string>()
  const dupCheck = (kind: string, items: { id: string }[]) => {
    ids.clear()
    for (const i of items) {
      if (ids.has(i.id)) issues.push({ level: "error", message: `Duplicate ${kind} id "${i.id}"` })
      ids.add(i.id)
    }
  }
  dupCheck("type", config.types)
  dupCheck("category", config.categories)
  dupCheck("subcategory", config.subcategories)
  dupCheck("reimbursement subcategory", config.reimbursementSubcategories ?? [])
  dupCheck("payment source", config.sources)
  const typeIds = new Set(config.types.map((t) => t.id))
  const catIds = new Set(config.categories.map((c) => c.id))
  for (const c of config.categories)
    if (!typeIds.has(c.typeId)) issues.push({ level: "error", message: `Category "${c.name}" points to missing type "${c.typeId}"` })
  for (const s of config.subcategories)
    if (!catIds.has(s.categoryId)) issues.push({ level: "error", message: `Subcategory "${s.name}" points to missing category "${s.categoryId}"` })
  if (!config.sources.some((s) => !s.archived)) issues.push({ level: "warning", message: "Add at least one payment source" })
  return issues
}
