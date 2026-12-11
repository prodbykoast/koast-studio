import { STARTING_PRICE, type Beat } from './feed.ts'

export const money = (n: number) => `$${n.toFixed(2)}`
export const priceOf = (b: Beat) => money(b.price ?? STARTING_PRICE)

/** BeatStars titles read "NAME | Buy 2 Get 1 Free | Artist Type": lead with the name, keep the type. */
export function splitTitle(title: string) {
  const parts = title.split(/\s+\|\s+/)
  return { name: parts[0], sub: parts.length > 1 ? parts[parts.length - 1] : null }
}
