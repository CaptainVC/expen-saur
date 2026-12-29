import * as React from "react"
import { PencilIcon, PlusIcon } from "lucide-react"

import { ConfirmButton, EmptyState, FormField, Money, MonthStepper, NativeSelect, ProgressBar, SectionHeader, Sheet, SubTabs, TextInput } from "@/components/common"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { useAppData, useTransactions } from "@/hooks/use-data"
import { useNavigate, type Route } from "@/hooks/use-route"
import { netGroupSum } from "@/lib/analytics"
import { budgetAmountFor, budgetStatuses, budgetTotals, type BudgetStatus } from "@/lib/budgets"
import { currentMonth, isMonth } from "@/lib/dates"
import { formatMoney, formatMonth, formatPercent } from "@/lib/format"
import { newId } from "@/lib/ids"
import { updateBudgets } from "@/lib/storage/actions"
import { activeItems, categoryName, subcategoriesFor, subcategoryName } from "@/lib/taxonomy"
import type { Budget } from "@/lib/types"

function budgetLabel(b: Budget, lookup: ReturnType<typeof useAppData>["lookup"]) {
  return b.subcategoryId ? `${categoryName(b.categoryId, lookup)} › ${subcategoryName(b.subcategoryId, lookup)}` : categoryName(b.categoryId, lookup)
}

function BudgetRow({ s, month }: { s: BudgetStatus; month: string }) {
  const { lookup } = useAppData()
  const navigate = useNavigate()
  return (
    <button
      className="flex flex-col gap-1.5 rounded-lg px-1 py-2 text-left hover:bg-muted/50"
      onClick={() => navigate("transactions", "list", { from: month, to: month, category: s.budget.categoryId, subcategory: s.budget.subcategoryId })}
    >
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className={s.budget.subcategoryId ? "truncate pl-3 text-muted-foreground" : "truncate font-medium"}>{s.budget.subcategoryId ? subcategoryName(s.budget.subcategoryId, lookup) : budgetLabel(s.budget, lookup)}</span>
        <span className="shrink-0 tabular-nums">
          <Money value={s.spent} /> <span className="text-muted-foreground">/ {formatMoney(s.limit)}</span>
        </span>
      </div>
      <ProgressBar ratio={s.ratio} state={s.state} />
      <span className={`text-xs ${s.state === "over" ? "text-deduction" : "text-muted-foreground"}`}>
        {s.remaining >= 0 ? `${formatMoney(s.remaining)} left` : `${formatMoney(-s.remaining)} over budget`} · {Number.isFinite(s.ratio) ? formatPercent(s.ratio) : "—"}
      </span>
    </button>
  )
}

