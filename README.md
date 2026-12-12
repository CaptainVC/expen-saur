# Expen-saur 🦖₹

A personal expense tracker that runs as a static site on GitHub Pages and works well as an iPhone home-screen app. **No personal data lives in this repository**: your transactions, merchants and configuration are plain JSON files in a gitignored `data/` folder and/or a separate **private** GitHub repo.

**Live site:** https://captainvc.github.io/expen-saur/ (it opens with made-up demo data until you connect your own data)

## Features

- **Dashboard**: spend, average per day, investments, transfers, refunds and pending reimbursements for any range (month, last 3/6/12 months, financial year, custom), plus daily or monthly charts, top categories, merchants and payment sources, month-on-month trends and a type → category → subcategory breakdown. Every row links to the matching transactions.
- **Transactions**: fast add/edit sheet, day-grouped list, search and filters (type, category, payment source, merchant), duplicate, and a **Review** tab for pending reimbursements, missing subcategories and broken references.
- **Merchants**: aliases (short forms or bank-statement names), a default category, subcategory and payment source that auto-fill new transactions, 12-month spend stats, and archiving. A name you type that isn't a merchant yet can be saved as one in the same step.
- **Budget**: monthly budgets per category or subcategory, one-off overrides for a single month, progress bars, warnings at 80% and over-budget alerts, plus "spending without a budget".
- **Configuration**: everything is editable. That covers transaction types (with how each one counts: expense, investment, transfer or income), categories (with refund and reimbursable flags), subcategories, payment sources and app wallets, tags, places and people. Items can be archived so history stays intact.
- **Storage choices**: GitHub private repo (syncs between devices), the local `data/` folder (under `npm run dev`), or the in-browser demo. Backups can be exported to and imported from JSON.
- **iPhone**: bottom tab bar, bottom-sheet forms, native pickers, safe-area aware. Use *Add to Home Screen* to launch it full-screen.

## Data model

Data lives in the private data repo, or in `data/` locally:

```
config.json               types, categories, subcategories, payment sources & app wallets, tags, places, people
merchants.json            merchants with aliases and default category/subcategory/source
budgets.json              monthly budgets (+ per-month overrides)
transactions/2026-12.json one file per month
```

A transaction looks like this:

```json
{
  "id": "…", "date": "2026-12-05", "amount": 345,
  "typeId": "expense", "categoryId": "food", "subcategoryId": "quick-commerce",
  "sourceId": "bank-1", "merchantId": "quickbasket", "description": "…",
  "toSourceId": "only for transfers", "tags": [], "locationId": "", "personId": "", "reimbursed": false
}
```

Amounts are always positive. The **type's kind** decides how they count: expenses are spending, investments and transfers are tracked separately, and refund categories subtract from spending.

## Sync & security

1. Create a **private** repo for data, e.g. `expen-saur-data`.
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with *Only select repositories* set to the data repo, *Contents* set to Read and write, nothing else, and an expiry.
3. On each device, open the site and go to **Configure → Data & sync**. Enter `owner/expen-saur-data`, paste the token and connect.

How it stays safe:

- The browser talks directly to `api.github.com`; there's no server. A strict Content-Security-Policy blocks every other origin, and the app ships no analytics or third-party scripts.
- The token can only touch that one private repo, and the app refuses to connect to a public repo. It's stored only in that browser. You can turn on a **PIN lock**, which encrypts the token with AES-GCM using a PBKDF2-derived key; this matters because every `*.github.io` site of an account shares one browser origin.
- Each save is a small commit, so you get full history. If two devices edit the same month, the app re-reads the file and re-applies your change instead of overwriting.
- CI fails if any data file is ever tracked in this repo.

## Development

```bash
npm install
git clone https://github.com/<you>/expen-saur-data.git data   # optional: your real data, gitignored
npm run dev            # http://localhost:5173/expen-saur/ using data/ when present
npm test && npm run lint && npm run build
```

- `npm run data:sync` commits and pushes edits made locally in `data/`, after pulling remote changes.
- `npm run migrate:hisab-kitab -- --refs <hisab-kitab refs folder>` imports merchants (with aliases and mapped categories), places and people from the old hisab-kitab reference files into `data/`.
- `EXPENSAUR_DATA_DIR=/path` points the dev server and scripts at another data folder.

## Workflow

`main` is protected: no direct pushes. Changes go through a pull request with a description, and the `build` check (lint, tests, build) must pass before it can be merged. Merging to `main` deploys to GitHub Pages.

Stack: React 19, TypeScript, Vite, Tailwind CSS 4, shadcn-style UI on `@ui-sdk/react`, Recharts and Vitest.
