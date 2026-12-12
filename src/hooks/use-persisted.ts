import * as React from "react"

import type { RangeState } from "@/components/common"
import { isMonth, presetRange, RANGE_PRESETS, type RangePreset } from "@/lib/dates"

const PREFIX = "expen-saur:ui:"

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function writeStored<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export function usePersistedState<T>(key: string, initial: () => T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [state, setState] = React.useState<T>(() => readStored(key, initial()))
  React.useEffect(() => {
    writeStored(key, state)
  }, [key, state])
  return [state, setState]
}

const VALID_PRESETS = new Set<string>(RANGE_PRESETS.map((p) => p.value))

export function sanitizeRange(v: unknown, fallback: () => RangeState): RangeState {
  if (!v || typeof v !== "object") return fallback()
  const { preset, range } = v as Partial<RangeState>
  if (!preset || !VALID_PRESETS.has(preset)) return fallback()
  if (preset !== "custom") return { preset, range: presetRange(preset) }
  if (range && isMonth(range.from) && isMonth(range.to) && range.from <= range.to) {
    return { preset: "custom", range: { from: range.from, to: range.to } }
  }
  return fallback()
}

export function rangeFromParams(params: URLSearchParams): RangeState | null {
  const preset = params.get("preset") as RangePreset | null
  const from = params.get("from")
  const to = params.get("to")
  if (preset && VALID_PRESETS.has(preset) && preset !== "custom") {
    return { preset, range: presetRange(preset) }
  }
  if (from && to && isMonth(from) && isMonth(to) && from <= to) {
    return { preset: "custom", range: { from, to } }
  }
  return null
}

export function usePersistedRange(key: string, fallback: () => RangeState): [RangeState, React.Dispatch<React.SetStateAction<RangeState>>] {
  const [state, setState] = React.useState<RangeState>(() => sanitizeRange(readStored<unknown>(key, null), fallback))
  React.useEffect(() => {
    writeStored(key, state)
  }, [key, state])
  return [state, setState]
}
