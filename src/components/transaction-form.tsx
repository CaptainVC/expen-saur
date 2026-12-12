import * as React from "react"
import { cn } from "cn"
import { StoreIcon } from "lucide-react"

import { ConfirmButton, FormField, NativeSelect, Sheet, TextInput } from "@/components/common"
import { Button } from "@/components/ui/button"
import { useAppData } from "@/hooks/use-data"
import { isYmd, todayYmd } from "@/lib/dates"
import { newId, slugId } from "@/lib/ids"
import { findMerchant, suggestMerchants } from "@/lib/merchants"
import { deleteTransaction, saveTransaction, updateMerchants } from "@/lib/storage/actions"
import { activeItems, categoriesForType, subcategoriesFor } from "@/lib/taxonomy"
import type { AppConfig, Merchant, Transaction } from "@/lib/types"

type Draft = {
  amount: string
  date: string
  merchantText: string
  merchantId?: string
  typeId: string
  categoryId: string
  subcategoryId: string
  sourceId: string
  toSourceId: string
  description: string
  notes: string
  tags: string[]
  locationId: string
  personId: string
  reimbursed: boolean
  saveMerchant: boolean
}

function draftFrom(t: Partial<Transaction> | undefined, config: AppConfig, merchants: Merchant[]): Draft {
  const typeId = t?.typeId ?? config.types.find((x) => x.kind === "expense" && !x.archived)?.id ?? config.types[0]?.id ?? ""
  return {
    amount: t?.amount ? String(t.amount) : "",
    date: t?.date ?? todayYmd(),
    merchantText: (t?.merchantId && merchants.find((m) => m.id === t.merchantId)?.name) || "",
    merchantId: t?.merchantId,
    typeId,
    categoryId: t?.categoryId ?? "",
    subcategoryId: t?.subcategoryId ?? "",
    sourceId: t?.sourceId ?? activeItems(config.sources).find((s) => s.kind !== "app_wallet")?.id ?? "",
    toSourceId: t?.toSourceId ?? "",
    description: t?.description ?? "",
    notes: t?.notes ?? "",
    tags: t?.tags ?? [],
    locationId: t?.locationId ?? "",
    personId: t?.personId ?? "",
    reimbursed: t?.reimbursed ?? false,
    saveMerchant: true,
  }
}

