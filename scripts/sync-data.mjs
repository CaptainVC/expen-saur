#!/usr/bin/env node
// Commits and pushes local edits in data/ (a clone of your private data repo), after pulling remote changes.
//
//   npm run data:sync            # pull --rebase, commit everything, push
//   npm run data:sync -- -m "msg"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { m: { type: "string" }, data: { type: "string", default: process.env.EXPENSAUR_DATA_DIR ?? "data" } } })
const dir = resolve(values.data)

if (!existsSync(join(dir, ".git"))) {
  console.error(`${dir} is not a git clone. Set it up once with:\n  git clone https://github.com/<you>/expen-saur-data.git data`)
  process.exit(1)
}

const git = (...args) => execFileSync("git", ["-C", dir, ...args], { stdio: ["ignore", "pipe", "inherit"] }).toString().trim()

if (git("status", "--porcelain")) {
  git("add", "-A")
  git("commit", "-m", values.m ?? `Local edits ${new Date().toISOString().slice(0, 16).replace("T", " ")}`)
}
git("pull", "--rebase", "--autostash")
git("push")
console.log(git("log", "-1", "--format=Synced at %h %s"))
