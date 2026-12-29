import { isRefund, type Lookup } from "./taxonomy"
import type { Merchant, Transaction } from "./types"

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()

/** Exact (case/punctuation-insensitive) match on name or any alias. */
export function findMerchant(merchants: Merchant[], text: string): Merchant | undefined {
  const q = norm(text)
  if (!q) return undefined
  return merchants.find((m) => !m.archived && (norm(m.name) === q || m.aliases?.some((a) => norm(a) === q)))
}

/** Ranked suggestions for a typed query: prefix matches first, then substring matches. */
export function suggestMerchants(merchants: Merchant[], text: string, limit = 8): Merchant[] {
  const q = norm(text)
  if (!q) return []
  const scored: [number, Merchant][] = []
  for (const m of merchants) {
    if (m.archived) continue
    const names = [m.name, ...(m.aliases ?? [])].map(norm)
    const score = names.some((n) => n.startsWith(q)) ? 2 : names.some((n) => n.includes(q)) ? 1 : 0
    if (score) scored.push([score, m])
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name))
    .slice(0, limit)
    .map(([, m]) => m)
}

export type MerchantStats = { count: number; total: number; lastDate?: string }

export function merchantStats(txns: Transaction[], lookup?: Lookup): Map<string, MerchantStats> {
  const stats = new Map<string, MerchantStats>()
  for (const t of txns) {
    if (!t.merchantId) continue
    const s = stats.get(t.merchantId) ?? { count: 0, total: 0 }
    const refund = lookup ? isRefund(t, lookup) : t.refund === true
    s.count++
    s.total += refund ? -t.amount : t.amount
    if (!s.lastDate || t.date > s.lastDate) s.lastDate = t.date
    stats.set(t.merchantId, s)
  }
  for (const s of stats.values()) {
    s.total = Math.round(s.total * 100) / 100
  }
  return stats
}

export type PayeeSummary = {
  /** Normalized key for grouping case/punctuation variants. */
  key: string
  /** Most frequent display spelling. */
  name: string
  count: number
  total: number
  lastDate: string
  topCategoryId?: string
  topSubcategoryId?: string
}

/** Finds one-off `payee` names that recurred at least `minCount` times (candidates to promote to a tracked merchant). */
export function repeatPayees(txns: Transaction[], minCount = 2, lookup?: Lookup): PayeeSummary[] {
  const groups = new Map<
    string,
    {
      names: Map<string, number>
      cats: Map<string, number>
      subs: Map<string, number>
      count: number
      total: number
      lastDate: string
    }
  >()
  for (const t of txns) {
    if (t.merchantId || !t.payee?.trim()) continue
    const raw = t.payee.trim()
    const key = norm(raw)
    if (!key) continue
    let g = groups.get(key)
    if (!g) {
      g = { names: new Map(), cats: new Map(), subs: new Map(), count: 0, total: 0, lastDate: t.date }
      groups.set(key, g)
    }
    const refund = lookup ? isRefund(t, lookup) : t.refund === true
    g.names.set(raw, (g.names.get(raw) ?? 0) + 1)
    g.cats.set(t.categoryId, (g.cats.get(t.categoryId) ?? 0) + 1)
    if (t.subcategoryId) g.subs.set(`${t.categoryId}\0${t.subcategoryId}`, (g.subs.get(`${t.categoryId}\0${t.subcategoryId}`) ?? 0) + 1)
    g.count++
    g.total += refund ? -t.amount : t.amount
    if (t.date > g.lastDate) g.lastDate = t.date
  }
  const topKey = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const out: PayeeSummary[] = []
  for (const [key, g] of groups) {
    if (g.count < minCount) continue
    const topCategoryId = topKey(g.cats)
    const subPairs = [...g.subs.entries()].filter(([k]) => k.startsWith(`${topCategoryId}\0`)).sort((a, b) => b[1] - a[1])
    out.push({
      key,
      name: topKey(g.names) ?? key,
      count: g.count,
      total: Math.round(g.total * 100) / 100,
      lastDate: g.lastDate,
      topCategoryId,
      topSubcategoryId: subPairs[0]?.[0].split("\0")[1],
    })
  }
  return out.sort((a, b) => b.count - a.count || b.total - a.total)
}

export const normalizePayee = norm
