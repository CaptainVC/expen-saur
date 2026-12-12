const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })
const inrPrecise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 })
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 })

export const formatMoney = (n: number, precise = false) => (precise ? inrPrecise : inr).format(n)
export const formatCompact = (n: number) => `₹${compact.format(n)}`

export const formatPercent = (ratio: number) => `${Math.round(ratio * 100)}%`

const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })
const monthFmt = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" })
const shortMonthFmt = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" })

/** Dates are stored as local calendar dates; parse as noon UTC to avoid timezone shifts. */
const asDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`)

export const formatDay = (ymd: string) => dayFmt.format(asDate(ymd))
export const formatMonth = (ym: string) => monthFmt.format(asDate(`${ym}-01`))
export const formatShortMonth = (ym: string) => shortMonthFmt.format(asDate(`${ym}-01`))
