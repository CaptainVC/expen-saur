import * as React from "react"
import { cn } from "cn"
import { PencilIcon, PlusIcon } from "lucide-react"

import { ConfirmButton, FormField, NativeSelect, SectionHeader, Sheet, TextInput } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { useAppData } from "@/hooks/use-data"
import { defaultReimbursementSubcategories } from "@/lib/defaults"
import { slugId } from "@/lib/ids"
import { updateConfig } from "@/lib/storage/actions"
import { REIMBURSEMENT_KINDS, type ReimbursementKind, type ReimbursementSubcategory } from "@/lib/types"

type Target = { kind: ReimbursementKind; item?: ReimbursementSubcategory }

function SubcategoryForm({ target, onClose }: { target: Target | null; onClose: () => void }) {
  return target ? <SubcategoryFormBody target={target} onClose={onClose} /> : null
}

function SubcategoryFormBody({ target, onClose }: { target: Target; onClose: () => void }) {
  const { store, config } = useAppData()
  const [name, setName] = React.useState(target.item?.name ?? "")
  const [kind, setKind] = React.useState<ReimbursementKind>(target.item?.kind ?? target.kind)
  const [archived, setArchived] = React.useState(!!target.item?.archived)
  const [error, setError] = React.useState<string | null>(null)

  const save = () => {
    const n = name.trim()
    if (!n) return setError("Name is required")
    const list = config.reimbursementSubcategories ?? []
    if (list.some((x) => x.id !== target.item?.id && x.kind === kind && x.name.toLowerCase() === n.toLowerCase())) {
      return setError("That subcategory already exists")
    }
    const id = target.item?.id ?? slugId(n, list.map((x) => x.id))
    const next: ReimbursementSubcategory = { id, kind, name: n, ...(archived ? { archived: true } : {}) }
    void updateConfig(
      store,
      (c) => {
        const cur = c.reimbursementSubcategories ?? []
        c.reimbursementSubcategories = cur.some((x) => x.id === id) ? cur.map((x) => (x.id === id ? next : x)) : [...cur, next]
        return c
      },
      `${target.item ? "update" : "add"} ${kind} subcategory ${n}`
    ).catch(() => {})
    onClose()
  }

  const remove = () => {
    const id = target.item!.id
    void updateConfig(
      store,
      (c) => ({ ...c, reimbursementSubcategories: (c.reimbursementSubcategories ?? []).filter((x) => x.id !== id) }),
      `delete reimbursement subcategory ${target.item!.name}`
    ).catch(() => {})
    onClose()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${target.item ? "Edit" : "New"} subcategory`}
      footer={
        <>
          {target.item && (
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
        <FormField label="Applies to">
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as ReimbursementKind)}>
            {REIMBURSEMENT_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {target.item && (
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>
              Archived <span className="block text-xs text-muted-foreground">Hidden when adding transactions; history keeps it.</span>
            </span>
            <Switch checked={archived} onCheckedChange={(v: boolean) => setArchived(v)} />
          </label>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
    </Sheet>
  )
}

export function ReimbursementEditor() {
  const { store, config } = useAppData()
  const [target, setTarget] = React.useState<Target | null>(null)
  const items = config.reimbursementSubcategories ?? []

  const seedDefaults = () => {
    void updateConfig(
      store,
      (c) => {
        const existing = c.reimbursementSubcategories ?? []
        const taken = new Set(existing.map((x) => x.id))
        const added = defaultReimbursementSubcategories().filter((x) => !taken.has(x.id))
        c.reimbursementSubcategories = [...existing, ...added]
        return c
      },
      "add default reimbursement subcategories"
    ).catch(() => {})
  }

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Reimbursable & non-reimbursable"
        description="Optional classification you can attach to any expense alongside its regular category (for example, a mobile recharge paid for someone else)."
        actions={
          items.length === 0 ? (
            <Button size="sm" variant="outline" onClick={seedDefaults}>
              Load defaults
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {REIMBURSEMENT_KINDS.map((group) => {
          const subs = items.filter((s) => s.kind === group.value)
          return (
            <Card key={group.value} size="sm">
              <CardHeader>
                <CardTitle>{group.label}</CardTitle>
                <CardDescription>{group.description}</CardDescription>
                <CardAction>
                  <Button size="xs" variant="outline" onClick={() => setTarget({ kind: group.value })}>
                    <PlusIcon /> Subcategory
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {subs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No subcategories yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {subs.map((sub) => (
                      <button
                        key={sub.id}
                        className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted", sub.archived && "opacity-50")}
                        onClick={() => setTarget({ kind: group.value, item: sub })}
                      >
                        {sub.name}
                        {sub.archived && <Badge variant="outline" className="h-3.5 px-1 text-[9px]">archived</Badge>}
                        <PencilIcon className="size-3 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )
        })}
      </div>

      <SubcategoryForm target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
