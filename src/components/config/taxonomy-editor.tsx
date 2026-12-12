import * as React from "react"
import { cn } from "cn"
import { PencilIcon, PlusIcon } from "lucide-react"

import { ConfirmButton, FormField, NativeSelect, SectionHeader, Sheet, TextInput } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useAppData } from "@/hooks/use-data"
import { slugId } from "@/lib/ids"
import { updateConfig } from "@/lib/storage/actions"
import { validateConfig } from "@/lib/taxonomy"
import { TYPE_KINDS, type AppConfig, type Category, type Subcategory, type TxnType, type TypeKind } from "@/lib/types"

type Target =
  | { level: "type"; item?: TxnType }
  | { level: "category"; item?: Category; parentId: string }
  | { level: "subcategory"; item?: Subcategory; parentId: string }

const allIds = (c: AppConfig) => [...c.types, ...c.categories, ...c.subcategories].map((x) => x.id)

function TaxonomyForm({ target, onClose }: { target: Target | null; onClose: () => void }) {
  return target ? <TaxonomyFormBody target={target} onClose={onClose} /> : null
}

function TaxonomyFormBody({ target, onClose }: { target: Target; onClose: () => void }) {
  const { store, config, merchants, budgets } = useAppData()
  const it = target.item as Partial<TxnType & Category & Subcategory> | undefined
  const [name, setName] = React.useState(it?.name ?? "")
  const [kind, setKind] = React.useState<TypeKind>(it?.kind ?? "expense")
  const [parentId, setParentId] = React.useState(target.level === "type" ? "" : target.level === "category" ? (it?.typeId ?? target.parentId) : (it?.categoryId ?? target.parentId))
  const [refund, setRefund] = React.useState(!!it?.refund)
  const [reimbursable, setReimbursable] = React.useState(!!it?.reimbursable)
  const [archived, setArchived] = React.useState(!!it?.archived)
  const [error, setError] = React.useState<string | null>(null)
  const label = target.level === "type" ? "type" : target.level

  const hasChildren =
    target.item &&
    (target.level === "type"
      ? config.categories.some((c) => c.typeId === target.item!.id)
      : target.level === "category"
        ? config.subcategories.some((s) => s.categoryId === target.item!.id) || merchants.some((m) => m.categoryId === target.item!.id) || budgets.some((b) => b.categoryId === target.item!.id)
        : merchants.some((m) => m.subcategoryId === target.item!.id) || budgets.some((b) => b.subcategoryId === target.item!.id))

  const save = () => {
    const n = name.trim()
    if (!n) return setError("Name is required")
    const id = target.item?.id ?? slugId(n, allIds(config))
    void updateConfig(
      store,
      (c) => {
        const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item])
        const arch = archived ? { archived: true } : {}
        if (target.level === "type") c.types = upsert(c.types, { id, name: n, kind, ...arch })
        else if (target.level === "category") c.categories = upsert(c.categories, { id, typeId: parentId, name: n, ...(refund ? { refund } : {}), ...(reimbursable ? { reimbursable } : {}), ...arch })
        else c.subcategories = upsert(c.subcategories, { id, categoryId: parentId, name: n, ...arch })
        return c
      },
      `${target.item ? "update" : "add"} ${label} ${n}`
    ).catch(() => {})
    onClose()
  }

  const remove = () => {
    const id = target.item!.id
    void updateConfig(
      store,
      (c) => ({ ...c, types: c.types.filter((x) => x.id !== id), categories: c.categories.filter((x) => x.id !== id), subcategories: c.subcategories.filter((x) => x.id !== id) }),
      `delete ${label} ${target.item!.name}`
    ).catch(() => {})
    onClose()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${target.item ? "Edit" : "New"} ${label}`}
      footer={
        <>
          {target.item && !hasChildren && (
            <ConfirmButton className="mr-auto" onConfirm={remove}>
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
        {target.level === "type" && (
          <FormField label="Counts as" hint="Controls how the dashboard totals this type.">
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as TypeKind)}>
              {TYPE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        )}
        {target.level === "category" && (
          <>
            <FormField label="Type">
              <NativeSelect value={parentId} onChange={(e) => setParentId(e.target.value)}>
                {config.types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Refund / cashback <span className="block text-xs text-muted-foreground">Money coming back; subtracted from spending.</span>
              </span>
              <Switch checked={refund} onCheckedChange={(v: boolean) => setRefund(v)} />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                Reimbursable <span className="block text-xs text-muted-foreground">Track whether each expense has been paid back.</span>
              </span>
              <Switch checked={reimbursable} onCheckedChange={(v: boolean) => setReimbursable(v)} />
            </label>
          </>
        )}
        {target.level === "subcategory" && (
          <FormField label="Category">
            <NativeSelect value={parentId} onChange={(e) => setParentId(e.target.value)}>
              {config.types.map((t) => (
                <optgroup key={t.id} label={t.name}>
                  {config.categories
                    .filter((c) => c.typeId === t.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </NativeSelect>
          </FormField>
        )}
        {target.item && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Archived <span className="block text-xs text-muted-foreground">Hidden when adding transactions; history keeps it.</span>
            </span>
            <Switch checked={archived} onCheckedChange={(v: boolean) => setArchived(v)} />
          </label>
        )}
        {target.item && hasChildren && <p className="text-xs text-muted-foreground">In use (has children, merchants or budgets), so it can be archived but not deleted.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  )
}

export function TaxonomyEditor() {
  const { config } = useAppData()
  const [target, setTarget] = React.useState<Target | null>(null)
  const issues = validateConfig(config)

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Types, categories & subcategories"
        description="Tap any item to rename, move, archive or delete it."
        actions={
          <Button variant="outline" onClick={() => setTarget({ level: "type" })}>
            <PlusIcon /> New type
          </Button>
        }
      />
      {issues.length > 0 && (
        <ul className="rounded-lg border border-destructive/40 px-4 py-2 text-sm text-destructive">
          {issues.map((i) => (
            <li key={i.message}>{i.message}</li>
          ))}
        </ul>
      )}
      {config.types.map((type) => (
        <Card key={type.id} size="sm" className={cn(type.archived && "opacity-60")}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {type.name}
              <Badge variant="secondary">{type.kind}</Badge>
              {type.archived && <Badge variant="outline">archived</Badge>}
            </CardTitle>
            <CardAction className="flex gap-1">
              <Button variant="ghost" size="icon-sm" aria-label={`Edit ${type.name}`} onClick={() => setTarget({ level: "type", item: type })}>
                <PencilIcon />
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setTarget({ level: "category", parentId: type.id })}>
                <PlusIcon /> Category
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col divide-y">
            {config.categories
              .filter((c) => c.typeId === type.id)
              .map((cat) => (
                <div key={cat.id} className={cn("flex flex-col gap-2 py-2.5", cat.archived && "opacity-60")}>
                  <button className="flex items-center gap-2 text-left font-medium hover:underline" onClick={() => setTarget({ level: "category", item: cat, parentId: type.id })}>
                    {cat.name}
                    {cat.refund && <Badge variant="outline">refund</Badge>}
                    {cat.reimbursable && <Badge variant="outline">reimbursable</Badge>}
                    {cat.archived && <Badge variant="outline">archived</Badge>}
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    {config.subcategories
                      .filter((s) => s.categoryId === cat.id)
                      .map((s) => (
                        <button key={s.id} onClick={() => setTarget({ level: "subcategory", item: s, parentId: cat.id })} className={cn("rounded-full border px-2.5 py-1 text-xs hover:bg-muted", s.archived && "line-through opacity-60")}>
                          {s.name}
                        </button>
                      ))}
                    <button onClick={() => setTarget({ level: "subcategory", parentId: cat.id })} className="flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
                      <PlusIcon className="size-3" /> Add
                    </button>
                  </div>
                </div>
              ))}
          </CardContent>
        </Card>
      ))}
      <TaxonomyForm target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
