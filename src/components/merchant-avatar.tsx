import * as React from "react"
import { cn } from "cn"
import { ArrowLeftRightIcon, PiggyBankIcon, StoreIcon, Undo2Icon } from "lucide-react"

import type { Lookup } from "@/lib/taxonomy"
import type { TypeKind } from "@/lib/types"

const SIZES = {
  xs: { box: "size-4.5 rounded-[5px]", imgPad: "p-0.5", text: "text-[9px]", glyph: "size-3" },
  sm: { box: "size-6 rounded-md", imgPad: "p-0.5", text: "text-[10px]", glyph: "size-3.5" },
  md: { box: "size-8 rounded-lg", imgPad: "p-1", text: "text-xs", glyph: "size-4" },
  lg: { box: "size-12 rounded-xl", imgPad: "p-1.5", text: "text-sm", glyph: "size-5" },
} as const

const MONOGRAM_TONES = [
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
  "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
] as const

function hashString(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function initialsOf(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return ""
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

export type MerchantAvatarProps = {
  merchantId?: string
  name?: string
  /** Explicit data URI override (e.g. live preview in merchant editor). */
  src?: string | null
  lookup?: Lookup
  size?: keyof typeof SIZES
  /** Used for non-merchant transaction rows so transfers/investments/refunds get a clear glyph. */
  kind?: TypeKind
  refund?: boolean
  className?: string
}

export function MerchantAvatar({ merchantId, name, src, lookup, size = "md", kind, refund, className }: MerchantAvatarProps) {
  const resolvedSrc = src !== undefined ? src : merchantId ? lookup?.merchantIcons.get(merchantId) : undefined
  const [brokenSrc, setBrokenSrc] = React.useState<string | null>(null)
  const broken = !!resolvedSrc && brokenSrc === resolvedSrc

  const spec = SIZES[size]
  const label = name ?? (merchantId ? lookup?.merchants.get(merchantId)?.name : undefined) ?? ""

  if (resolvedSrc && !broken) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-foreground/10 dark:bg-white/95 dark:ring-white/15",
          spec.box,
          spec.imgPad,
          className
        )}
      >
        <img src={resolvedSrc} alt="" loading="lazy" decoding="async" onError={() => setBrokenSrc(resolvedSrc)} className="h-full w-full object-contain" />
      </span>
    )
  }

  if (!merchantId) {
    if (kind === "transfer") {
      return (
        <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center bg-muted text-muted-foreground", spec.box, className)}>
          <ArrowLeftRightIcon className={spec.glyph} />
        </span>
      )
    }
    if (kind === "investment") {
      return (
        <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center bg-bonus/15 text-bonus", spec.box, className)}>
          <PiggyBankIcon className={spec.glyph} />
        </span>
      )
    }
    if (refund) {
      return (
        <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center bg-positive/15 text-positive", spec.box, className)}>
          <Undo2Icon className={spec.glyph} />
        </span>
      )
    }
  }

  const letters = initialsOf(label)
  if (!letters) {
    return (
      <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center bg-muted text-muted-foreground", spec.box, className)}>
        <StoreIcon className={spec.glyph} />
      </span>
    )
  }

  const tone = MONOGRAM_TONES[hashString(merchantId ?? label) % MONOGRAM_TONES.length]
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center font-semibold tracking-tight select-none", spec.box, spec.text, tone, className)}>
      {letters}
    </span>
  )
}

/**
 * Resizes an uploaded logo/favicon file in the browser into a compact square PNG data URI
 * suitable for storing in merchant-icons.json (uses FileReader data: URL so it stays CSP-safe).
 */
export async function resizeImageToDataUri(file: File, maxSize = 64): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read file")))
    reader.onerror = () => reject(new Error("Could not read file"))
    reader.readAsDataURL(file)
  })
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error("Could not decode image file"))
    el.src = dataUrl
  })
  const canvas = document.createElement("canvas")
  canvas.width = maxSize
  canvas.height = maxSize
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas is unavailable")
  const scale = Math.min(maxSize / Math.max(1, img.naturalWidth || maxSize), maxSize / Math.max(1, img.naturalHeight || maxSize))
  const w = Math.max(1, Math.round((img.naturalWidth || maxSize) * scale))
  const h = Math.max(1, Math.round((img.naturalHeight || maxSize) * scale))
  const x = Math.floor((maxSize - w) / 2)
  const y = Math.floor((maxSize - h) / 2)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(img, x, y, w, h)
  return canvas.toDataURL("image/png")
}
