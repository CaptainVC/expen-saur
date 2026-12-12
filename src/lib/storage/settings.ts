import type { BackendKind } from "./backend"
import type { EncryptedBlob } from "./crypto"
import type { GitHubTarget } from "./github"

const BACKEND_KEY = "expensaur.backend"
const GITHUB_KEY = "expensaur.github"

/** Only one of token / encryptedToken is stored. */
export type GitHubSettings = GitHubTarget & { token?: string; encryptedToken?: EncryptedBlob }

export function loadBackendChoice(): BackendKind | null {
  const v = localStorage.getItem(BACKEND_KEY)
  return v === "github" || v === "local" || v === "demo" ? v : null
}

export const saveBackendChoice = (kind: BackendKind) => localStorage.setItem(BACKEND_KEY, kind)

export function loadGitHubSettings(): GitHubSettings | null {
  try {
    const raw = localStorage.getItem(GITHUB_KEY)
    return raw ? (JSON.parse(raw) as GitHubSettings) : null
  } catch {
    return null
  }
}

export const saveGitHubSettings = (s: GitHubSettings) => localStorage.setItem(GITHUB_KEY, JSON.stringify(s))

export function clearGitHubSettings() {
  localStorage.removeItem(GITHUB_KEY)
  if (loadBackendChoice() === "github") localStorage.removeItem(BACKEND_KEY)
}

/** Repo the app suggests when connecting; overridable at build time via VITE_DATA_REPO=owner/repo. */
export function defaultGitHubTarget(): GitHubTarget {
  const [owner = "", repo = ""] = (import.meta.env.VITE_DATA_REPO ?? "").split("/")
  return { owner, repo, branch: "main" }
}
