/** PIN-based encryption of the GitHub token at rest (AES-GCM with a PBKDF2-derived key). */

export type EncryptedBlob = { salt: string; iv: string; data: string; iterations: number }

const ITERATIONS = 310_000

const toB64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function deriveKey(pin: string, salt: Uint8Array, iterations: number) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"])
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  )
}

export async function encryptString(plain: string, pin: string): Promise<EncryptedBlob> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(pin, salt, ITERATIONS)
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain))
  return { salt: toB64(salt), iv: toB64(iv), data: toB64(data), iterations: ITERATIONS }
}

/** Throws when the PIN is wrong (AES-GCM authentication fails). */
export async function decryptString(blob: EncryptedBlob, pin: string): Promise<string> {
  const key = await deriveKey(pin, fromB64(blob.salt), blob.iterations)
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(blob.iv) }, key, fromB64(blob.data))
  return new TextDecoder().decode(plain)
}
