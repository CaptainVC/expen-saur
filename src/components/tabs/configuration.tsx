import { DataSync } from "@/components/config/data-sync"
import { ListEditor } from "@/components/config/list-editor"
import { ReimbursementEditor } from "@/components/config/reimbursement-editor"
import { TaxonomyEditor } from "@/components/config/taxonomy-editor"
import { SubTabs } from "@/components/common"
import { useNavigate, type Route } from "@/hooks/use-route"

const SUBS = [
  { value: "categories", label: "Categories" },
  { value: "sources", label: "Payment sources" },
  { value: "labels", label: "Tags, places & people" },
  { value: "data", label: "Data & sync" },
] as const

type Sub = (typeof SUBS)[number]["value"]

export function ConfigurationTab({ route }: { route: Route }) {
  const navigate = useNavigate()
  const sub: Sub = SUBS.find((s) => s.value === route.sub)?.value ?? "categories"
  return (
    <div className="flex flex-col gap-4">
      <SubTabs tabs={[...SUBS]} value={sub} onChange={(v) => navigate("configuration", v)} />
      {sub === "categories" && (
        <div className="flex flex-col gap-8">
          <TaxonomyEditor />
          <ReimbursementEditor />
        </div>
      )}
      {sub === "sources" && <ListEditor list="sources" />}
      {sub === "labels" && (
        <div className="flex flex-col gap-8">
          <ListEditor list="tags" />
          <ListEditor list="locations" />
          <ListEditor list="people" />
        </div>
      )}
      {sub === "data" && <DataSync />}
    </div>
  )
}
