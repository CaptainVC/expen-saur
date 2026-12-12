#!/usr/bin/env node
// Imports merchants, places, people and tags from a hisab-kitab refs folder into your data folder.
//
//   npm run migrate:hisab-kitab -- --refs <hisab-kitab refs folder> [--rules data/migration-rules.json] [--data data] [--dry-run]
//
// Existing merchants with the same name are kept; only new ones are added.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { convertMerchants, convertNamed } from "./lib/legacy-map.mjs"

const { values } = parseArgs({
  options: {
    refs: { type: "string" },
    rules: { type: "string" },
    data: { type: "string", default: process.env.EXPENSAUR_DATA_DIR ?? "data" },
    "dry-run": { type: "boolean", default: false },
  },
})

if (!values.refs) {
  console.error("Usage: npm run migrate:hisab-kitab -- --refs <hisab-kitab refs folder> [--rules <private rules json>] [--data data] [--dry-run]")
  process.exit(1)
}

const refs = resolve(values.refs)
const dataDir = resolve(values.data)
const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback)

const rules = values.rules ? readJson(resolve(values.rules), null) : undefined
if (values.rules && !rules) throw new Error(`Rules file not found: ${values.rules}`)
const merchants = convertMerchants(readJson(join(refs, "merchants.json"), {}), readJson(join(refs, "aliases.json"), {}), rules)

const merchantsFile = join(dataDir, "merchants.json")
const current = readJson(merchantsFile, { version: 1, merchants: [] })
const known = new Set(current.merchants.map((m) => m.name.toLowerCase()))
const added = merchants.filter((m) => !known.has(m.name.toLowerCase()))
const takenIds = new Set(current.merchants.map((m) => m.id))
for (const m of added) {
  let id = m.id
  for (let i = 2; takenIds.has(id); i++) id = `${m.id}-${i}`
  m.id = id
  takenIds.add(id)
}

const configFile = join(dataDir, "config.json")
const config = readJson(configFile, null)
const mergeNamed = (list = [], incoming) => {
  const names = new Set(list.map((x) => x.name.toLowerCase()))
  const ids = new Set(list.map((x) => x.id))
  return [...list, ...incoming.filter((x) => !names.has(x.name.toLowerCase()) && !ids.has(x.id))]
}

const uncategorized = added.filter((m) => !m.categoryId).map((m) => m.name)
console.log(`Merchants: ${merchants.length} converted, ${added.length} new (${current.merchants.length} already in ${merchantsFile})`)
if (uncategorized.length) console.log(`  without a default category: ${uncategorized.join(", ")}`)

if (values["dry-run"]) {
  console.log(JSON.stringify(added.slice(0, 10), null, 2), added.length > 10 ? `… and ${added.length - 10} more` : "")
  process.exit(0)
}

mkdirSync(dataDir, { recursive: true })
writeFileSync(merchantsFile, JSON.stringify({ ...current, merchants: [...current.merchants, ...added] }, null, 2) + "\n")

if (config) {
  config.locations = mergeNamed(config.locations, convertNamed(readJson(join(refs, "locations.json"), {})))
  config.people = mergeNamed(config.people, convertNamed(readJson(join(refs, "people.json"), {})))
  writeFileSync(configFile, JSON.stringify(config, null, 2) + "\n")
  console.log(`Config: ${config.locations.length} places, ${config.people.length} people`)
} else console.log(`No ${configFile} yet: initialize data in the app first to also import places and people.`)
