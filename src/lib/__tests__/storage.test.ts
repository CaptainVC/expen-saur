import { describe, expect, it } from "vitest"

import { safeDataPath } from "../../../vite-plugins/local-data"
import { defaultConfig } from "../defaults"
import { demoteMerchantToOneOff, mergeMerchant, promotePayeeToMerchant, saveTransaction, setMerchantIcon } from "../storage/actions"
import { ConflictError, PATHS } from "../storage/backend"
import { decryptString, encryptString } from "../storage/crypto"
import { DemoBackend } from "../storage/demo"
import { base64ToUtf8, utf8ToBase64 } from "../storage/github"
import { DataStore } from "../storage/store"
import { buildLookup, txnTitle } from "../taxonomy"
import type { Merchant, MerchantIconsFile, MerchantsFile, MonthFile, Transaction } from "../types"

const t = (id: string, date: string): Transaction => ({ id, date, amount: 10, typeId: "expense", categoryId: "food", sourceId: "bank-1", createdAt: "", updatedAt: "" })

async function setup(files: Record<string, unknown> = {}) {
  const backend = new DemoBackend(() => ({ [PATHS.config]: defaultConfig(), ...files }), false)
  const store = new DataStore(backend)
  await store.init()
  return { backend, store }
}

describe("DataStore", () => {
  it("re-applies an edit on top of a change made on another device instead of overwriting it", async () => {
    const { backend, store } = await setup({ [PATHS.month("2026-12")]: { version: 1, month: "2026-12", transactions: [t("a", "2026-12-01")] } })
    await store.ensureMonths(["2026-12"])
    // Another device adds "b" after we loaded the file.
    const remote = (await backend.read<MonthFile>(PATHS.month("2026-12")))!
    await backend.write(PATHS.month("2026-12"), { ...remote.data, transactions: [...remote.data.transactions, t("b", "2026-12-02")] }, remote.version)

    await saveTransaction(store, t("c", "2026-12-03"))

    const saved = (await backend.read<MonthFile>(PATHS.month("2026-12")))!.data.transactions.map((x) => x.id)
    expect(saved).toEqual(["a", "b", "c"])
    expect(store.get<MonthFile>(PATHS.month("2026-12"))!.transactions.map((x) => x.id)).toEqual(["a", "b", "c"])
  })

  it("moves a transaction between month files when its date changes", async () => {
    const original = t("a", "2026-11-30")
    const { backend, store } = await setup({ [PATHS.month("2026-11")]: { version: 1, month: "2026-11", transactions: [original] } })
    await store.ensureMonths(["2026-11", "2026-12"])
    await saveTransaction(store, { ...original, date: "2026-12-01" }, original)
    expect((await backend.read<MonthFile>(PATHS.month("2026-11")))!.data.transactions).toEqual([])
    expect((await backend.read<MonthFile>(PATHS.month("2026-12")))!.data.transactions.map((x) => x.id)).toEqual(["a"])
    expect(store.availableMonths.has("2026-12")).toBe(true)
  })

  it("rolls back the optimistic change and reports the error when saving fails", async () => {
    const { backend, store } = await setup()
    backend.write = async () => {
      throw new ConflictError()
    }
    await expect(saveTransaction(store, t("x", "2026-12-01"))).rejects.toThrow()
    expect(store.get<MonthFile>(PATHS.month("2026-12"))).toBeUndefined()
    expect(store.error?.message).toMatch(/changed elsewhere/)
  })

  it("loads, sets, and removes merchant icons cleanly even when merchant-icons.json starts absent", async () => {
    const { backend, store } = await setup()
    expect(store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons).toEqual({})

    const uri = "data:image/png;base64,iVBORw0KGgo="
    await setMerchantIcon(store, "acme", uri, "Acme")
    expect(store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons).toEqual({ acme: uri })
    expect((await backend.read<MerchantIconsFile>(PATHS.merchantIcons))!.data.icons).toEqual({ acme: uri })

    const lookup = buildLookup(defaultConfig(), [], store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons)
    expect(lookup.merchantIcons.get("acme")).toBe(uri)

    await setMerchantIcon(store, "acme", null, "Acme")
    expect(store.get<MerchantIconsFile>(PATHS.merchantIcons)?.icons).toEqual({})
  })

  it("demotes, merges, and promotes one-off payees across months without losing transaction info", async () => {
    const mA: Merchant = { id: "cafe-a", name: "Cafe A", aliases: ["CA"], categoryId: "food" }
    const mB: Merchant = { id: "cafe-b", name: "Cafe B", categoryId: "food" }
    const { store } = await setup({
      [PATHS.merchants]: { version: 1, merchants: [mA, mB] } satisfies MerchantsFile,
      [PATHS.merchantIcons]: { version: 1, icons: { "cafe-a": "data:image/png;base64,AA==" } } satisfies MerchantIconsFile,
      [PATHS.month("2026-11")]: {
        version: 1,
        month: "2026-11",
        transactions: [{ ...t("t1", "2026-11-10"), merchantId: "cafe-a", description: "Latte" }],
      },
      [PATHS.month("2026-12")]: {
        version: 1,
        month: "2026-12",
        transactions: [{ ...t("t2", "2026-12-05"), merchantId: "cafe-b", description: "Espresso" }],
      },
    })

    // Demote Cafe A -> one-off payee, preserving description and removing merchant + icon
    const demoted = await demoteMerchantToOneOff(store, mA)
    expect(demoted).toBe(1)
    const t1 = store.get<MonthFile>(PATHS.month("2026-11"))!.transactions[0]
    expect(t1.merchantId).toBeUndefined()
    expect(t1.payee).toBe("Cafe A")
    expect(t1.description).toBe("Latte")
    expect(store.get<MerchantsFile>(PATHS.merchants)!.merchants.map((m) => m.id)).toEqual(["cafe-b"])
    expect(store.get<MerchantIconsFile>(PATHS.merchantIcons)!.icons["cafe-a"]).toBeUndefined()
    expect(txnTitle(t1, buildLookup(defaultConfig(), store.get<MerchantsFile>(PATHS.merchants)!.merchants))).toBe("Cafe A")

    // Promote Cafe A back to a tracked merchant
    const promoted = await promotePayeeToMerchant(store, "Cafe A", { categoryId: "food" })
    expect(promoted.linked).toBe(1)
    const t1After = store.get<MonthFile>(PATHS.month("2026-11"))!.transactions[0]
    expect(t1After.merchantId).toBe(promoted.merchant.id)
    expect(t1After.payee).toBeUndefined()

    // Merge promoted Cafe A into Cafe B
    const merged = await mergeMerchant(store, promoted.merchant, mB)
    expect(merged).toBe(1)
    expect(store.get<MonthFile>(PATHS.month("2026-11"))!.transactions[0].merchantId).toBe("cafe-b")
    const remaining = store.get<MerchantsFile>(PATHS.merchants)!.merchants
    expect(remaining).toHaveLength(1)
    expect(remaining[0].aliases).toContain("Cafe A")
  })
})

describe("token encryption", () => {
  it("round-trips with the right PIN and rejects a wrong one", async () => {
    const blob = await encryptString("github_pat_secret", "2468")
    expect(JSON.stringify(blob)).not.toContain("secret")
    await expect(decryptString(blob, "2468")).resolves.toBe("github_pat_secret")
    await expect(decryptString(blob, "1357")).rejects.toThrow()
  })
})

describe("GitHub content encoding", () => {
  it("keeps non-ASCII text (₹, ⇄) intact through base64", () => {
    const text = JSON.stringify({ name: "Bank ⇄ Wallet", amount: "₹500" })
    expect(base64ToUtf8(utf8ToBase64(text))).toBe(text)
  })
})

describe("local data paths", () => {
  it("only allows plain relative paths inside the data folder", () => {
    expect(safeDataPath("/d", "transactions/2026-12.json", "file")).toBe("/d/transactions/2026-12.json")
    expect(safeDataPath("/d", "transactions", "dir")).toBe("/d/transactions")
    for (const bad of ["../secret.json", "/etc/passwd.json", "a/../../b.json", "config.txt", ".git/config.json", null])
      expect(safeDataPath("/d", bad, "file")).toBeNull()
  })
})
