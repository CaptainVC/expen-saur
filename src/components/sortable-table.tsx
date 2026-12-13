import * as React from "react"
import { cn } from "cn"
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon } from "lucide-react"

import type { SortState } from "@/lib/table-sort"

export function SortableHead<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = "left",
  className,
}: {
  label: React.ReactNode
  sortKey: K
  sort: SortState<K>
  onSort: (key: K) => void
  align?: "left" | "right"
  className?: string
}) {
  const active = sort.key === sortKey
  const ariaSort = active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"

  return (
    <th
      aria-sort={ariaSort}
      className={cn("py-2 font-medium select-none", align === "right" && "text-right", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-foreground",
          align === "right" && "flex-row-reverse",
          active && "text-foreground"
        )}
      >
        <span>{label}</span>
        {active ? (
          sort.direction === "asc" ? (
            <ArrowUpIcon className="size-3.5 shrink-0" />
          ) : (
            <ArrowDownIcon className="size-3.5 shrink-0" />
          )
        ) : (
          <ArrowUpDownIcon className="size-3.5 shrink-0 opacity-40" />
        )}
      </button>
    </th>
  )
}
