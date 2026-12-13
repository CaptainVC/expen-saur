import { describe, expect, it } from "vitest"

import { sortRows, toggleSort, type SortState } from "../table-sort"

type Row = {
  month: string
  income: number
  netCashflow: number
  savingsRate: number | null
}

const rows: Row[] = [
  { month: "2026-06", income: 109150, netCashflow: -22092, savingsRate: 0.14 },
  { month: "2026-04", income: 116753, netCashflow: -102927, savingsRate: 0.32 },
  { month: "2026-12", income: 53, netCashflow: -84527, savingsRate: null },
  { month: "2026-05", income: 137430, netCashflow: 29877, savingsRate: 0.49 },
]

const accessors = {
  month: (r: Row) => r.month,
  income: (r: Row) => r.income,
  netCashflow: (r: Row) => r.netCashflow,
  savingsRate: (r: Row) => r.savingsRate,
}

describe("toggleSort", () => {
  it("flips direction on the active column and uses defaultDirection for a new column", () => {
    let state: SortState<"month" | "income"> = { key: "month", direction: "asc" }
    state = toggleSort(state, "month", "asc")
    expect(state).toEqual({ key: "month", direction: "desc" })

    state = toggleSort(state, "income", "desc")
    expect(state).toEqual({ key: "income", direction: "desc" })

    state = toggleSort(state, "income", "desc")
    expect(state).toEqual({ key: "income", direction: "asc" })
  })
})

describe("sortRows", () => {
  it("sorts months ascending so April appears first", () => {
    const sorted = sortRows(rows, { key: "month", direction: "asc" }, accessors)
    expect(sorted.map((r) => r.month)).toEqual(["2026-04", "2026-05", "2026-06", "2026-12"])
  })

  it("sorts numeric columns including negative values", () => {
    const desc = sortRows(rows, { key: "netCashflow", direction: "desc" }, accessors)
    expect(desc.map((r) => r.month)).toEqual(["2026-05", "2026-06", "2026-12", "2026-04"])

    const asc = sortRows(rows, { key: "netCashflow", direction: "asc" }, accessors)
    expect(asc.map((r) => r.month)).toEqual(["2026-04", "2026-12", "2026-06", "2026-05"])
  })

  it("always places missing values at the bottom", () => {
    const asc = sortRows(rows, { key: "savingsRate", direction: "asc" }, accessors)
    expect(asc.map((r) => r.month)).toEqual(["2026-06", "2026-04", "2026-05", "2026-12"])

    const desc = sortRows(rows, { key: "savingsRate", direction: "desc" }, accessors)
    expect(desc.map((r) => r.month)).toEqual(["2026-05", "2026-04", "2026-06", "2026-12"])
  })
})
