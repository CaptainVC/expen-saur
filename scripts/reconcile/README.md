# Expen-saur Reconcile CLI

Local, zero-cost, deterministic statement ingestion & reconciliation pipeline with a **pluggable / removable AI boundary**.

## Commands

```bash
# 1. Validate full dataset & print exact running balances across all accounts
npm run reconcile -- verify

# 2. Generate starter private rulebook (data/reconcile-rules.json) from history
npm run reconcile -- bootstrap-rules

# 3. Run completely WITHOUT AI (deterministic rules + unresolved items queued in Review tab)
npm run reconcile -- run 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01 --ai=none

# 4. Run WITH VS Code Copilot as the AI resolver (default, ₹0)
npm run reconcile -- stage 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01
# -> Copilot inspects .reconcile/2027-01/staging.json and writes resolutions.json
npm run reconcile -- commit 2027-01

# 5. Plug in any external AI resolver script (reads <staging.json>, writes <resolutions.json>)
npm run reconcile -- run 2027-01 --drop ~/Downloads/expen-saur-drop/2027-01 --ai=cmd:"python3 my_resolver.py"
```

## Supported Drop-Folder Inputs (Content Auto-Detected)

- **HDFC Credit Card:** `~|~` delimited CSV (or standard CSV)
- **HDFC Bank:** `.xls` (BIFF8), `.xlsx`, `.csv`
- **SBI Bank:** `.xlsx`, `.xls`, `.csv`
- **MobiKwik Wallet:** `.pdf` statement
- **Splitwise:** `get_main_data` + `get_expenses` JSON exports (separate or combined; auto-skips zero-sum internal rebalance pairs)
- **Receipt Bundles:** Gmail API (`gmail-receipts.json`) or portal JSON exports (`blinkit.json`, `zepto.json`, `indmoney.json`)
- **Hisab Notes:** Optional `hisab*.txt` / `notes*.txt` for manual cash or person hints

## Privacy

- All temporary staging files live in gitignored `.reconcile/<YYYY-MM>/`.
- Personal rules (`data/reconcile-rules.json`) and merchant aliases (`data/merchants.json`) live strictly inside your private `data/` repository.
