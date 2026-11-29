import { z } from "zod"

export type HeartState = { count: number; hearted: boolean }

export const setHeartInputSchema = z.object({
  id: z.number().int().positive(),
  hearted: z.boolean(),
  shareToken: z.string().min(1).max(64).nullish(),
})

export type SetHeartInput = z.input<typeof setHeartInputSchema>

/**
 * Applies an explicit heart state on top of the current one. Setting the
 * state the viewer already has is a no-op, which keeps repeated clicks and
 * out-of-order optimistic updates consistent with the server.
 */
export function applyHeart(state: HeartState, hearted: boolean): HeartState {
  if (state.hearted === hearted) return state
  return {
    hearted,
    count: Math.max(0, state.count + (hearted ? 1 : -1)),
  }
}

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
})

export function formatHeartCount(count: number) {
  return compact.format(Math.max(0, count))
}

export function describeHearts(count: number) {
  return `${count} ${count === 1 ? "heart" : "hearts"}`
}
