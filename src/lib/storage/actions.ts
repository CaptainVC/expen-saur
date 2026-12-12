import { monthOf } from "../dates"
import { defaultConfig, emptyBudgets, emptyMerchants } from "../defaults"
import { formatMoney } from "../format"
import type { AppConfig, BudgetsFile, MerchantIconsFile, MerchantsFile, MonthFile, Transaction } from "../types"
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
