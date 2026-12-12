import { addMonths, currentMonth, daysInMonth, todayYmd } from "./dates"
import { defaultConfig } from "./defaults"
import type { Budget, BudgetsFile, Merchant, MerchantsFile, MonthFile, Transaction } from "./types"
import { PATHS } from "./storage/backend"

/** Made-up merchants for the public demo. */
const SAMPLE_MERCHANTS: Merchant[] = [
  { id: "corner-cafe", name: "Corner Cafe", categoryId: "food", subcategoryId: "food-other" },
  { id: "food-hub", name: "FoodHub Delivery", aliases: ["foodhub"], categoryId: "food", subcategoryId: "online-order" },
  { id: "quickbasket", name: "QuickBasket", categoryId: "food", subcategoryId: "quick-commerce" },
  { id: "fresh-fruits", name: "Fresh Fruits Stall", categoryId: "food", subcategoryId: "fruits" },
  { id: "whey-store", name: "Whey Store", categoryId: "food", subcategoryId: "protein-essentials" },
  { id: "city-cabs", name: "City Cabs", categoryId: "travel", subcategoryId: "cab" },
  { id: "auto-ride", name: "Auto Ride", categoryId: "travel", subcategoryId: "auto" },
  { id: "fuel-point", name: "FuelPoint", categoryId: "vehicle", subcategoryId: "fuel" },
  { id: "pharma-plus", name: "Pharma Plus", categoryId: "health", subcategoryId: "medicines" },
  { id: "iron-gym", name: "Iron Gym", categoryId: "health", subcategoryId: "gym" },
  { id: "ai-assistant", name: "AI Assistant Pro", categoryId: "subscriptions", subcategoryId: "ai-subscription" },
  { id: "cloud-drive", name: "CloudDrive", categoryId: "subscriptions", subcategoryId: "storage" },
  { id: "mobile-co", name: "MobileCo Recharge", categoryId: "subscriptions", subcategoryId: "recharges" },
  { id: "cinemax", name: "CineMax", categoryId: "entertainment", subcategoryId: "cinema" },
  { id: "turf-arena", name: "Turf Arena", categoryId: "entertainment", subcategoryId: "sports" },
  { id: "style-mart", name: "StyleMart", categoryId: "shopping", subcategoryId: "clothes" },
  { id: "gadget-world", name: "Gadget World", categoryId: "shopping", subcategoryId: "electronics" },
  { id: "wash-co", name: "WashCo Laundry", categoryId: "housing", subcategoryId: "laundry" },
  { id: "aqua-cans", name: "Aqua Cans", categoryId: "housing", subcategoryId: "water", sourceId: "app-wallet-1" },
]

const SAMPLE_BUDGETS: Budget[] = [
  { id: "b-food", categoryId: "food", amount: 12000 },
  { id: "b-online", categoryId: "food", subcategoryId: "online-order", amount: 4000 },
  { id: "b-travel", categoryId: "travel", amount: 3000 },
  { id: "b-subs", categoryId: "subscriptions", amount: 2500 },
  { id: "b-shopping", categoryId: "shopping", amount: 5000 },
  { id: "b-ent", categoryId: "entertainment", amount: 2000 },
]

