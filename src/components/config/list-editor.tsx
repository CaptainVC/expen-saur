import * as React from "react"
import { PencilIcon, PlusIcon } from "lucide-react"

import { ConfirmButton, EmptyState, FormField, NativeSelect, SectionHeader, Sheet, TextInput } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useAppData } from "@/hooks/use-data"
import { isYmd } from "@/lib/dates"
import { formatMoney } from "@/lib/format"
import { slugId } from "@/lib/ids"
import { updateConfig } from "@/lib/storage/actions"
import { SOURCE_KINDS, type NamedItem, type PaymentSource, type SourceKind } from "@/lib/types"

type ListKey = "sources" | "tags" | "locations" | "people"

const LABELS: Record<ListKey, { one: string; many: string; help: string }> = {
  sources: { one: "payment source", many: "Payment sources & app wallets", help: "Bank accounts, cards, wallets and cash you pay from, plus app wallets (e.g. a merchant's prepaid balance) and optional opening balances." },
  tags: { one: "tag", many: "Tags", help: "Free labels like planned, impulse or work." },
  locations: { one: "place", many: "Places", help: "Cities or places you spend in, e.g. for trips." },
  people: { one: "person", many: "People", help: "Who an expense was for or shared with." },
}

type SourceItem = NamedItem & { kind?: SourceKind; openingBalance?: number; openingBalanceDate?: string }
type ItemFormProps = { list: ListKey; item?: SourceItem; open: boolean; onClose: () => void }

function ItemForm(props: ItemFormProps) {
  return props.open ? <ItemFormBody {...props} /> : null
}

function ItemFormBody({ list, item, open, onClose }: ItemFormProps) {
  const { store, config } = useAppData()
  const [name, setName] = React.useState(item?.name ?? "")
  const [kind, setKind] = React.useState<SourceKind>(item?.kind ?? "bank")
  const [openingText, setOpeningText] = React.useState(item?.openingBalance !== undefined ? String(item.openingBalance) : "")
  const [openingDate, setOpeningDate] = React.useState(item?.openingBalanceDate ?? "")
  const [archived, setArchived] = React.useState(!!item?.archived)
  const [error, setError] = React.useState<string | null>(null)
  const label = LABELS[list].one

  const save = () => {
    const n = name.trim()
    if (!n) return setError("Name is required")
    const existing = config[list] as NamedItem[]
    if (existing.some((x) => x.id !== item?.id && x.name.toLowerCase() === n.toLowerCase())) return setError(`That ${label} already exists`)
    const openingFields: { openingBalance?: number; openingBalanceDate?: string } = {}
    if (list === "sources") {
      const cleaned = openingText.replace(/,/g, "").trim()
      if (cleaned !== "") {
        const num = Number(cleaned)
        if (!Number.isFinite(num)) return setError("Enter a valid opening balance (use negative for unpaid credit card dues)")
        openingFields.openingBalance = Math.round(num * 100) / 100
      }
      if (openingDate.trim()) {
        if (!isYmd(openingDate.trim())) return setError("Pick a valid opening balance date")
        openingFields.openingBalanceDate = openingDate.trim()
      }
    }
    const id = item?.id ?? slugId(n, existing.map((x) => x.id))
    const next = { id, name: n, ...(list === "sources" ? { kind, ...openingFields } : {}), ...(archived ? { archived: true } : {}) }
    void updateConfig(
      store,
      (c) => {
        const arr = c[list] as NamedItem[]
        ;(c[list] as NamedItem[]) = arr.some((x) => x.id === id) ? arr.map((x) => (x.id === id ? next : x)) : [...arr, next]
        return c
      },
      `${item ? "update" : "add"} ${label} ${n}`
    ).catch(() => {})
    onClose()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`${item ? "Edit" : "New"} ${label}`}
      footer={
        <>
          {item && (
            <ConfirmButton
              className="mr-auto"
              onConfirm={() => {
                void updateConfig(store, (c) => ({ ...c, [list]: (c[list] as NamedItem[]).filter((x) => x.id !== item.id) }), `delete ${label} ${item.name}`).catch(() => {})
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
        <FormField label="Name">
          <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        {list === "sources" && (
          <>
            <FormField label="Kind">
              <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as SourceKind)}>
                {SOURCE_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            {kind !== "payroll" && (
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Opening balance (₹)" hint="Negative for unpaid credit card dues">
                  <TextInput inputMode="decimal" placeholder="0" value={openingText} onChange={(e) => setOpeningText(e.target.value.replace(/[^\d.,-]/g, ""))} />
                </FormField>
                <FormField label="As of date" hint="e.g. 2026-04-01">
                  <TextInput type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} />
                </FormField>
              </div>
            )}
          </>
        )}
        {item && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Archived <span className="block text-xs text-muted-foreground">Hidden from pickers; history keeps it. Prefer this over deleting if it was ever used.</span>
            </span>
            <Switch checked={archived} onCheckedChange={(v: boolean) => setArchived(v)} />
          </label>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  )
}

export function ListEditor({ list }: { list: ListKey }) {
  const { config } = useAppData()
  const [editing, setEditing] = React.useState<{ open: boolean; item?: SourceItem }>({ open: false })
  const items = config[list] as SourceItem[]
  const groups: [string, typeof items][] =
    list === "sources"
      ? SOURCE_KINDS.map((k) => [k.label, (items as PaymentSource[]).filter((s) => s.kind === k.value)] as [string, typeof items]).filter(([, xs]) => xs.length)
      : [["", items]]

  return (
    <div className="flex flex-col gap-3">
      <SectionHeader
        title={LABELS[list].many}
        description={LABELS[list].help}
        actions={
          <Button variant="outline" onClick={() => setEditing({ open: true })}>
            <PlusIcon /> Add
          </Button>
        }
      />
      {items.length ? (
        <Card size="sm" className="py-1">
          <CardContent className="flex flex-col">
            {groups.map(([label, xs]) => (
              <div key={label} className="py-1">
                {label && <div className="pt-2 text-xs font-medium text-muted-foreground">{label}</div>}
                {xs.map((x) => (
                  <div key={x.id} className="flex items-center gap-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <span className={x.archived ? "text-muted-foreground line-through" : ""}>{x.name}</span>
                      {list === "sources" && x.openingBalance !== undefined && (
                        <span className="ml-2 text-xs text-muted-foreground tabular-nums">
                          Opening {formatMoney(x.openingBalance)}
                          {x.openingBalanceDate ? ` (${x.openingBalanceDate})` : ""}
                        </span>
                      )}
                    </div>
                    {x.archived && <Badge variant="outline">archived</Badge>}
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${x.name}`} onClick={() => setEditing({ open: true, item: x })}>
                      <PencilIcon />
                    </Button>
                  </div>
                ))}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : (
        <EmptyState title={`No ${LABELS[list].many.toLowerCase()} yet`} />
      )}
      <ItemForm list={list} item={editing.item} open={editing.open} onClose={() => setEditing({ open: false })} />
    </div>
  )
}
