import * as React from "react"

export const TABS = ["dashboard", "transactions", "budget", "merchants", "configuration"] as const
export type Tab = (typeof TABS)[number]

export type Route = { tab: Tab; sub: string; params: URLSearchParams }

/** Hash routes look like #/transactions/list?merchant=abc so links survive reloads and home-screen launches. */
export function parseHash(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?")
  const [tab, sub = ""] = path.split("/")
  return { tab: (TABS as readonly string[]).includes(tab) ? (tab as Tab) : "dashboard", sub, params: new URLSearchParams(query) }
}

export function routeHref(tab: Tab, sub = "", params?: Record<string, string | undefined>) {
  const q = new URLSearchParams(Object.entries(params ?? {}).filter((e): e is [string, string] => !!e[1])).toString()
  return `#/${tab}${sub ? `/${sub}` : ""}${q ? `?${q}` : ""}`
}

export function useRoute(): [Route, (tab: Tab, sub?: string, params?: Record<string, string | undefined>) => void] {
  const [route, setRoute] = React.useState(() => parseHash(window.location.hash))
  React.useEffect(() => {
    const onHash = () => setRoute(parseHash(window.location.hash))
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])
  const navigate = React.useCallback((tab: Tab, sub = "", params?: Record<string, string | undefined>) => {
    const href = routeHref(tab, sub, params)
    if (href !== window.location.hash) window.location.hash = href
    window.scrollTo({ top: 0 })
  }, [])
  return [route, navigate]
}

export const NavContext = React.createContext<(tab: Tab, sub?: string, params?: Record<string, string | undefined>) => void>(() => {})
export const useNavigate = () => React.useContext(NavContext)
