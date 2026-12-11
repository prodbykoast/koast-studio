import PageHeading from '../components/PageHeading.tsx'
import { BEATSTARS_URL } from '../links.ts'
import { usePageTitle } from '../usePageTitle.ts'

const TIERS = [
  {
    name: 'MP3 LEASE',
    description:
      'Perfect for artists recording demos or independent releases. Includes a high-quality MP3 with standard commercial rights.',
    features: [
      'MP3 File',
      '1 Music Video',
      'Up to 2,500 Sales',
      'Up to 100,000 Audio Streams',
      'Radio Broadcasting Allowed',
      'Live Performances Allowed',
      'Must Credit: Produced by Koast',
    ],
  },
  {
    name: 'WAV LEASE',
    description:
      'Ideal for artists releasing music on Spotify, Apple Music, YouTube, and other streaming platforms. Includes uncompressed WAV audio for professional mixing and mastering.',
    features: [
      'WAV + MP3 Files',
      '1 Music Video',
      'Up to 5,000 Sales',
      'Up to 500,000 Audio Streams',
      'Radio Broadcasting Allowed',
      'Live Performances Allowed',
      'Must Credit: Produced by Koast',
    ],
  },
  {
    name: 'UNLIMITED LEASE (+ STEMS)',
    description:
      'The complete licensing package for serious artists. Includes WAV, MP3, and Track Stems with unlimited streaming, sales, music videos, radio broadcasting, and live performances. Koast retains ownership of the instrumental.',
    features: [
      'WAV + MP3 + STEMS',
      'Unlimited Sales',
      'Unlimited Audio Streams',
      'Unlimited Music Videos',
      'Unlimited Radio Broadcasts',
      'Live Performances Allowed',
      'Must Credit: Produced by Koast',
    ],
  },
  {
    name: 'EXCLUSIVE',
    description:
      'The highest level of licensing available. Includes WAV, MP3, and Track Stems with exclusive commercial rights. After purchase, the beat is removed from BeatStars and is no longer available for lease.',
    features: [
      'WAV + MP3 + STEMS',
      'Exclusive Commercial License',
      'Unlimited Commercial Use',
      'Unlimited Distribution',
      'Unlimited Audio Streams',
      'Unlimited Music Videos',
      'Unlimited Radio Broadcasting',
      'Unlimited Live Performances',
      'Beat Removed from BeatStars',
    ],
  },
]

export default function Beats() {
  usePageTitle('beats')

  return (
    <>
      <section className="mx-auto max-w-7xl px-5 pt-16 sm:px-8 sm:pt-24 lg:px-12">
        <PageHeading title="beats." />
        <div className="border border-line bg-ink">
          <iframe
            src={BEATSTARS_URL}
            width="100%"
            height="800"
            title="koast beat store on beatstars"
            className="block w-full"
            loading="lazy"
          />
        </div>
        <div className="mt-6 flex justify-end">
          <a href={BEATSTARS_URL} target="_blank" rel="noopener noreferrer" className="link-underline text-sm lowercase">
            view full store ↗
          </a>
        </div>
      </section>

      <section aria-labelledby="licenses-heading" className="mx-auto max-w-7xl px-5 py-20 sm:px-8 sm:py-28 lg:px-12">
        <h2 id="licenses-heading" className="mb-10 text-3xl font-light tracking-tight lowercase sm:text-4xl">
          licenses.
        </h2>
        <ul className="grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
          {TIERS.map((tier, i) => (
            <li key={tier.name} className="flex flex-col bg-ink p-6 sm:p-8">
              <span className="text-xs text-mute tabular-nums">0{i + 1}</span>
              <h3 className="mt-3 text-xl font-medium tracking-tight lowercase">{tier.name}</h3>
              <p className="mt-4 text-sm leading-relaxed text-mute">{tier.description}</p>
              <ul className="mt-6 space-y-2 border-t border-line pt-6 text-sm">
                {tier.features.map((f) => (
                  <li key={f} className="flex gap-3">
                    <span aria-hidden="true" className="text-mute">·</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
