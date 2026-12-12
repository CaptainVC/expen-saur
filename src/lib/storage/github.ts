import { AuthError, ConflictError, type StorageBackend, type Versioned } from "./backend"

export type GitHubTarget = { owner: string; repo: string; branch: string }

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

const API = "https://api.github.com"

/** Stores data files in a (private) GitHub repository through the REST contents API. */
export class GitHubBackend implements StorageBackend {
  readonly kind = "github"
  readonly description: string
  private readonly target: GitHubTarget
  private readonly token: string

  constructor(target: GitHubTarget, token: string) {
    this.target = target
    this.token = token
    this.description = `github.com/${target.owner}/${target.repo} (${target.branch})`
  }

  private url(path: string, withRef = true) {
    const { owner, repo, branch } = this.target
    const encoded = path.split("/").map(encodeURIComponent).join("/")
    return `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}${withRef ? `?ref=${encodeURIComponent(branch)}` : ""}`
  }

  private async request(url: string, init: RequestInit = {}, accept = "application/vnd.github+json") {
    const res = await fetch(url, {
      ...init,
      // GitHub sends max-age=60; a cached response would hand us a stale sha.
      cache: "no-store",
      headers: {
        Accept: accept,
        Authorization: `Bearer ${this.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
    })
    if (res.status === 401) throw new AuthError("GitHub rejected the token (expired or revoked). Add a new token in Configuration → Data & sync.")
    if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") throw new Error("GitHub API rate limit reached; try again in a few minutes.")
    if (res.status === 403) throw new AuthError("The token is not allowed to access this repository. It needs Contents: Read and write on the data repo.")
    return res
  }

  async read<T>(path: string): Promise<Versioned<T> | null> {
    const res = await this.request(this.url(path))
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`GitHub read failed (${res.status}) for ${path}`)
    const body = (await res.json()) as { sha: string; content?: string; encoding?: string; size: number }
    let text: string
    if (body.encoding === "base64" && body.content) text = base64ToUtf8(body.content)
    else {
      // Files over 1 MB come back without inline content; fetch them raw.
      const raw = await this.request(this.url(path), {}, "application/vnd.github.raw+json")
      if (!raw.ok) throw new Error(`GitHub read failed (${raw.status}) for ${path}`)
      text = await raw.text()
    }
    return { data: JSON.parse(text) as T, version: body.sha }
  }

  async write<T>(path: string, data: T, version: string | null, message: string): Promise<string> {
    const res = await this.request(this.url(path, false), {
      method: "PUT",
      body: JSON.stringify({
        message,
        content: utf8ToBase64(JSON.stringify(data, null, 2) + "\n"),
        branch: this.target.branch,
        ...(version ? { sha: version } : {}),
      }),
    })
    if (res.status === 409 || res.status === 422) throw new ConflictError()
    if (!res.ok) throw new Error(`GitHub write failed (${res.status}) for ${path}`)
    const body = (await res.json()) as { content: { sha: string } }
    return body.content.sha
  }

  async list(dir: string): Promise<string[]> {
    const res = await this.request(this.url(dir))
    if (res.status === 404) return []
    if (!res.ok) throw new Error(`GitHub list failed (${res.status}) for ${dir}`)
    const body = (await res.json()) as { name: string; type: string }[]
    return Array.isArray(body) ? body.filter((e) => e.type === "file" && e.name.endsWith(".json")).map((e) => e.name) : []
  }

  /** Confirms the repo is reachable with this token and reports whether it is private. */
  async checkAccess(): Promise<{ private: boolean }> {
    const { owner, repo } = this.target
    const res = await this.request(`${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`)
    if (res.status === 404) throw new AuthError(`Repository ${owner}/${repo} not found, or the token has no access to it.`)
    if (!res.ok) throw new Error(`GitHub check failed (${res.status})`)
    const body = (await res.json()) as { private: boolean }
    return { private: body.private }
  }
}
