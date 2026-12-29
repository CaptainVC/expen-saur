import * as React from "react"
import { cn } from "cn"
import { CheckIcon, ChevronDownIcon, XIcon } from "lucide-react"

import { ConfirmButton, FormField, NativeSelect, Sheet, TextInput } from "@/components/common"
import { MerchantAvatar } from "@/components/merchant-avatar"
import { Button } from "@/components/ui/button"
import { useAppData } from "@/hooks/use-data"
import { PAYROLL_DEDUCTED_SUBCATEGORIES } from "@/lib/analytics"
import { isYmd, todayYmd } from "@/lib/dates"
import { newId, slugId } from "@/lib/ids"
import { findMerchant, suggestMerchants } from "@/lib/merchants"
import { deleteTransaction, saveTransaction, updateMerchants } from "@/lib/storage/actions"
import { activeItems, categoriesForType, reimbursementSubcategoriesFor, subcategoriesFor } from "@/lib/taxonomy"
import { REIMBURSEMENT_KINDS, type AppConfig, type Merchant, type ReimbursementKind, type Transaction } from "@/lib/types"

type Draft = {
  amount: string
  date: string
  merchantText: string
  merchantId?: string
  typeId: string
  categoryId: string
  subcategoryId: string
  reimbursementKind: "" | ReimbursementKind
  reimbursementSubcategoryId: string
  refund: boolean
  sourceId: string
  toSourceId: string
  direction: "in" | "out"
  description: string
  notes: string
  tags: string[]
  locationId: string
  personId: string
  reimbursed: boolean
  needsReview: boolean
  reviewReason: string
  saveMerchant: boolean
}

function draftFrom(t: Partial<Transaction> | undefined, config: AppConfig, merchants: Merchant[]): Draft {
  const typeId = t?.typeId ?? config.types.find((x) => x.kind === "expense" && !x.archived)?.id ?? config.types[0]?.id ?? ""
  return {
    amount: t?.amount ? String(t.amount) : "",
    date: t?.date ?? todayYmd(),
    merchantText: (t?.merchantId && merchants.find((m) => m.id === t.merchantId)?.name) || t?.payee || "",
    merchantId: t?.merchantId,
    typeId,
    categoryId: t?.categoryId ?? "",
    subcategoryId: t?.subcategoryId ?? "",
    reimbursementKind: t?.reimbursementKind ?? "",
    reimbursementSubcategoryId: t?.reimbursementSubcategoryId ?? "",
    refund: t?.refund ?? false,
    sourceId: t?.sourceId ?? activeItems(config.sources).find((s) => s.kind !== "app_wallet" && s.kind !== "payroll")?.id ?? "",
    toSourceId: t?.toSourceId ?? "",
    direction: t?.direction ?? "out",
    description: t?.description ?? "",
    notes: t?.notes ?? "",
    tags: t?.tags ?? [],
    locationId: t?.locationId ?? "",
    personId: t?.personId ?? "",
    reimbursed: t?.reimbursed ?? false,
    // When editing an already-flagged transaction, default to clearing the review flag on save unless kept checked.
    needsReview: t?.id ? false : (t?.needsReview ?? false),
    reviewReason: t?.reviewReason ?? "",
    saveMerchant: false,
  }
}

