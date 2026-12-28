/// <reference types="vite/client" />
import type { Words } from './translator.ts'

/**
 * A language's words beyond the first ones lie in parts, `words/<part>.<language>.json`, found by their name, so that a new part
 * needs no line here (uk.ts, pl.ts, de.ts). A sentence belongs to one part only; a test counts.
 */
export const joined = (parts: Record<string, unknown>): Words => Object.assign({}, ...(Object.values(parts) as Words[]))
