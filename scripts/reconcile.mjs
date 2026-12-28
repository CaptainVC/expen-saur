#!/usr/bin/env node
// Thin launcher for the Python reconciliation CLI under scripts/reconcile/.
// Uses `uv run --project scripts/reconcile` when `uv` is available, falling back to `python3`.
import { spawnSync } from "node:child_process"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const projectDir = resolve(root, "scripts/reconcile")
const args = process.argv.slice(2)

const hasUv = spawnSync("uv", ["--version"], { stdio: "ignore" }).status === 0
const wantsGmail = args.includes("gmail") || args.includes("--gmail")
const uvArgs = ["run", "--project", projectDir, ...(wantsGmail ? ["--extra", "gmail"] : []), "python", "-m", "reconcile", ...args]

const result = hasUv
  ? spawnSync("uv", uvArgs, {
      cwd: root,
      stdio: "inherit",
    })
  : spawnSync("python3", ["-m", "reconcile", ...args], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: [projectDir, process.env.PYTHONPATH].filter(Boolean).join(":") },
      stdio: "inherit",
    })

process.exit(result.status ?? 1)