function Overview({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { budgets, lookup } = useAppData()
  const navigate = useNavigate()
  const { transactions, loading } = useTransactions({ from: month, to: month })
  const statuses = budgetStatuses(budgets, transactions, month, lookup)
  const totals = budgetTotals(statuses)
  const budgetedCats = new Set(budgets.map((b) => b.categoryId))
  const unbudgeted = netGroupSum(
    transactions.filter((t) => !budgetedCats.has(t.categoryId)),
    (t) => t.categoryId,
    lookup
  ).filter((g) => g.amount > 0)

  // Category budgets first, each followed by its subcategory budgets.
  const ordered = [...statuses].sort((a, b) => categoryName(a.budget.categoryId, lookup).localeCompare(categoryName(b.budget.categoryId, lookup)) || (a.budget.subcategoryId ? 1 : 0) - (b.budget.subcategoryId ? 1 : 0))

  return (
    <div className="flex flex-col gap-4">
      <MonthStepper month={month} onChange={setMonth} />
      {!budgets.length ? (
        <EmptyState title="No budgets yet" action={<Button onClick={() => navigate("budget", "manage")}>Set up budgets</Button>}>
          Allocate a monthly amount to categories or subcategories and track how much is left.
        </EmptyState>
      ) : loading && !transactions.length ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{formatMonth(month)}</CardTitle>
              <CardDescription>
                {formatMoney(totals.spent)} spent of {formatMoney(totals.limit)} budgeted · {totals.remaining >= 0 ? `${formatMoney(totals.remaining)} left` : `${formatMoney(-totals.remaining)} over`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProgressBar ratio={totals.ratio} state={totals.ratio > 1 ? "over" : totals.ratio >= 0.8 ? "warning" : "ok"} />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex flex-col">
              {ordered.map((s) => (
                <BudgetRow key={s.budget.id} s={s} month={month} />
              ))}
            </CardContent>
          </Card>
          {unbudgeted.length > 0 && (
            <Card size="sm">
              <CardHeader>
                <CardTitle>Spending without a budget</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1 text-sm">
                {unbudgeted.map((g) => (
                  <div key={g.key} className="flex justify-between">
                    <span>{categoryName(g.key, lookup)}</span>
                    <Money value={g.amount} />
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}

type BudgetFormProps = { open: boolean; onClose: () => void; initial?: Budget; month: string }

function BudgetForm(props: BudgetFormProps) {
  return props.open ? <BudgetFormBody {...props} /> : null
}

function BudgetFormBody({ open, onClose, initial, month }: BudgetFormProps) {
  const { store, config, budgets } = useAppData()
  const [categoryId, setCategoryId] = React.useState(initial?.categoryId ?? "")
  const [subcategoryId, setSubcategoryId] = React.useState(initial?.subcategoryId ?? "")
  const [amount, setAmount] = React.useState(initial ? String(initial.amount) : "")
  const [override, setOverride] = React.useState(initial?.overrides?.[month] !== undefined ? String(initial.overrides[month]) : "")
  const [error, setError] = React.useState<string | null>(null)

  const expenseTypeIds = new Set(config.types.filter((t) => t.kind === "expense").map((t) => t.id))
  const categories = activeItems(config.categories.filter((c) => expenseTypeIds.has(c.typeId) && !c.refund), categoryId)

  const save = () => {
    const amt = Number(amount)
    if (!categoryId) return setError("Pick a category")
    if (!Number.isFinite(amt) || amt < 0) return setError("Enter a monthly amount")
    const dup = budgets.find((b) => b.id !== initial?.id && b.categoryId === categoryId && (b.subcategoryId ?? "") === subcategoryId)
    if (dup) return setError("A budget for this already exists; edit that one instead")
    const overrides = { ...(initial?.overrides ?? {}) }
    if (override.trim() === "") delete overrides[month]
    else overrides[month] = Number(override)
    const b: Budget = { id: initial?.id ?? newId(), categoryId, amount: amt, ...(subcategoryId ? { subcategoryId } : {}), ...(Object.keys(overrides).length ? { overrides } : {}) }
    void updateBudgets(store, (f) => ({ ...f, budgets: initial ? f.budgets.map((x) => (x.id === b.id ? b : x)) : [...f.budgets, b] }), `${initial ? "update" : "add"} ${categoryId}`).catch(() => {})
    onClose()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={initial ? "Edit budget" : "New budget"}
      footer={
        <>
          {initial && (
            <ConfirmButton
              className="mr-auto"
              onConfirm={() => {
                void updateBudgets(store, (f) => ({ ...f, budgets: f.budgets.filter((x) => x.id !== initial.id) }), `remove ${initial.categoryId}`).catch(() => {})
                onClose()
              }}
            >
              Delete
            </ConfirmButton>
          )}
          <Button onClick={save}>Save</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <FormField label="Category">
          <NativeSelect
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value)
              setSubcategoryId("")
            }}
          >
            <option value="">Select…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Subcategory (optional)" hint="Leave empty to budget the whole category.">
          <NativeSelect value={subcategoryId} disabled={!categoryId} onChange={(e) => setSubcategoryId(e.target.value)}>
            <option value="">Whole category</option>
            {categoryId &&
              subcategoriesFor(config, categoryId, subcategoryId).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </NativeSelect>
        </FormField>
        <FormField label="Monthly amount (₹)">
          <TextInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} />
        </FormField>
        <FormField label={`Different amount for ${formatMonth(month)} only (optional)`}>
          <TextInput inputMode="decimal" placeholder="Same as monthly" value={override} onChange={(e) => setOverride(e.target.value.replace(/[^\d.]/g, ""))} />
        </FormField>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  )
}

function Manage({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { budgets, lookup } = useAppData()
  const [editing, setEditing] = React.useState<{ open: boolean; budget?: Budget }>({ open: false })
  const sorted = [...budgets].sort((a, b) => budgetLabel(a, lookup).localeCompare(budgetLabel(b, lookup)))
  const total = budgetTotals(budgets.map((b) => ({ budget: b, limit: budgetAmountFor(b, month), spent: 0, remaining: 0, ratio: 0, state: "ok" as const })))
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Budgets"
        description={`Total for ${formatMonth(month)}: ${formatMoney(total.limit)} (subcategory budgets inside a budgeted category aren't double counted)`}
        actions={
          <Button onClick={() => setEditing({ open: true })}>
            <PlusIcon /> New budget
          </Button>
        }
      />
      <MonthStepper month={month} onChange={setMonth} />
      {sorted.length ? (
        <Card size="sm" className="py-1">
          <CardContent className="flex flex-col divide-y">
            {sorted.map((b) => {
              const amt = budgetAmountFor(b, month)
              return (
                <div key={b.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{budgetLabel(b, lookup)}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatMoney(b.amount)} / month{amt !== b.amount && ` · ${formatMoney(amt)} in ${formatMonth(month)}`}
                    </div>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="Edit budget" onClick={() => setEditing({ open: true, budget: b })}>
                    <PencilIcon />
                  </Button>
                </div>
              )
            })}
          </CardContent>
        </Card>
      ) : (
        <EmptyState title="No budgets yet">Create one per category, or for specific subcategories like “Online Order”.</EmptyState>
      )}
      <BudgetForm open={editing.open} initial={editing.budget} month={month} onClose={() => setEditing({ open: false })} />
    </div>
  )
}

export function BudgetTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const sub = route.sub === "manage" ? "manage" : "overview"
  const param = route.params.get("month")
  const [month, setMonth] = React.useState(param && isMonth(param) ? param : currentMonth())
  return (
    <div className="flex flex-col gap-4">
      <SubTabs
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "manage", label: "Manage budgets" },
        ]}
        value={sub}
        onChange={(v) => navigate("budget", v)}
      />
      {sub === "overview" ? <Overview month={month} setMonth={setMonth} /> : <Manage month={month} setMonth={setMonth} />}
    </div>
  )
}
