// The landing page's social links, read the way the landing page reads them (src/pages/Home.tsx): the admin-saved
// content merged over the defaults, contact.socials with an address, in order, limited to the marks the site can draw
// (src/components/SocialIcons.tsx). Used by the download page and the delivery email footers.
import { mergeContent } from '../../src/content/merge'
import { MARKS } from '../../src/components/social-marks'
import { readAll } from './env'

export type SocialLink = { label: string; href: string }

export function landingSocials(overrides: unknown): SocialLink[] {
  return mergeContent(overrides)
    .contact.socials.filter((s) => s.href && MARKS[s.label.toLowerCase()])
    .map((s) => ({ label: s.label.toLowerCase(), href: s.href }))
}

/** From the database (admin edits), else the defaults. Never throws: a footer is never worth a failed page or email. */
export async function siteSocials(db: D1Database | undefined): Promise<SocialLink[]> {
  try {
    return landingSocials(db ? await readAll(db) : {})
  } catch {
    return landingSocials({})
  }
}
