import { monthOf } from "../dates"
import { defaultConfig, emptyBudgets, emptyMerchants } from "../defaults"
import { formatMoney } from "../format"
import { slugId } from "../ids"
import { normalizePayee } from "../merchants"
import type { AppConfig, BudgetsFile, Merchant, MerchantIconsFile, MerchantsFile, MonthFile, Transaction } from "../types"
import { PATHS } from "./backend"
import type { DataStore } from "./store"

const upsert = (txn: Transaction) => (doc: MonthFile) => {
  const i = doc.transactions.findIndex((t) => t.id === txn.id)
  if (i >= 0) doc.transactions[i] = txn
  else doc.transactions.push(txn)
  doc.transactions.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
  return doc
}

const remove = (id: string) => (doc: MonthFile) => ({ ...doc, transactions: doc.transactions.filter((t) => t.id !== id) })

/** Saves a transaction into its month file, moving it if an edit changed the month. */
export async function saveTransaction(store: DataStore, txn: Transaction, previous?: Transaction) {
  const month = monthOf(txn.date)
  const label = `${txn.date} ${formatMoney(txn.amount)}`
  const writes = [store.mutate(PATHS.month(month), upsert(txn), `${previous ? "Edit" : "Add"} transaction ${label}`)]
  if (previous && monthOf(previous.date) !== month)
    writes.push(store.mutate(PATHS.month(monthOf(previous.date)), remove(txn.id), `Move transaction ${label} to ${month}`))
  await Promise.all(writes)
}

export const deleteTransaction = (store: DataStore, txn: Transaction) =>
  store.mutate(PATHS.month(monthOf(txn.date)), remove(txn.id), `Delete transaction ${txn.date} ${formatMoney(txn.amount)}`)

export const updateConfig = (store: DataStore, fn: (c: AppConfig) => AppConfig, message: string) =>
  store.mutate(PATHS.config, fn, `Config: ${message}`)

export const updateMerchants = (store: DataStore, fn: (m: MerchantsFile) => MerchantsFile, message: string) =>
  store.mutate(PATHS.merchants, fn, `Merchants: ${message}`)

export const setMerchantIcon = (store: DataStore, merchantId: string, dataUri: string | null, merchantName: string) =>
  store.mutate<MerchantIconsFile>(
    PATHS.merchantIcons,
    (f) => {
      const icons = { ...(f?.icons ?? {}) }
      if (dataUri) icons[merchantId] = dataUri
      else delete icons[merchantId]
      return { version: 1, icons }
    },
    `Merchant icon: ${dataUri ? "set" : "remove"} ${merchantName}`
  )

/**
 * Demotes a tracked merchant to one-off `payee` entries across all loaded/available months,
 * preserving every transaction's description/notes and removing the merchant + its icon.
 */
export async function demoteMerchantToOneOff(store: DataStore, merchant: Merchant): Promise<number> {
  const months = [...store.availableMonths].sort()
  await store.ensureMonths(months)
  const now = new Date().toISOString()
  let touched = 0
  const writes: Promise<void>[] = []
  for (const m of months) {
    const doc = store.get<MonthFile>(PATHS.month(m))
    const matches = doc?.transactions.filter((t) => t.merchantId === merchant.id).length ?? 0
    if (!matches) continue
    touched += matches
    writes.push(
      store.mutate<MonthFile>(
        PATHS.month(m),
        (d) => ({
          ...d,
          transactions: d.transactions.map((t) => {
            if (t.merchantId !== merchant.id) return t
            const next: Transaction = { ...t, payee: t.payee || merchant.name, updatedAt: now }
            delete next.merchantId
            return next
          }),
        }),
        `Demote merchant ${merchant.name} to one-off payee (${matches})`
      )
    )
  }
  writes.push(updateMerchants(store, (f) => ({ ...f, merchants: f.merchants.filter((x) => x.id !== merchant.id) }), `demote ${merchant.name} to one-off`))
  if (store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons[merchant.id]) {
    writes.push(setMerchantIcon(store, merchant.id, null, merchant.name))
  }
  await Promise.all(writes)
  return touched
}

/**
 * Merges `source` merchant into `target`: re-points all transactions across all months,
 * appends `source`'s name + aliases to `target`, and deletes `source` + its icon.
 */
