export type SortDirection = "asc" | "desc"

export type SortState<K extends string = string> = {
  key: K
  direction: SortDirection
}

export type SortValue = number | string | null | undefined

export function toggleSort<K extends string>(
  current: SortState<K>,
  key: K,
  defaultDirection: SortDirection = "desc"
): SortState<K> {
  if (current.key === key) {
    return { key, direction: current.direction === "asc" ? "desc" : "asc" }
  }
  return { key, direction: defaultDirection }
}

function isMissing(value: SortValue): value is null | undefined {
  return value === null || value === undefined || (typeof value === "number" && Number.isNaN(value))
}

export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  accessors: Record<K, (row: T) => SortValue>
): T[] {
  const get = accessors[sort.key]
  const dir = sort.direction === "asc" ? 1 : -1

  return rows
    .map((row, index) => ({ row, index, value: get(row) }))
    .sort((a, b) => {
      const aMissing = isMissing(a.value)
      const bMissing = isMissing(b.value)
      if (aMissing && bMissing) return a.index - b.index
      if (aMissing) return 1
      if (bMissing) return -1

      const av = a.value as number | string
      const bv = b.value as number | string
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv))
      if (cmp !== 0) return cmp * dir
      return a.index - b.index
    })
    .map((entry) => entry.row)
}