export function SourceOptions({ config, keepId }: { config: AppConfig; keepId?: string }) {
  const sources = activeItems(config.sources, keepId)
  const accounts = sources.filter((s) => s.kind !== "app_wallet" && s.kind !== "payroll")
  const wallets = sources.filter((s) => s.kind === "app_wallet")
  const payroll = sources.filter((s) => s.kind === "payroll")
  return (
    <>
      <optgroup label="Payment sources">
        {accounts.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </optgroup>
      {wallets.length > 0 && (
        <optgroup label="App wallets">
          {wallets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
      )}
      {payroll.length > 0 && (
        <optgroup label="Payroll / Statutory">
          {payroll.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  )
}

/** Add / edit a transaction. `initial` without an id pre-fills a new one (e.g. duplicate). */
export function TransactionForm(props: { open: boolean; onClose: () => void; initial?: Partial<Transaction> }) {
  return props.open ? <TransactionFormBody {...props} /> : null
}

function TransactionFormBody({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Partial<Transaction> }) {
  const { store, config, merchants, lookup } = useAppData()
  const editing = initial?.id ? (initial as Transaction) : undefined
  const [d, setD] = React.useState(() => draftFrom(initial, config, merchants))
  const [showMore, setShowMore] = React.useState(() => !!(initial?.notes || initial?.tags?.length || initial?.locationId || initial?.personId))
  const [suggestOpen, setSuggestOpen] = React.useState(false)
  const [browseAll, setBrowseAll] = React.useState(false)
  const [activeIdx, setActiveIdx] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const amountRef = React.useRef<HTMLInputElement>(null)
  const merchantInputRef = React.useRef<HTMLInputElement>(null)
  const merchantListRef = React.useRef<HTMLUListElement>(null)

  const defaultLiquidSourceId = React.useMemo(
    () => activeItems(config.sources).find((s) => s.kind !== "app_wallet" && s.kind !== "payroll")?.id ?? "",
    [config.sources]
  )
  const defaultPayrollSourceId = React.useMemo(
    () => activeItems(config.sources).find((s) => s.kind === "payroll")?.id ?? "",
    [config.sources]
  )

  const handleSubcategoryChange = (nextSubId: string) => {
    setD((p) => {
      if (PAYROLL_DEDUCTED_SUBCATEGORIES.has(nextSubId) && defaultPayrollSourceId) {
        return { ...p, subcategoryId: nextSubId, sourceId: defaultPayrollSourceId }
      }
      if (!PAYROLL_DEDUCTED_SUBCATEGORIES.has(nextSubId) && lookup.sources.get(p.sourceId)?.kind === "payroll" && defaultLiquidSourceId) {
        return { ...p, subcategoryId: nextSubId, sourceId: defaultLiquidSourceId }
      }
      return { ...p, subcategoryId: nextSubId }
    })
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))
  const type = lookup.types.get(d.typeId)
  const category = lookup.categories.get(d.categoryId)
  const isTransfer = type?.kind === "transfer" && !category?.refund
  const isIncomeKind = type?.kind === "income"
  const hideMerchant = isTransfer || d.subcategoryId === "money-transfer"
  const requiresToSource = isTransfer && (d.categoryId === "inter-account" || d.categoryId === "app-wallet")
  const isPassThrough = isTransfer && !requiresToSource && !d.toSourceId
  const isExpenseKind = type?.kind === "expense" && !category?.refund
  const isLegacyReimbCategory = !!category?.reimbursable || d.categoryId === "non-reimbursable"
  const isRefundTxn = (isExpenseKind && d.refund) || !!category?.refund
  const categories = categoriesForType(config, d.typeId, d.categoryId)
  const subcategories = d.categoryId ? subcategoriesFor(config, d.categoryId, d.subcategoryId) : []
  const reimbSubs = d.reimbursementKind ? reimbursementSubcategoriesFor(config, d.reimbursementKind, d.reimbursementSubcategoryId) : []
  const isReimb = d.reimbursementKind === "reimbursable" || !!category?.reimbursable
  const activeMerchants = React.useMemo(() => activeItems(merchants).slice().sort((a, b) => a.name.localeCompare(b.name)), [merchants])
  const typedMerchant = d.merchantText.trim()
  const suggestions = React.useMemo(() => {
    if (!suggestOpen) return []
    if (!typedMerchant || browseAll) return activeMerchants
    return suggestMerchants(merchants, typedMerchant, activeMerchants.length)
  }, [suggestOpen, typedMerchant, browseAll, activeMerchants, merchants])
  const isNewMerchant = !!typedMerchant && !d.merchantId && !findMerchant(merchants, typedMerchant)

  React.useEffect(() => {
    if (!suggestOpen) return
    const item = merchantListRef.current?.children[activeIdx] as HTMLElement | undefined
    item?.scrollIntoView({ block: "nearest" })
  }, [activeIdx, suggestOpen])

  const applyMerchant = (m: Merchant) => {
    setSuggestOpen(false)
    setBrowseAll(false)
    setD((p) => {
      const cat = m.categoryId ? lookup.categories.get(m.categoryId) : undefined
      return {
        ...p,
        merchantText: m.name,
        merchantId: m.id,
        ...(cat ? { typeId: cat.typeId, categoryId: cat.id, subcategoryId: m.subcategoryId ?? "" } : {}),
        ...(m.sourceId ? { sourceId: m.sourceId } : {}),
      }
    })
  }

  const build = (): Transaction | string => {
    const amount = Number(d.amount.replace(/,/g, ""))
    if (!Number.isFinite(amount) || amount <= 0) return "Enter an amount greater than zero"
    if (!isYmd(d.date)) return "Pick a valid date"
    if (!d.typeId) return "Pick a type"
    if (!d.categoryId) return "Pick a category"
    if (!d.sourceId) return "Pick a payment source"
    if (requiresToSource && !d.toSourceId) return "Pick a destination account"
    if (isTransfer && d.toSourceId && d.toSourceId === d.sourceId) return "Pick a different destination account"
    const now = new Date().toISOString()
    let merchantId = d.merchantId
    if (!merchantId && typedMerchant) merchantId = findMerchant(merchants, typedMerchant)?.id
    if (!merchantId && typedMerchant && d.saveMerchant) merchantId = slugId(typedMerchant, merchants.map((m) => m.id))
    const t: Transaction = {
      id: editing?.id ?? newId(),
      date: d.date,
      amount: Math.round(amount * 100) / 100,
      typeId: d.typeId,
      categoryId: d.categoryId,
      sourceId: d.sourceId,
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
    }
    if (d.subcategoryId) t.subcategoryId = d.subcategoryId
    if (isTransfer && d.toSourceId) t.toSourceId = d.toSourceId
    if (isPassThrough && d.direction === "in") t.direction = "in"
    if (!hideMerchant && merchantId) t.merchantId = merchantId
    else if (!hideMerchant && typedMerchant) t.payee = typedMerchant
    const description = d.description.trim()
    if (description) t.description = description
    if (d.notes.trim()) t.notes = d.notes.trim()
    if (d.tags.length) t.tags = d.tags
    if (d.locationId) t.locationId = d.locationId
    if (d.personId) t.personId = d.personId
    if (isExpenseKind && d.reimbursementKind) {
      t.reimbursementKind = d.reimbursementKind
      if (d.reimbursementSubcategoryId) t.reimbursementSubcategoryId = d.reimbursementSubcategoryId
    }
    if (isExpenseKind && d.refund) t.refund = true
    if (isReimb) t.reimbursed = d.reimbursed
    if (d.needsReview) {
      t.needsReview = true
      const reason = d.reviewReason.trim()
      if (reason) t.reviewReason = reason
    }
    return t
  }

  const submit = (again: boolean) => {
    const t = build()
    if (typeof t === "string") return setError(t)
    if (t.merchantId && !lookup.merchants.has(t.merchantId)) {
      const merchant: Merchant = { id: t.merchantId, name: typedMerchant, categoryId: t.categoryId, ...(t.subcategoryId ? { subcategoryId: t.subcategoryId } : {}) }
      void updateMerchants(store, (f) => ({ ...f, merchants: [...f.merchants, merchant] }), `add ${merchant.name}`).catch(() => {})
    }
    void saveTransaction(store, t, editing).catch(() => {})
    if (again) {
      setD((p) => ({ ...draftFrom(undefined, config, merchants), date: p.date, sourceId: p.sourceId }))
      setError(null)
      amountRef.current?.focus()
    } else onClose()
  }

  const footer = (
    <>
      {editing && (
        <ConfirmButton
          className="mr-auto"
          onConfirm={() => {
            void deleteTransaction(store, editing).catch(() => {})
            onClose()
          }}
        >
          Delete
        </ConfirmButton>
      )}
      {!editing && (
        <Button variant="outline" onClick={() => submit(true)}>
          Save &amp; add another
        </Button>
      )}
      <Button onClick={() => submit(false)}>
        {editing?.needsReview && !d.needsReview ? "Save & mark reviewed" : editing ? "Save changes" : "Add"}
      </Button>
    </>
  )

  return (
    <Sheet open={open} onClose={onClose} title={editing ? "Edit transaction" : "Add transaction"} footer={footer}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit(false)
        }}
      >
        {editing?.needsReview && (
          <div className="grid gap-2 rounded-lg border border-tax/40 bg-tax/10 p-3 text-sm">
            <div className="font-medium text-tax">Needs review</div>
            <p className="text-xs text-muted-foreground">{editing.reviewReason || "Verify category, merchant, and details before marking reviewed."}</p>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={d.needsReview} onChange={(e) => set("needsReview", e.target.checked)} />
              <span>Keep flagged for review after saving</span>
            </label>
            {d.needsReview && (
              <TextInput placeholder="Why does this need review?" value={d.reviewReason} onChange={(e) => set("reviewReason", e.target.value)} />
            )}
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <FormField label="Amount (₹)">
            <TextInput ref={amountRef} inputMode="decimal" autoFocus placeholder="0" className="h-12 text-2xl font-semibold tabular-nums md:h-12 md:text-2xl" value={d.amount} onChange={(e) => set("amount", e.target.value.replace(/[^\d.,]/g, ""))} />
          </FormField>
          <FormField label="Date">
            <TextInput type="date" className="h-12 md:h-12" value={d.date} max={todayYmd()} onChange={(e) => set("date", e.target.value)} />
          </FormField>
        </div>

        {!hideMerchant && (
          <FormField
            label="Merchant / payee"
            hint={
              isNewMerchant ? (
                <label className="flex cursor-pointer items-center gap-2">
                  <input type="checkbox" checked={d.saveMerchant} onChange={(e) => set("saveMerchant", e.target.checked)} />
                  <span>
                    Save “{typedMerchant}” as a tracked merchant{" "}
                    <span className="text-muted-foreground/80">(leave unchecked for one-offs)</span>
                  </span>
                </label>
              ) : undefined
            }
          >
            <div className="relative">
              {d.merchantId && (
                <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2">
                  <MerchantAvatar merchantId={d.merchantId} lookup={lookup} size="xs" />
                </span>
              )}
              <TextInput
                ref={merchantInputRef}
                role="combobox"
                aria-expanded={suggestOpen}
                aria-autocomplete="list"
                placeholder="Select or search a merchant"
                autoComplete="off"
                className={cn("pr-14", d.merchantId && "pl-8.5")}
                value={d.merchantText}
                onFocus={() => {
                  setSuggestOpen(true)
                  setBrowseAll(!!d.merchantId)
                  const idx = d.merchantId ? activeMerchants.findIndex((m) => m.id === d.merchantId) : 0
                  setActiveIdx(idx >= 0 ? idx : 0)
                }}
                onBlur={() => setTimeout(() => setSuggestOpen(false), 150)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault()
                    if (!suggestOpen) {
                      setSuggestOpen(true)
                      setActiveIdx(0)
                    } else if (suggestions.length) {
                      setActiveIdx((i) => Math.min(i + 1, suggestions.length - 1))
                    }
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault()
                    if (suggestions.length) setActiveIdx((i) => Math.max(i - 1, 0))
                  } else if (e.key === "Enter" && suggestOpen && suggestions[activeIdx]) {
                    e.preventDefault()
                    applyMerchant(suggestions[activeIdx])
                  } else if (e.key === "Escape" && suggestOpen) {
                    e.preventDefault()
                    setSuggestOpen(false)
                  }
                }}
                onChange={(e) => {
                  setSuggestOpen(true)
                  setBrowseAll(false)
                  setActiveIdx(0)
                  const exact = findMerchant(merchants, e.target.value)
                  setD((p) => ({ ...p, merchantText: e.target.value, merchantId: exact?.id }))
                }}
              />
              <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
                {d.merchantText && (
                  <button
                    type="button"
                    aria-label="Clear merchant"
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setD((p) => ({ ...p, merchantText: "", merchantId: undefined }))
                      setBrowseAll(false)
                      setSuggestOpen(true)
                      setActiveIdx(0)
                      merchantInputRef.current?.focus()
                    }}
                  >
                    <XIcon className="size-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Toggle merchant list"
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (suggestOpen) {
                      setSuggestOpen(false)
                    } else {
                      setBrowseAll(true)
                      setSuggestOpen(true)
                      const idx = d.merchantId ? activeMerchants.findIndex((m) => m.id === d.merchantId) : 0
                      setActiveIdx(idx >= 0 ? idx : 0)
                      merchantInputRef.current?.focus()
                    }
                  }}
                >
                  <ChevronDownIcon className={cn("size-4 transition-transform", suggestOpen && "rotate-180")} />
                </button>
              </div>
              {suggestOpen && (
                <ul ref={merchantListRef} role="listbox" className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg bg-popover p-1 shadow-lg ring-1 ring-foreground/10">
                  {suggestions.length > 0 ? (
                    suggestions.map((m, idx) => (
                      <li key={m.id} role="option" aria-selected={m.id === d.merchantId}>
                        <button
                          type="button"
                          className={cn(
                            "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted",
                            idx === activeIdx && "bg-muted"
                          )}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => applyMerchant(m)}
                        >
                          <MerchantAvatar merchantId={m.id} name={m.name} lookup={lookup} size="xs" />
                          <span className="flex-1 truncate">{m.name}</span>
                          {m.categoryId && <span className="truncate text-xs text-muted-foreground">{lookup.categories.get(m.categoryId)?.name}</span>}
                          {m.id === d.merchantId && <CheckIcon className="size-3.5 shrink-0 text-primary" />}
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="px-2 py-2 text-xs text-muted-foreground">
                      No matching merchant{typedMerchant ? ` — keep typing to add “${typedMerchant}”` : ""}
                    </li>
                  )}
                </ul>
              )}
            </div>
          </FormField>
        )}

        <FormField label="Type">
          <div className="flex flex-wrap gap-1.5">
            {activeItems(config.types, d.typeId).map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() =>
                  setD((p) => {
                    if (p.typeId === t.id) return p
                    const resetPayroll = lookup.sources.get(p.sourceId)?.kind === "payroll" && defaultLiquidSourceId
                    return { ...p, typeId: t.id, categoryId: "", subcategoryId: "", ...(resetPayroll ? { sourceId: defaultLiquidSourceId } : {}) }
                  })
                }
                className={cn("rounded-full border px-3 py-1.5 text-sm", d.typeId === t.id ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {t.name}
              </button>
            ))}
          </div>
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Category">
            <NativeSelect
              value={d.categoryId}
              onChange={(e) =>
                setD((p) => {
                  const resetPayroll = lookup.sources.get(p.sourceId)?.kind === "payroll" && defaultLiquidSourceId
                  return { ...p, categoryId: e.target.value, subcategoryId: "", ...(resetPayroll ? { sourceId: defaultLiquidSourceId } : {}) }
                })
              }
            >
              <option value="">Select…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Subcategory">
            <NativeSelect value={d.subcategoryId} disabled={!subcategories.length} onChange={(e) => handleSubcategoryChange(e.target.value)}>
              <option value="">{subcategories.length ? "None" : "—"}</option>
              {subcategories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FormField
            label={isTransfer ? (isPassThrough && d.direction === "in" ? "Received in" : "From") : isRefundTxn || isIncomeKind ? "Received in" : "Paid from"}
            className={isTransfer ? "" : "col-span-2"}
          >
            <NativeSelect value={d.sourceId} onChange={(e) => set("sourceId", e.target.value)}>
              <option value="">Select…</option>
              <SourceOptions config={config} keepId={d.sourceId} />
            </NativeSelect>
          </FormField>
          {isTransfer && (
            <FormField label={requiresToSource ? "To" : "To (optional)"}>
              <NativeSelect value={d.toSourceId} onChange={(e) => set("toSourceId", e.target.value)}>
                <option value="">{requiresToSource ? "Select…" : "External / none"}</option>
                <SourceOptions config={config} keepId={d.toSourceId} />
              </NativeSelect>
            </FormField>
          )}
        </div>

        {isPassThrough && (
          <FormField label="Pass-through direction">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["out", "Outflow (sent)"],
                  ["in", "Inflow (received)"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => set("direction", val)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    d.direction === val ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </FormField>
        )}

        {isExpenseKind && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={d.refund} onChange={(e) => set("refund", e.target.checked)} />
            <span>
              Refund / cashback <span className="text-xs text-muted-foreground">(offsets this category’s spending)</span>
            </span>
          </label>
        )}

        <FormField label="Description">
          <TextInput placeholder="What was it for?" value={d.description} onChange={(e) => set("description", e.target.value)} />
        </FormField>

        {isExpenseKind && !isLegacyReimbCategory && (
          <div className="grid gap-3 rounded-lg border border-border/70 bg-muted/20 p-3">
            <FormField label="For others / reimbursement">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { value: "" as const, label: "Personal" },
                  ...REIMBURSEMENT_KINDS.map((k) => ({ value: k.value, label: k.label })),
                ].map((opt) => (
                  <button
                    type="button"
                    key={opt.value || "personal"}
                    onClick={() =>
                      setD((p) => ({
                        ...p,
                        reimbursementKind: opt.value,
                        reimbursementSubcategoryId: p.reimbursementKind === opt.value ? p.reimbursementSubcategoryId : "",
                        reimbursed: opt.value === "reimbursable" ? p.reimbursed : false,
                      }))
                    }
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs",
                      d.reimbursementKind === opt.value ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </FormField>

            {d.reimbursementKind && (
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Subcategory">
                  <NativeSelect value={d.reimbursementSubcategoryId} disabled={!reimbSubs.length} onChange={(e) => set("reimbursementSubcategoryId", e.target.value)}>
                    <option value="">{reimbSubs.length ? "None" : "—"}</option>
                    {reimbSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Person">
                  <NativeSelect value={d.personId} onChange={(e) => set("personId", e.target.value)}>
                    <option value="">—</option>
                    {activeItems(config.people, d.personId).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              </div>
            )}

            {isReimb && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={d.reimbursed} onChange={(e) => set("reimbursed", e.target.checked)} />
                Already reimbursed
              </label>
            )}
          </div>
        )}

        {(!isExpenseKind || isLegacyReimbCategory) && category?.reimbursable && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={d.reimbursed} onChange={(e) => set("reimbursed", e.target.checked)} />
            Already reimbursed
          </label>
        )}

        {!showMore ? (
          <Button type="button" variant="link" className="justify-self-start px-0" onClick={() => setShowMore(true)}>
            More: tags, place, person, notes
          </Button>
        ) : (
          <div className="grid gap-4">
            {config.tags.length > 0 && (
              <FormField label="Tags">
                <div className="flex flex-wrap gap-1.5">
                  {activeItems(config.tags).map((t) => {
                    const on = d.tags.includes(t.id)
                    return (
                      <button type="button" key={t.id} onClick={() => set("tags", on ? d.tags.filter((x) => x !== t.id) : [...d.tags, t.id])} className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground")}>
                        {t.name}
                      </button>
                    )
                  })}
                </div>
              </FormField>
            )}
            <div className={cn("grid gap-3", !(isExpenseKind && !isLegacyReimbCategory && d.reimbursementKind) && "grid-cols-2")}>
              <FormField label="Place">
                <NativeSelect value={d.locationId} onChange={(e) => set("locationId", e.target.value)}>
                  <option value="">—</option>
                  {activeItems(config.locations, d.locationId).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              {!(isExpenseKind && !isLegacyReimbCategory && d.reimbursementKind) && (
                <FormField label="Person (for / with)">
                  <NativeSelect value={d.personId} onChange={(e) => set("personId", e.target.value)}>
                    <option value="">—</option>
                    {activeItems(config.people, d.personId).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              )}
            </div>
            <FormField label="Notes">
              <textarea className="min-h-20 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30" value={d.notes} onChange={(e) => set("notes", e.target.value)} />
            </FormField>
            {!editing?.needsReview && (
              <div className="grid gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={d.needsReview} onChange={(e) => set("needsReview", e.target.checked)} />
                  <span>Flag for review</span>
                </label>
                {d.needsReview && (
                  <TextInput placeholder="Reason (optional)" value={d.reviewReason} onChange={(e) => set("reviewReason", e.target.value)} />
                )}
              </div>
            )}
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