export async function mergeMerchant(store: DataStore, source: Merchant, target: Merchant): Promise<number> {
  if (source.id === target.id) return 0
  const months = [...store.availableMonths].sort()
  await store.ensureMonths(months)
  const now = new Date().toISOString()
  let moved = 0
  const writes: Promise<void>[] = []
  for (const m of months) {
    const doc = store.get<MonthFile>(PATHS.month(m))
    const matches = doc?.transactions.filter((t) => t.merchantId === source.id).length ?? 0
    if (!matches) continue
    moved += matches
    writes.push(
      store.mutate<MonthFile>(
        PATHS.month(m),
        (d) => ({
          ...d,
          transactions: d.transactions.map((t) => (t.merchantId === source.id ? { ...t, merchantId: target.id, updatedAt: now } : t)),
        }),
        `Merge merchant ${source.name} into ${target.name} (${matches})`
      )
    )
  }
  writes.push(
    updateMerchants(
      store,
      (f) => ({
        ...f,
        merchants: f.merchants
          .filter((x) => x.id !== source.id)
          .map((x) => {
            if (x.id !== target.id) return x
            const existing = new Set([x.name, ...(x.aliases ?? [])].map((a) => a.toLowerCase()))
            const additions = [source.name, ...(source.aliases ?? [])].filter((a) => !existing.has(a.toLowerCase()))
            return additions.length ? { ...x, aliases: [...(x.aliases ?? []), ...additions] } : x
          }),
      }),
      `merge ${source.name} into ${target.name}`
    )
  )
  if (store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons[source.id]) {
    writes.push(setMerchantIcon(store, source.id, null, source.name))
  }
  await Promise.all(writes)
  return moved
}

/**
 * Promotes a recurring one-off `payee` into a tracked merchant and links all matching transactions across all months.
 */
export async function promotePayeeToMerchant(
  store: DataStore,
  payeeName: string,
  defaults: { categoryId?: string; subcategoryId?: string } = {}
): Promise<{ merchant: Merchant; linked: number }> {
  const existing = store.get<MerchantsFile>(PATHS.merchants)?.merchants ?? []
  const id = slugId(payeeName, existing.map((m) => m.id))
  const merchant: Merchant = {
    id,
    name: payeeName.trim(),
    ...(defaults.categoryId ? { categoryId: defaults.categoryId } : {}),
    ...(defaults.subcategoryId ? { subcategoryId: defaults.subcategoryId } : {}),
  }
  const key = normalizePayee(payeeName)
  const months = [...store.availableMonths].sort()
  await store.ensureMonths(months)
  const now = new Date().toISOString()
  let linked = 0
  const writes: Promise<void>[] = [updateMerchants(store, (f) => ({ ...f, merchants: [...f.merchants, merchant] }), `promote ${merchant.name}`)]
  for (const m of months) {
    const doc = store.get<MonthFile>(PATHS.month(m))
    const matches = doc?.transactions.filter((t) => !t.merchantId && t.payee && normalizePayee(t.payee) === key).length ?? 0
    if (!matches) continue
    linked += matches
    writes.push(
      store.mutate<MonthFile>(
        PATHS.month(m),
        (d) => ({
          ...d,
          transactions: d.transactions.map((t) => {
            if (t.merchantId || !t.payee || normalizePayee(t.payee) !== key) return t
            const next: Transaction = { ...t, merchantId: merchant.id, updatedAt: now }
            delete next.payee
            return next
          }),
        }),
        `Link ${matches} transactions to promoted merchant ${merchant.name}`
      )
    )
  }
  await Promise.all(writes)
  return { merchant, linked }
}

export const updateBudgets = (store: DataStore, fn: (b: BudgetsFile) => BudgetsFile, message: string) =>
  store.mutate(PATHS.budgets, fn, `Budgets: ${message}`)

/** Creates the starter files in an empty data location. Existing files are left untouched. */
export async function initializeData(store: DataStore) {
  const keep = <T,>(fresh: () => T) => (existing: T) => existing ?? fresh()
  await Promise.all([
    store.mutate<AppConfig>(PATHS.config, (c) => (c?.types ? c : defaultConfig()), "Initialize config"),
    store.mutate<MerchantsFile>(PATHS.merchants, keep(emptyMerchants), "Initialize merchants"),
    store.mutate<BudgetsFile>(PATHS.budgets, keep(emptyBudgets), "Initialize budgets"),
  ])
}

/** Everything currently in the data location, for a JSON backup download. */
export async function exportAll(store: DataStore) {
  const months = [...store.availableMonths].sort()
  await store.ensureMonths(months)
  return {
    exportedAt: new Date().toISOString(),
    config: store.get<AppConfig>(PATHS.config),
    merchants: store.get<MerchantsFile>(PATHS.merchants),
    merchantIcons: store.get<MerchantIconsFile>(PATHS.merchantIcons),
    budgets: store.get<BudgetsFile>(PATHS.budgets),
    months: Object.fromEntries(months.map((m) => [m, store.get<MonthFile>(PATHS.month(m))])),
  }
}
