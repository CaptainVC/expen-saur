import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "cn"
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "lucide-react"

import { TextInput } from "@/components/common"
import { Button } from "@/components/ui/button"

export type MultiSelectOption = {
  id: string
  label: string
  hint?: string
  /** Extra searchable text (e.g. merchant aliases). */
  searchText?: string
  /** Optional leading icon/avatar. */
  icon?: React.ReactNode
  italic?: boolean
}

type PopoverPos = { top: number; left: number; width: number }

export function MultiSelectFilter({
  ariaLabel,
  allLabel,
  noneLabel = "None selected",
  pluralLabel,
  placeholder = "Type to filter…",
  options,
  selected,
  onChange,
  allSelectedByDefault = false,
  className,
  triggerClassName,
}: {
  ariaLabel: string
  allLabel: string
  noneLabel?: string
  pluralLabel: string
  placeholder?: string
  options: MultiSelectOption[]
  selected: string[]
  onChange: (ids: string[]) => void
  /**
   * When true, the default unfiltered state has every option checked; unchecking
   * items excludes them, and clearing resets back to all selected.
   */
  allSelectedByDefault?: boolean
  className?: string
  triggerClassName?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [pos, setPos] = React.useState<PopoverPos | null>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const updatePos = React.useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const width = Math.max(rect.width, 256)
    const maxLeft = Math.max(8, window.innerWidth - width - 8)
    const left = Math.min(rect.left, maxLeft)
    const menuH = 310
    const fitsBelow = rect.bottom + 4 + menuH <= window.innerHeight - 8
    const top = fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - menuH - 4)
    setPos({ top, left, width })
  }, [])

  const close = React.useCallback(() => {
    setOpen(false)
    setQuery("")
  }, [])

  React.useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    window.addEventListener("resize", updatePos)
    window.addEventListener("scroll", updatePos, true)
    const t = setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      clearTimeout(t)
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
      window.removeEventListener("resize", updatePos)
      window.removeEventListener("scroll", updatePos, true)
    }
  }, [open, updatePos, close])

  const selectedSet = React.useMemo(() => new Set(selected), [selected])
  const byId = React.useMemo(() => new Map(options.map((o) => [o.id, o])), [options])
  const allIds = React.useMemo(() => options.map((o) => o.id), [options])

  const q = query.trim().toLowerCase()
  const visible = React.useMemo(() => {
    if (!q) return options
    return options.filter((o) => {
      const hay = `${o.label} ${o.hint ?? ""} ${o.searchText ?? ""}`.toLowerCase()
      return hay.includes(q)
    })
  }, [options, q])

  const toggle = (id: string) => {
    onChange(selectedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id])
  }

  const allSelected = options.length > 0 && selected.length === options.length
  const isFiltered = allSelectedByDefault ? !allSelected : selected.length > 0
  const resetSelection = () => onChange(allSelectedByDefault ? allIds : [])

  const triggerLabel = allSelectedByDefault
    ? allSelected
      ? allLabel
      : selected.length === 0
        ? noneLabel
        : selected.length === 1
          ? (byId.get(selected[0])?.label ?? selected[0])
          : `${selected.length}/${options.length} ${pluralLabel}`
    : selected.length === 0
      ? allLabel
      : selected.length === 1
        ? (byId.get(selected[0])?.label ?? selected[0])
        : `${selected.length} ${pluralLabel}`

  return (
    <div className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => {
          if (open) close()
          else {
            updatePos()
            setOpen(true)
          }
        }}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent px-2.5 text-left text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9 md:text-sm dark:bg-input/30",
          isFiltered && "border-primary/50",
          triggerClassName
        )}
      >
        <span className="truncate">{triggerLabel}</span>
        <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
          {isFiltered && (
            <span
              role="button"
              tabIndex={0}
              aria-label={allSelectedByDefault ? `Reset ${ariaLabel} to all` : `Clear ${ariaLabel}`}
              className="rounded p-0.5 hover:bg-muted hover:text-foreground"
              onClick={(e) => {
                e.stopPropagation()
                resetSelection()
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.stopPropagation()
                  resetSelection()
                }
              }}
            >
              <XIcon className="size-3.5" />
            </span>
          )}
          <ChevronDownIcon className={cn("size-4 transition-transform", open && "rotate-180")} />
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
            className="z-50 rounded-lg bg-popover p-1.5 shadow-xl ring-1 ring-foreground/15"
          >
            <div className="relative mb-1.5">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <TextInput
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={placeholder}
                className="h-8 pl-7 text-xs md:h-8 md:text-xs"
              />
            </div>
            <div className="max-h-60 overflow-y-auto">
              {visible.map((o) => {
                const checked = selectedSet.has(o.id)
                return (
                  <div
                    key={o.id}
                    className={cn("group flex items-center gap-1 rounded-md hover:bg-muted", checked && "bg-muted/70")}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(o.id)}
                      className={cn("flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm", checked && "font-medium")}
                    >
                      <span className={cn("flex size-4 shrink-0 items-center justify-center rounded border", checked ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                        {checked && <CheckIcon className="size-3" />}
                      </span>
                      {o.icon}
                      <span className={cn("flex-1 truncate", o.italic && "italic")}>{o.label}</span>
                      {o.hint && <span className="truncate text-xs font-normal text-muted-foreground tabular-nums">{o.hint}</span>}
                    </button>
                    {allSelectedByDefault && options.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onChange([o.id])}
                        className="mr-1 hidden shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-background hover:text-foreground focus-visible:inline-flex group-focus-within:inline-flex group-hover:inline-flex"
                        title={`Show only ${o.label}`}
                      >
                        Only
                      </button>
                    )}
                  </div>
                )
              })}
              {visible.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matches</p>}
            </div>
            {allSelectedByDefault ? (
              <div className="mt-1 flex items-center justify-between gap-2 border-t pt-1.5 text-xs">
                <span className="px-1 text-muted-foreground tabular-nums">
                  {selected.length} of {options.length} selected
                </span>
                <div className="flex items-center gap-1">
                  {!allSelected && (
                    <Button type="button" variant="ghost" size="xs" onClick={() => onChange(allIds)}>
                      Select all
                    </Button>
                  )}
                  {selected.length > 0 && (
                    <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              selected.length > 0 && (
                <div className="mt-1 flex items-center justify-between border-t pt-1.5 text-xs">
                  <span className="px-1 text-muted-foreground">{selected.length} selected</span>
                  <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
                    Clear
                  </Button>
                </div>
              )
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
