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

export function merchantStats(txns: Transaction[]): Map<string, MerchantStats> {
  const stats = new Map<string, MerchantStats>()
  for (const t of txns) {
    if (!t.merchantId) continue
    const s = stats.get(t.merchantId) ?? { count: 0, total: 0 }
    s.count++
    s.total += t.amount
    if (!s.lastDate || t.date > s.lastDate) s.lastDate = t.date
    stats.set(t.merchantId, s)
  }
  return stats
}
