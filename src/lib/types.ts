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

/** Orthogonal classification for expenses paid for others or expected back. */
export type ReimbursementKind = "reimbursable" | "non-reimbursable"

export const REIMBURSEMENT_KINDS: { value: ReimbursementKind; label: string; description: string }[] = [
  { value: "reimbursable", label: "Reimbursable", description: "Expenses paid for others that you expect back." },
  { value: "non-reimbursable", label: "Non-reimbursable", description: "Expenses paid for others (gifts, family, donations) not expected back." },
]

export type ReimbursementSubcategory = {
  id: string
  kind: ReimbursementKind
  name: string
  archived?: boolean
}

export type SourceKind = "bank" | "credit_card" | "wallet" | "cash" | "app_wallet" | "payroll"

export const SOURCE_KINDS: { value: SourceKind; label: string }[] = [
  { value: "bank", label: "Bank account" },
  { value: "credit_card", label: "Credit card" },
  { value: "wallet", label: "Wallet" },
  { value: "cash", label: "Cash" },
  { value: "app_wallet", label: "App wallet" },
  { value: "payroll", label: "Payroll / Statutory" },
]

/** Payment sources and app wallets share one list; app wallets have kind "app_wallet". */
export type PaymentSource = {
  id: string
  name: string
  kind: SourceKind
  /** Starting balance on `openingBalanceDate` (negative for unpaid credit card dues carried forward). */
  openingBalance?: number
  /** YYYY-MM-DD date from which `openingBalance` applies (e.g. "2026-04-01"). */
  openingBalanceDate?: string
  archived?: boolean
}

export type NamedItem = { id: string; name: string; archived?: boolean }

export type AppConfig = {
  version: 1
  currency: string
  types: TxnType[]
  categories: Category[]
  subcategories: Subcategory[]
  /** Subcategories for reimbursable and non-reimbursable expenses. */
  reimbursementSubcategories?: ReimbursementSubcategory[]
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

/** Merchant logos/favicons stored as compact data URIs, keyed by merchant ID. */
export type MerchantIconsFile = { version: 1; icons: Record<string, string> }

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
  /** For one-sided pass-through transfers without `toSourceId`: "in" credits `sourceId`, "out" (default) debits it. */
  direction?: "in" | "out"
  merchantId?: string
  /** Optional one-off payee / venue name (e.g. a local cafe or shop) when not saved as a tracked merchant. */
  payee?: string
  description?: string
  notes?: string
  tags?: string[]
  locationId?: string
  personId?: string
  /** Optional classification alongside type/category when paid for someone else or to be reimbursed. */
  reimbursementKind?: ReimbursementKind
  /** Optional subcategory under reimbursementKind (e.g. Gifts, Friends / Split, Work). */
  reimbursementSubcategoryId?: string
  /** For reimbursable expenses: has the money been paid back? */
  reimbursed?: boolean
  /** True when money is coming back (return / refund / cashback) against this transaction's category. */
  refund?: boolean
  /** Flagged (e.g. during automated ingest) for manual verification in the Review tab. */
  needsReview?: boolean
  /** Short explanation shown in the Review tab when `needsReview` is set. */
  reviewReason?: string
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