export function SourceOptions({ config, keepId }: { config: AppConfig; keepId?: string }) {
  const sources = activeItems(config.sources, keepId)
  const accounts = sources.filter((s) => s.kind !== "app_wallet")
  const wallets = sources.filter((s) => s.kind === "app_wallet")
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
  const [error, setError] = React.useState<string | null>(null)
  const amountRef = React.useRef<HTMLInputElement>(null)

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((p) => ({ ...p, [k]: v }))
  const type = lookup.types.get(d.typeId)
  const category = lookup.categories.get(d.categoryId)
  const isTransfer = type?.kind === "transfer" && !category?.refund
  const categories = categoriesForType(config, d.typeId, d.categoryId)
  const subcategories = d.categoryId ? subcategoriesFor(config, d.categoryId, d.subcategoryId) : []
  const suggestions = suggestOpen ? suggestMerchants(merchants, d.merchantText) : []
  const typedMerchant = d.merchantText.trim()
  const isNewMerchant = !!typedMerchant && !d.merchantId && !findMerchant(merchants, typedMerchant)

  const applyMerchant = (m: Merchant) => {
    setSuggestOpen(false)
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
    if (isTransfer && (!d.toSourceId || d.toSourceId === d.sourceId)) return "Pick a different destination account"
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
    if (isTransfer) t.toSourceId = d.toSourceId
    if (merchantId) t.merchantId = merchantId
    const description = d.description.trim() || (!merchantId && typedMerchant ? typedMerchant : "")
    if (description) t.description = description
    if (d.notes.trim()) t.notes = d.notes.trim()
    if (d.tags.length) t.tags = d.tags
    if (d.locationId) t.locationId = d.locationId
    if (d.personId) t.personId = d.personId
    if (category?.reimbursable) t.reimbursed = d.reimbursed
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
      <Button onClick={() => submit(false)}>{editing ? "Save changes" : "Add"}</Button>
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
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <FormField label="Amount (₹)">
            <TextInput ref={amountRef} inputMode="decimal" autoFocus placeholder="0" className="h-12 text-2xl font-semibold tabular-nums md:h-12 md:text-2xl" value={d.amount} onChange={(e) => set("amount", e.target.value.replace(/[^\d.,]/g, ""))} />
          </FormField>
          <FormField label="Date">
            <TextInput type="date" className="h-12 md:h-12" value={d.date} max={todayYmd()} onChange={(e) => set("date", e.target.value)} />
          </FormField>
        </div>

        <FormField label="Merchant" hint={isNewMerchant ? (
          <span className="flex items-center gap-2">
            <input type="checkbox" checked={d.saveMerchant} onChange={(e) => set("saveMerchant", e.target.checked)} />
            Save “{typedMerchant}” as a new merchant
          </span>
        ) : undefined}>
          <div className="relative">
            <TextInput
              placeholder="Search or type a new merchant"
              autoComplete="off"
              value={d.merchantText}
              onFocus={() => setSuggestOpen(true)}
              onBlur={() => setTimeout(() => setSuggestOpen(false), 150)}
              onChange={(e) => {
                setSuggestOpen(true)
                const exact = findMerchant(merchants, e.target.value)
                setD((p) => ({ ...p, merchantText: e.target.value, merchantId: exact?.id }))
                if (exact && exact.id !== d.merchantId) applyMerchant(exact)
              }}
            />
            {suggestions.length > 0 && (
              <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-y-auto rounded-lg bg-popover p-1 shadow-lg ring-1 ring-foreground/10">
                {suggestions.map((m) => (
                  <li key={m.id}>
                    <button type="button" className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted" onMouseDown={(e) => e.preventDefault()} onClick={() => applyMerchant(m)}>
                      <StoreIcon className="size-4 text-muted-foreground" />
                      <span className="flex-1 truncate">{m.name}</span>
                      {m.categoryId && <span className="truncate text-xs text-muted-foreground">{lookup.categories.get(m.categoryId)?.name}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </FormField>

        <FormField label="Type">
          <div className="flex flex-wrap gap-1.5">
            {activeItems(config.types, d.typeId).map((t) => (
              <button
                type="button"
                key={t.id}
                onClick={() => setD((p) => ({ ...p, typeId: t.id, categoryId: p.typeId === t.id ? p.categoryId : "", subcategoryId: p.typeId === t.id ? p.subcategoryId : "" }))}
                className={cn("rounded-full border px-3 py-1.5 text-sm", d.typeId === t.id ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {t.name}
              </button>
            ))}
          </div>
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Category">
            <NativeSelect value={d.categoryId} onChange={(e) => setD((p) => ({ ...p, categoryId: e.target.value, subcategoryId: "" }))}>
              <option value="">Select…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Subcategory">
            <NativeSelect value={d.subcategoryId} disabled={!subcategories.length} onChange={(e) => set("subcategoryId", e.target.value)}>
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
          <FormField label={isTransfer ? "From" : category?.refund ? "Received in" : "Paid from"} className={isTransfer ? "" : "col-span-2"}>
            <NativeSelect value={d.sourceId} onChange={(e) => set("sourceId", e.target.value)}>
              <option value="">Select…</option>
              <SourceOptions config={config} keepId={d.sourceId} />
            </NativeSelect>
          </FormField>
          {isTransfer && (
            <FormField label="To">
              <NativeSelect value={d.toSourceId} onChange={(e) => set("toSourceId", e.target.value)}>
                <option value="">Select…</option>
                <SourceOptions config={config} keepId={d.toSourceId} />
              </NativeSelect>
            </FormField>
          )}
        </div>

        <FormField label="Description">
          <TextInput placeholder="What was it for?" value={d.description} onChange={(e) => set("description", e.target.value)} />
        </FormField>

        {category?.reimbursable && (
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
            <div className="grid grid-cols-2 gap-3">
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
            </div>
            <FormField label="Notes">
              <textarea className="min-h-20 rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30" value={d.notes} onChange={(e) => set("notes", e.target.value)} />
            </FormField>
          </div>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