/** Small deterministic PRNG so the demo looks the same on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

export function sampleFiles(now = new Date()): Record<string, unknown> {
  const config = defaultConfig()
  const rand = rng(42)
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
  const today = todayYmd(now)
  const files: Record<string, unknown> = {
    [PATHS.config]: config,
    [PATHS.merchants]: { version: 1, merchants: SAMPLE_MERCHANTS } satisfies MerchantsFile,
    [PATHS.budgets]: { version: 1, budgets: SAMPLE_BUDGETS } satisfies BudgetsFile,
  }
  const spendSources = ["bank-1", "bank-2", "wallet-1", "card-1", "cash"]
  const amounts: Record<string, [number, number]> = {
    "corner-cafe": [80, 450],
    "food-hub": [180, 700],
    quickbasket: [150, 1200],
    "fresh-fruits": [60, 300],
    "whey-store": [1500, 3500],
    "city-cabs": [150, 600],
    "auto-ride": [40, 180],
    "fuel-point": [300, 900],
    "pharma-plus": [100, 900],
    cinemax: [250, 800],
    "turf-arena": [200, 600],
    "style-mart": [600, 3000],
    "gadget-world": [500, 6000],
    "wash-co": [150, 500],
    "aqua-cans": [90, 180],
  }
  const variable = Object.keys(amounts)

  for (let i = 3; i >= 0; i--) {
    const month = addMonths(currentMonth(now), -i)
    const txns: Transaction[] = []
    const add = (day: number, t: Omit<Transaction, "id" | "date" | "createdAt" | "updatedAt">) => {
      const date = `${month}-${String(day).padStart(2, "0")}`
      if (date > today) return
      const stamp = `${date}T10:00:00.000Z`
      txns.push({ id: `demo-${month}-${txns.length}`, date, createdAt: stamp, updatedAt: stamp, ...t })
    }
    const merchant = (id: string) => SAMPLE_MERCHANTS.find((m) => m.id === id)!
    const fromMerchant = (day: number, id: string, amount: number, extra: Partial<Transaction> = {}) => {
      const m = merchant(id)
      add(day, { amount, typeId: "expense", categoryId: m.categoryId!, subcategoryId: m.subcategoryId, merchantId: m.id, sourceId: m.sourceId ?? pick(spendSources), ...extra })
    }

    add(1, { amount: 18000, typeId: "expense", categoryId: "housing", subcategoryId: "rent", sourceId: "bank-1", description: "Monthly rent" })
    add(5, { amount: 5000, typeId: "investment", categoryId: "mutual-fund", subcategoryId: "mf-sip", sourceId: "bank-1", description: "Index fund SIP" })
    add(7, { amount: 3000, typeId: "investment", categoryId: "us-stocks", subcategoryId: "us-sip", sourceId: "bank-1", description: "US stocks SIP" })
    add(3, { amount: 2000, typeId: "transfer", categoryId: "inter-account", subcategoryId: "bank-wallet", sourceId: "bank-2", toSourceId: "wallet-1" })
    add(20, { amount: 9500, typeId: "transfer", categoryId: "inter-account", subcategoryId: "bank-card", sourceId: "bank-1", toSourceId: "card-1", description: "Card bill" })
    add(4, { amount: 500, typeId: "transfer", categoryId: "app-wallet", subcategoryId: "bank-app-wallet", sourceId: "bank-2", toSourceId: "app-wallet-1" })
    fromMerchant(2, "ai-assistant", 1999)
    fromMerchant(2, "cloud-drive", 75)
    fromMerchant(9, "mobile-co", 349)
    fromMerchant(1, "iron-gym", 1500)

    const days = daysInMonth(month)
    const count = 32 + Math.floor(rand() * 10)
    for (let k = 0; k < count; k++) {
      const id = pick(variable)
      const [lo, hi] = amounts[id]
      fromMerchant(1 + Math.floor(rand() * days), id, Math.round((lo + rand() * (hi - lo)) / 10) * 10)
    }
    add(14, { amount: 650, typeId: "expense", categoryId: "food", subcategoryId: "food-other", sourceId: "card-1", description: "Team lunch (to be reimbursed)", reimbursementKind: "reimbursable", reimbursementSubcategoryId: "work-reimb", reimbursed: i > 0 })
    add(18, { amount: 1200, typeId: "expense", categoryId: "shopping", subcategoryId: "shopping-other", sourceId: "bank-1", description: "Birthday gift", reimbursementKind: "non-reimbursable", reimbursementSubcategoryId: "gifts" })
    add(22, { amount: 240, typeId: "expense", categoryId: "shopping", subcategoryId: "clothes", sourceId: "bank-2", description: "Order refund", refund: true })

    files[PATHS.month(month)] = { version: 1, month, transactions: txns } satisfies MonthFile
  }
  return files
}
