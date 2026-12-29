import * as React from "react"
import { cn } from "cn"
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { addMonths, currentMonth, isMonth, presetRange, RANGE_PRESETS, type MonthRange, type RangePreset } from "@/lib/dates"
import { formatMoney, formatMonth } from "@/lib/format"

/** Native select: gives the iPhone wheel picker and works with keyboard everywhere. */
export function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive md:h-9 md:text-sm dark:bg-input/30 [&>option]:bg-popover [&>optgroup]:bg-popover",
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
}

export function TextInput({ className, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive md:h-9 md:text-sm dark:bg-input/30",
        className
      )}
      {...props}
    />
  )
}

export function FormField({ label, hint, children, className }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export function Money({ value, className, precise }: { value: number; className?: string; precise?: boolean }) {
  return <span className={cn("tabular-nums", className)}>{formatMoney(value, precise)}</span>
}

export function Kpi({
  label,
  value,
  hint,
  tone,
  icon: Icon,
  valueClassName,
  active,
  dimmed,
  onClick,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  tone?: "positive" | "negative" | "muted"
  icon?: React.ComponentType<{ className?: string }>
  valueClassName?: string
  active?: boolean
  dimmed?: boolean
  onClick?: () => void
}) {
  const card = (
    <Card
      size="sm"
      className={cn(
        "h-full min-w-0 transition-all",
        onClick && "hover:bg-muted/30 hover:ring-foreground/25",
        active && "bg-primary/8 ring-2 ring-primary hover:bg-primary/12 hover:ring-primary",
        dimmed && "opacity-55 hover:opacity-90"
      )}
    >
      <CardContent className="flex flex-col gap-1">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {Icon && <Icon className="size-3.5 shrink-0" />}
          <span className="truncate">{label}</span>
          {active && <CheckIcon className="ml-auto size-3.5 shrink-0 text-primary" />}
        </span>
        <span
          title={typeof value === "string" ? value : undefined}
          className={cn(
            "truncate text-xl font-semibold tabular-nums sm:text-2xl",
            tone === "positive" && "text-positive",
            tone === "negative" && "text-deduction",
            tone === "muted" && "text-muted-foreground",
            valueClassName
          )}
        >
          {value}
        </span>
        {hint && (
          <span title={typeof hint === "string" ? hint : undefined} className="truncate text-xs text-muted-foreground">
            {hint}
          </span>
        )}
      </CardContent>
    </Card>
  )
  if (!onClick) return card
  return (
    <button
      type="button"
      aria-pressed={!!active}
      onClick={onClick}
      className="min-w-0 cursor-pointer rounded-xl text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {card}
    </button>
  )
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-sm text-muted-foreground">{children}</div>}
      {action}
    </div>
  )
}

export function ProgressBar({ ratio, state }: { ratio: number; state?: "ok" | "warning" | "over" }) {
  const pct = Math.min(100, Math.max(0, (Number.isFinite(ratio) ? ratio : 1) * 100))
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-all", state === "over" ? "bg-deduction" : state === "warning" ? "bg-tax" : "bg-positive")} style={{ width: `${pct}%` }} />
    </div>
  )
}

/** Modal that is a bottom sheet on phones and a centred dialog on larger screens. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode }) {
  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <div className="relative flex max-h-[92svh] w-full flex-col rounded-t-2xl bg-popover text-popover-foreground ring-1 ring-foreground/10 sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <h2 className="font-semibold">{title}</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <XIcon />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  )
}

export function MonthStepper({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeftIcon />
      </Button>
      <label className="relative">
        <span className="pointer-events-none block min-w-36 px-2 text-center text-sm font-medium">{formatMonth(month)}</span>
        <input type="month" aria-label="Pick month" className="absolute inset-0 cursor-pointer opacity-0" value={month} onChange={(e) => isMonth(e.target.value) && onChange(e.target.value)} />
      </label>
      <Button variant="outline" size="icon" aria-label="Next month" disabled={month >= currentMonth()} onClick={() => onChange(addMonths(month, 1))}>
        <ChevronRightIcon />
      </Button>
    </div>
  )
}

export type RangeState = { preset: RangePreset; range: MonthRange }

export const defaultRangeState = (): RangeState => ({ preset: "this-month", range: presetRange("this-month") })

export function RangePicker({ value, onChange }: { value: RangeState; onChange: (v: RangeState) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.preset === "this-month" || value.preset === "last-month" || (value.preset === "custom" && value.range.from === value.range.to) ? (
        <MonthStepper month={value.range.from} onChange={(m) => onChange({ preset: m === currentMonth() ? "this-month" : "custom", range: { from: m, to: m } })} />
      ) : null}
      <NativeSelect
        aria-label="Date range"
        className="w-auto"
        value={value.preset}
        onChange={(e) => {
          const preset = e.target.value as RangePreset
          onChange({ preset, range: preset === "custom" ? value.range : presetRange(preset) })
        }}
      >
        {RANGE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </NativeSelect>
      {value.preset === "custom" && (
        <span className="flex items-center gap-1 text-sm">
          <TextInput type="month" aria-label="From month" className="w-auto" value={value.range.from} max={value.range.to} onChange={(e) => isMonth(e.target.value) && onChange({ preset: "custom", range: { ...value.range, from: e.target.value } })} />
          <span className="text-muted-foreground">to</span>
          <TextInput type="month" aria-label="To month" className="w-auto" value={value.range.to} min={value.range.from} onChange={(e) => isMonth(e.target.value) && onChange({ preset: "custom", range: { ...value.range, to: e.target.value } })} />
        </span>
      )}
    </div>
  )
}

export function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <div role="tablist" className="inline-flex w-max gap-1 rounded-lg bg-muted p-1">
        {tabs.map((t) => (
          <button
            key={t.value}
            role="tab"
            aria-selected={value === t.value}
            onClick={() => onChange(t.value)}
            className={cn("rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors", value === t.value ? "bg-background text-foreground shadow-sm dark:bg-input/40" : "text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function SectionHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Two-tap delete: first tap arms, second confirms. Avoids modal-on-modal on phones. */
export function ConfirmButton({ onConfirm, children, confirmLabel = "Tap again to confirm", ...props }: Omit<React.ComponentProps<typeof Button>, "onClick"> & { onConfirm: () => void; confirmLabel?: string }) {
  const [armed, setArmed] = React.useState(false)
  React.useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <Button variant="destructive" {...props} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? confirmLabel : children}
    </Button>
  )
}
