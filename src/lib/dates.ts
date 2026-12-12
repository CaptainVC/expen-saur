const pad = (n: number) => String(n).padStart(2, "0")

export function todayYmd(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const monthOf = (ymd: string) => ymd.slice(0, 7)
export const currentMonth = (now = new Date()) => monthOf(todayYmd(now))

export function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number)
  const idx = y * 12 + (m - 1) + delta
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`
}

/** Inclusive list of months from `from` to `to`. */
export function monthsBetween(from: string, to: string): string[] {
  if (from > to) return []
  const out: string[] = []
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m)
  return out
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number)
  return new Date(y, m, 0).getDate()
}

export type MonthRange = { from: string; to: string }

export type RangePreset = "this-month" | "last-month" | "last-3" | "last-6" | "this-fy" | "last-12" | "custom"

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "this-month", label: "This month" },
  { value: "last-month", label: "Last month" },
  { value: "last-3", label: "Last 3 months" },
  { value: "last-6", label: "Last 6 months" },
  { value: "this-fy", label: "This financial year" },
  { value: "last-12", label: "Last 12 months" },
  { value: "custom", label: "Custom" },
]

/** Indian financial year: April to March. */
export function financialYearStart(ym: string): string {
  const [y, m] = ym.split("-").map(Number)
  return `${m >= 4 ? y : y - 1}-04`
}

export function presetRange(preset: Exclude<RangePreset, "custom">, now = currentMonth()): MonthRange {
  switch (preset) {
    case "this-month":
      return { from: now, to: now }
    case "last-month":
      return { from: addMonths(now, -1), to: addMonths(now, -1) }
    case "last-3":
      return { from: addMonths(now, -2), to: now }
    case "last-6":
      return { from: addMonths(now, -5), to: now }
    case "last-12":
      return { from: addMonths(now, -11), to: now }
    case "this-fy":
      return { from: financialYearStart(now), to: now }
  }
}

export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s)
export const isYmd = (s: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)
