import type { AppConfig, BudgetsFile, Category, MerchantIconsFile, MerchantsFile, NamedItem, ReimbursementSubcategory, Subcategory } from "./types"

const subs = (categoryId: string, items: [string, string][]): Subcategory[] =>
  items.map(([id, name]) => ({ id, categoryId, name }))

const named = (items: [string, string][]): NamedItem[] => items.map(([id, name]) => ({ id, name }))

export const defaultReimbursementSubcategories = (): ReimbursementSubcategory[] => [
  { id: "friends-split", kind: "reimbursable", name: "Friends / Split" },
  { id: "family-reimb", kind: "reimbursable", name: "Family" },
  { id: "work-reimb", kind: "reimbursable", name: "Work" },
  { id: "other-reimb", kind: "reimbursable", name: "Other" },
  { id: "gifts", kind: "non-reimbursable", name: "Gifts" },
  { id: "family-support", kind: "non-reimbursable", name: "Family" },
  { id: "for-others", kind: "non-reimbursable", name: "Paid for Others" },
  { id: "donation", kind: "non-reimbursable", name: "Donation" },
  { id: "other-non-reimb", kind: "non-reimbursable", name: "Other" },
]

const categories: Category[] = [
  { id: "salary", typeId: "income", name: "Salary" },
  { id: "dividends", typeId: "income", name: "Dividends & REITs" },
  { id: "interest", typeId: "income", name: "Interest" },
  { id: "gifts-deposits", typeId: "income", name: "Gifts & Deposits" },
  { id: "income-other", typeId: "income", name: "Other Income" },
  { id: "mutual-fund", typeId: "investment", name: "Mutual Fund" },
  { id: "us-stocks", typeId: "investment", name: "US Stocks" },
  { id: "lic", typeId: "investment", name: "LIC / Endowment" },
  { id: "retirement", typeId: "investment", name: "Retirement (EPF / NPS)" },
  { id: "inter-account", typeId: "transfer", name: "Inter Account Transfer" },
  { id: "app-wallet", typeId: "transfer", name: "App Wallet Transfer" },
  { id: "pass-through", typeId: "transfer", name: "Pass-through Transfer" },
  { id: "refund", typeId: "transfer", name: "Refund", refund: true },
  { id: "housing", typeId: "expense", name: "Housing" },
  { id: "food", typeId: "expense", name: "Food" },
  { id: "health", typeId: "expense", name: "Health" },
  { id: "subscriptions", typeId: "expense", name: "Subscriptions & Recharges" },
  { id: "entertainment", typeId: "expense", name: "Entertainment" },
  { id: "travel", typeId: "expense", name: "Travel" },
  { id: "vehicle", typeId: "expense", name: "Vehicle" },
  { id: "shopping", typeId: "expense", name: "Shopping" },
  { id: "personal-care", typeId: "expense", name: "Personal Care" },
  { id: "other", typeId: "expense", name: "Other" },
]

