/** How a transaction type affects the money picture. */
export type TypeKind = "expense" | "investment" | "transfer" | "income"

export const TYPE_KINDS: { value: TypeKind; label: string }[] = [
  { value: "expense", label: "Expense (counts as spending)" },
  { value: "investment", label: "Investment" },
  { value: "transfer", label: "Transfer (money moves between your accounts)" },
  { value: "income", label: "Income" },
]

export type TxnType = {
  id: string
  name: string
  kind: TypeKind
  archived?: boolean
}

export type Category = {
  id: string
  typeId: string
  name: string
  /** Money coming back (refund / cashback); offsets spending. */
  refund?: boolean
  /** Expenses here are expected to be paid back to you. */
  reimbursable?: boolean
  archived?: boolean
}

export type Subcategory = {
  id: string
  categoryId: string
  name: string
  archived?: boolean
}

export type SourceKind = "bank" | "credit_card" | "wallet" | "cash" | "app_wallet"

export const SOURCE_KINDS: { value: SourceKind; label: string }[] = [
  { value: "bank", label: "Bank account" },
  { value: "credit_card", label: "Credit card" },
  { value: "wallet", label: "Wallet" },
  { value: "cash", label: "Cash" },
  { value: "app_wallet", label: "App wallet" },
]

/** Payment sources and app wallets share one list; app wallets have kind "app_wallet". */
export type PaymentSource = {
  id: string
  name: string
  kind: SourceKind
  archived?: boolean
}

export type NamedItem = { id: string; name: string; archived?: boolean }

export type AppConfig = {
  version: 1
  currency: string
  types: TxnType[]
  categories: Category[]
  subcategories: Subcategory[]
  sources: PaymentSource[]
  tags: NamedItem[]
  locations: NamedItem[]
  people: NamedItem[]
}

export type Merchant = {
  id: string
  name: string
  /** Other spellings / statement names that should match this merchant. */
  aliases?: string[]
  categoryId?: string
  subcategoryId?: string
  sourceId?: string
  notes?: string
  archived?: boolean
}

export type MerchantsFile = { version: 1; merchants: Merchant[] }

export type Transaction = {
  id: string
  /** YYYY-MM-DD */
  date: string
  /** Always positive; direction comes from the type/category. */
  amount: number
  typeId: string
  categoryId: string
  subcategoryId?: string
  sourceId: string
  /** Destination account for transfers. */
  toSourceId?: string
  merchantId?: string
  description?: string
  notes?: string
  tags?: string[]
  locationId?: string
  personId?: string
  /** For reimbursable categories: has the money been paid back? */
  reimbursed?: boolean
  createdAt: string
  updatedAt: string
}

/** One file per month: transactions/YYYY-MM.json */
export type MonthFile = { version: 1; month: string; transactions: Transaction[] }

export type Budget = {
  id: string
  categoryId: string
  /** When set the budget tracks just this subcategory. */
  subcategoryId?: string
  /** Default monthly amount. */
  amount: number
  /** Per-month overrides, keyed by YYYY-MM. */
  overrides?: Record<string, number>
}

export type BudgetsFile = { version: 1; budgets: Budget[] }
