// License templates for direct sales. Koast's own wording, written from the tier facts on the site
// (src/content/defaults.ts > beats.tiers). Not BeatStars contract text. Edited in admin > sales > licenses
// (D1 license_templates); a missing row means the built-in default below. Each sale stores a copy of the
// filled-in text at creation, so editing a template never changes a past sale.
//
// Placeholders filled in when a sale is created: {{customer}} {{beat}} {{date}} {{amount}} {{order}}

export const LICENSE_TYPES = ['lease', 'unlimited', 'exclusive', 'sync', 'custom'] as const
export type LicenseType = (typeof LICENSE_TYPES)[number]
export const isLicenseType = (v: unknown): v is LicenseType => typeof v === 'string' && (LICENSE_TYPES as readonly string[]).includes(v)

export type Template = { type: LicenseType; name: string; body: string; version: number; updated_at: string | null; builtIn: boolean }

const COMMON_END = `Credit. Every release must credit the producer as: Produced by Koast.

Ownership. Koast keeps all rights, title and ownership in the instrumental (the composition and the sound recording of the beat). You own the new parts you add (your vocals and lyrics). This license is personal to you and cannot be resold, transferred or sublicensed.

Not allowed. Selling, giving away or re-licensing the instrumental on its own or as a beat; registering the instrumental on its own with a content-ID or fingerprinting service; claiming to have produced the instrumental.

If the custom terms below differ from this license, the custom terms win.`

export const DEFAULT_TEMPLATES: Record<LicenseType, { name: string; body: string }> = {
  lease: {
    name: 'Lease',
    body: `LEASE LICENSE (NON-EXCLUSIVE)

Order {{order}}, dated {{date}}.
Licensor: Koast. Licensee: {{customer}}.
Beat: "{{beat}}". Fee: {{amount}}.

Koast grants {{customer}} a non-exclusive license to record one new song over "{{beat}}" and release it commercially, within these limits:

- Files: the audio files delivered with this order.
- Up to 5,000 sales (downloads or physical copies).
- Up to 500,000 audio streams, across all platforms combined.
- 1 music video.
- Radio broadcasting allowed.
- Live performances allowed.

Non-exclusive means Koast can keep licensing "{{beat}}" to other artists. To go past these limits, upgrade to a higher license.

${COMMON_END}`,
  },
  unlimited: {
    name: 'Unlimited',
    body: `UNLIMITED LICENSE (NON-EXCLUSIVE, WITH STEMS)

Order {{order}}, dated {{date}}.
Licensor: Koast. Licensee: {{customer}}.
Beat: "{{beat}}". Fee: {{amount}}.

Koast grants {{customer}} a non-exclusive license to record one new song over "{{beat}}" and release it commercially, with:

- Files: WAV, MP3 and track stems, as delivered with this order.
- Unlimited sales.
- Unlimited audio streams.
- Unlimited music videos.
- Unlimited radio broadcasts.
- Live performances allowed.

Non-exclusive means Koast can keep licensing "{{beat}}" to other artists.

${COMMON_END}`,
  },
  exclusive: {
    name: 'Exclusive',
    body: `EXCLUSIVE LICENSE

Order {{order}}, dated {{date}}.
Licensor: Koast. Licensee: {{customer}}.
Beat: "{{beat}}". Fee: {{amount}}.

Koast grants {{customer}} the exclusive license to use "{{beat}}" for commercial releases, with:

- Files: WAV, MP3 and track stems, as delivered with this order.
- Unlimited commercial use and distribution.
- Unlimited audio streams, music videos and radio broadcasts.
- Unlimited live performances.

Exclusive means that from the date of this order Koast will not license "{{beat}}" to anyone else, and will take it down from sale (including BeatStars). Licenses Koast granted for "{{beat}}" before this date stay valid for their holders.

${COMMON_END}`,
  },
  sync: {
    name: 'Sync',
    body: `SYNC LICENSE

Order {{order}}, dated {{date}}.
Licensor: Koast. Licensee: {{customer}}.
Beat: "{{beat}}". Fee: {{amount}}.

Koast grants {{customer}} a non-exclusive license to synchronize "{{beat}}" with visual media, for the one project, media, territory and term described in the custom terms below. Any other use (another project, a new edit for a different campaign, a release of the music on its own) needs a new license.

- Files: the audio files delivered with this order.
- Credit, where credits are shown: Music by Koast.

${COMMON_END}`,
  },
  custom: {
    name: 'Custom',
    body: `CUSTOM LICENSE

Order {{order}}, dated {{date}}.
Licensor: Koast. Licensee: {{customer}}.
Beat: "{{beat}}". Fee: {{amount}}.

The rights granted for "{{beat}}" are exactly the custom terms below. Anything the custom terms do not grant stays with Koast.

${COMMON_END}`,
  },
}

export async function readTemplates(db: D1Database): Promise<Template[]> {
  const { results } = await db.prepare('SELECT type, name, body, version, updated_at FROM license_templates').all<{ type: string; name: string; body: string; version: number; updated_at: string }>()
  const saved = new Map((results ?? []).map((r) => [r.type, r]))
  return LICENSE_TYPES.map((type) => {
    const row = saved.get(type)
    return row
      ? { type, name: row.name, body: row.body, version: row.version, updated_at: row.updated_at, builtIn: false }
      : { type, name: DEFAULT_TEMPLATES[type].name, body: DEFAULT_TEMPLATES[type].body, version: 1, updated_at: null, builtIn: true }
  })
}

export async function readTemplate(db: D1Database, type: LicenseType): Promise<Template> {
  return (await readTemplates(db)).find((t) => t.type === type)!
}

export function fillTemplate(body: string, v: { customer: string; beat: string; date: string; amount: string; order: string }): string {
  // no amount to state (left blank, no label): the "Fee: {{amount}}." sentence goes, rather than an empty or invented fee
  if (!v.amount) body = body.replace(/[ \t]*Fee: \{\{amount\}\}\.?/g, '')
  return body.replace(/\{\{(customer|beat|date|amount|order)\}\}/g, (_, k: keyof typeof v) => v[k])
}

/**
 * Restate the fee sentence in a license copy: "Fee: <old>." -> "Fee: <new>.". With no old fee the sentence was left
 * out (fillTemplate), so it goes back in after the beat line ("Beat: "Title"."); with no new fee it is dropped.
 */
export function restateFee(text: string, before: string, after: string): string {
  if (before === after) return text
  if (before) {
    const old = new RegExp(`([ \t]*)Fee: ${before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\.`, 'g')
    return text.replace(old, (_m, lead: string) => (after ? `${lead}Fee: ${after}.` : ''))
  }
  if (!after) return text
  return text.replace(/^(Beat: "[^\n]*"\.)[ \t]*$/m, `$1 Fee: ${after}.`)
}