const subcategories: Subcategory[] = [
  ...subs("mutual-fund", [
    ["mf-sip", "Mutual Fund SIP"],
    ["mf-lumpsum", "Mutual Fund Lumpsum"],
  ]),
  ...subs("us-stocks", [
    ["us-sip", "US Stocks SIP"],
    ["us-lumpsum", "US Stocks Lumpsum"],
  ]),
  ...subs("retirement", [
    ["epf", "EPF"],
    ["corporate-nps", "Corporate NPS"],
    ["nps-voluntary", "NPS (Voluntary)"],
  ]),
  ...subs("inter-account", [
    ["bank-bank", "Bank ⇄ Bank"],
    ["bank-wallet", "Bank ⇄ Wallet"],
    ["bank-card", "Bank ⇄ Credit Card"],
    ["cash-bank", "Cash ⇄ Bank"],
  ]),
  ...subs("app-wallet", [
    ["bank-app-wallet", "Bank ⇄ App Wallet"],
    ["wallet-app-wallet", "Wallet ⇄ App Wallet"],
    ["card-app-wallet", "Credit Card ⇄ App Wallet"],
  ]),
  ...subs("housing", [
    ["rent", "Rent"],
    ["water", "Water"],
    ["laundry", "Laundry"],
    ["toiletries", "Toiletries"],
  ]),
  ...subs("food", [
    ["protein-essentials", "Protein Essentials"],
    ["online-order", "Online Order"],
    ["fruits", "Fruits"],
    ["quick-commerce", "Quick Commerce"],
    ["food-other", "Other"],
  ]),
  ...subs("health", [
    ["medicines", "Medicines"],
    ["supplements", "Supplements"],
    ["gym", "Gym"],
    ["lab-test", "Lab Test"],
    ["health-insurance", "Insurance"],
  ]),
  ...subs("subscriptions", [
    ["ai-subscription", "AI Subscription"],
    ["recharges", "Recharges"],
    ["storage", "Storage"],
    ["subscription-other", "Others"],
  ]),
  ...subs("entertainment", [
    ["cinema", "Cinema"],
    ["sports", "Sports"],
  ]),
  ...subs("travel", [
    ["flight", "Flight"],
    ["bus", "Bus"],
    ["cab", "Cab"],
    ["auto", "Auto"],
  ]),
  ...subs("vehicle", [
    ["vehicle-insurance", "Insurance"],
    ["fuel", "Fuel"],
    ["vehicle-accessories", "Accessories"],
  ]),
  ...subs("shopping", [
    ["clothes", "Clothes"],
    ["footwear", "Footwear"],
    ["electronics", "Electronics"],
    ["home-kitchen", "Home & Kitchen"],
    ["sports-gear", "Sports Gear"],
    ["shopping-other", "Others"],
  ]),
  ...subs("personal-care", [
    ["haircut-salon", "Haircut & Salon"],
    ["skincare-grooming", "Skincare & Grooming"],
    ["personal-care-other", "Others"],
  ]),
  ...subs("other", [
    ["money-transfer", "Money Transfer"],
    ["tax-govt", "Tax & Govt"],
    ["donation", "Donation"],
    ["other-misc", "Misc"],
  ]),
]

/** Generic starter configuration. Personal names (banks, cards, people) belong only in your private data. */
export function defaultConfig(): AppConfig {
  return {
    version: 1,
    currency: "INR",
    types: [
      { id: "income", name: "Income", kind: "income" },
      { id: "investment", name: "Investment", kind: "investment" },
      { id: "transfer", name: "Transfer", kind: "transfer" },
      { id: "expense", name: "Expense", kind: "expense" },
    ],
    categories: structuredClone(categories),
    subcategories: structuredClone(subcategories),
    reimbursementSubcategories: defaultReimbursementSubcategories(),
    sources: [
      { id: "bank-1", name: "Bank Account 1", kind: "bank" },
      { id: "bank-2", name: "Bank Account 2", kind: "bank" },
      { id: "wallet-1", name: "Wallet", kind: "wallet" },
      { id: "card-1", name: "Credit Card", kind: "credit_card" },
      { id: "cash", name: "Cash", kind: "cash" },
      { id: "app-wallet-1", name: "App Wallet", kind: "app_wallet" },
    ],
    tags: named([
      ["planned", "Planned"],
      ["impulse", "Impulse"],
      ["necessary", "Necessary"],
      ["luxury", "Luxury"],
      ["work", "Work"],
      ["online", "Online"],
      ["offline", "Offline"],
    ]),
    locations: [],
    people: [],
  }
}

export const emptyMerchants = (): MerchantsFile => ({ version: 1, merchants: [] })
export const emptyMerchantIcons = (): MerchantIconsFile => ({ version: 1, icons: {} })
export const emptyBudgets = (): BudgetsFile => ({ version: 1, budgets: [] })
