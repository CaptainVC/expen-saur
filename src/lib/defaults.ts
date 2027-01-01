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
  { id: "retirement", typeId: "investment", name: "Retirement" },
  { id: "inter-account", typeId: "transfer", name: "Inter Account Transfer" },
  { id: "app-wallet", typeId: "transfer", name: "App Wallet Transfer" },
  { id: "pass-through", typeId: "transfer", name: "Pass-through Transfer" },
  { id: "refund", typeId: "transfer", name: "Refund", refund: true },
  { id: "housing", typeId: "expense", name: "Housing" },
  { id: "food", typeId: "expense", name: "Food" },
  { id: "health", typeId: "expense", name: "Health" },
  { id: "fitness", typeId: "expense", name: "Sports & Fitness" },
  { id: "subscriptions", typeId: "expense", name: "Subscriptions & Recharges" },
  { id: "education", typeId: "expense", name: "Education & Learning" },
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
    ["utilities", "Utilities & Maintenance"],
  ]),
  ...subs("food", [
    ["protein-essentials", "Protein Essentials"],
    ["online-order", "Online Order"],
    ["dine-in", "Dine-in"],
    ["cafes-desserts", "Cafes & Desserts"],
    ["street-food-chai", "Chai & Street Food"],
    ["fruits", "Fruits"],
    ["dry-fruits-seeds", "Dry Fruits & Seeds"],
    ["snacks-beverages", "Snacks & Beverages"],
    ["quick-commerce", "Quick Commerce"],
    ["food-other", "Other"],
  ]),
  ...subs("health", [
    ["medicines", "Medicines"],
    ["supplements", "Supplements"],
    ["lab-test", "Lab Test"],
    ["consultation", "Consultation"],
    ["treatments", "Treatments"],
    ["health-insurance", "Insurance"],
  ]),
  ...subs("fitness", [
    ["gym", "Gym"],
    ["sports", "Sports"],
    ["sports-gear", "Sports Equipment"],
  ]),
  ...subs("subscriptions", [
    ["ai-subscription", "AI Subscription"],
    ["recharges", "Recharges"],
    ["storage", "Storage"],
    ["ott-streaming", "OTT & Streaming"],
    ["memberships", "Memberships & Passes"],
    ["apps-software", "Apps & Software"],
    ["subscription-other", "Others"],
  ]),
  ...subs("education", [
    ["courses", "Courses & Workshops"],
    ["books-learning", "Books & Learning Apps"],
    ["education-other", "Others"],
  ]),
  ...subs("entertainment", [
    ["cinema", "Cinema"],
    ["party", "Party"],
    ["outing", "Outing"],
    ["video-games", "Video Games"],
  ]),
  ...subs("travel", [
    ["flight", "Flight"],
    ["train", "Train"],
    ["bus", "Bus"],
    ["cab", "Cab"],
    ["auto", "Auto"],
    ["metro", "Metro"],
    ["hotel", "Hotel"],
    ["trips", "Trips"],
    ["local-visit", "Local Visits & Entry"],
  ]),
  ...subs("vehicle", [
    ["vehicle-insurance", "Insurance"],
    ["fuel", "Fuel"],
    ["vehicle-accessories", "Accessories"],
    ["service", "Service"],
    ["parking", "Parking"],
    ["vehicle-compliance", "PUC, Challans & Fees"],
  ]),
  ...subs("shopping", [
    ["clothes", "Clothes"],
    ["footwear", "Footwear"],
    ["electronics", "Electronics"],
    ["home-kitchen", "Home & Kitchen"],
    ["toys-collectibles", "Toys & Collectibles"],
    ["travel-luggage", "Travel & Luggage"],
    ["stationery-supplies", "Stationery & Supplies"],
    ["shopping-accessories", "Accessories"],
    ["shopping-other", "Others"],
  ]),
  ...subs("income-other", [
    ["cashback-rewards", "Cashback & Rewards"],
    ["income-misc", "Sweeps & Misc"],
  ]),
  ...subs("personal-care", [
    ["haircut-salon", "Haircut & Salon"],
    ["toiletries", "Toiletries"],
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
      { id: "payroll", name: "Payroll / Statutory", kind: "payroll" },
    ],
    tags: named([
      ["necessary", "Necessary"],
      ["recurring", "Recurring"],
      ["luxury", "Splurge / Luxury"],
      ["fitness", "Fitness & Nutrition"],
      ["trip", "Outstation Trip"],
      ["work", "Work & Career"],
      ["gift", "Gift"],
      ["returned", "Returned / Refunded"],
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
