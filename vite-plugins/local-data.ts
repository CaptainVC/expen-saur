import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname, resolve, sep } from "node:path"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { Plugin } from "vite"

const hash = (text: string) => createHash("sha1").update(text).digest("hex")

/** Resolves a client-supplied relative path inside dataDir, or null if it is unsafe. */
export function safeDataPath(dataDir: string, rel: string | null, kind: "file" | "dir"): string | null {
  if (!rel) return null
  const pattern = kind === "file" ? /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*\.json$/i : /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/i
  if (!pattern.test(rel)) return null
  const root = resolve(dataDir)
  const abs = resolve(root, rel)
  return abs.startsWith(root + sep) ? abs : null
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status
  res.setHeader("Content-Type", "application/json")
  res.setHeader("Cache-Control", "no-store")
  res.end(JSON.stringify(body))
}

const readBody = (req: IncomingMessage) =>
  new Promise<string>((ok, fail) => {
    let data = ""
    req.on("data", (c: Buffer) => (data += c.toString("utf8")))
    req.on("end", () => ok(data))
    req.on("error", fail)
  })

async function readIfExists(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8")
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null
    throw e
  }
}

/**
 * Dev-server-only API over the gitignored data folder, so `npm run dev` reads and writes your
 * real files without any token. Never part of the production build.
 */
export function localData(dataDir: string): Plugin {
  return {
    name: "expen-saur-local-data",
    apply: "serve",
    configureServer(server) {
      const prefix = `${server.config.base}__data/`
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost")
        if (!url.pathname.startsWith(prefix)) return next()
        const route = url.pathname.slice(prefix.length)
        try {
          if (route === "ping") return send(res, 200, { ok: true, dataDir })

          if (route === "list") {
            const dir = safeDataPath(dataDir, url.searchParams.get("dir"), "dir")
            if (!dir) return send(res, 400, { error: "bad dir" })
            try {
              const names = await readdir(dir)
              return send(res, 200, names.filter((n) => n.endsWith(".json")).sort())
            } catch (e) {
              if ((e as NodeJS.ErrnoException).code === "ENOENT") return send(res, 200, [])
              throw e
            }
          }

          if (route === "file") {
            const file = safeDataPath(dataDir, url.searchParams.get("path"), "file")
            if (!file) return send(res, 400, { error: "bad path" })
            const current = await readIfExists(file)
            if (req.method === "GET") {
              if (current === null) return send(res, 404, { error: "not found" })
              return send(res, 200, { data: JSON.parse(current), version: hash(current) })
            }
            if (req.method === "PUT") {
              const { data, version } = JSON.parse(await readBody(req)) as { data: unknown; version: string | null }
              if ((current === null ? null : hash(current)) !== version) return send(res, 409, { error: "conflict" })
              const text = JSON.stringify(data, null, 2) + "\n"
              await mkdir(dirname(file), { recursive: true })
              await writeFile(`${file}.tmp`, text)
              await rename(`${file}.tmp`, file)
              return send(res, 200, { version: hash(text) })
            }
          }
          send(res, 404, { error: "unknown route" })
        } catch (e) {
          send(res, 500, { error: e instanceof Error ? e.message : String(e) })
        }
      })
    },
  }
}
