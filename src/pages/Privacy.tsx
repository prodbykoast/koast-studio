import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import PageHead from '../components/PageHead.tsx'
import { useContent } from '../content/ContentContext.tsx'
import { ID_FORMAT } from '../analytics.ts'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'

const out = (href: string, label: string) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="link-quiet">
    {label}
  </a>
)

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section data-reveal className="grid gap-3 border-t border-line pt-6 md:grid-cols-12 md:gap-8">
      <h2 className="t-label md:col-span-3">{title}</h2>
      <div className="space-y-3 text-mute md:col-span-7">{children}</div>
    </section>
  )
}

export default function Privacy() {
  usePageMeta(PAGES.privacy)
  const { settings } = useContent()
  const on = (key: keyof typeof ID_FORMAT) => ID_FORMAT[key].test(settings[key].trim())
  const tags = [on('ga4Id') && 'google analytics', on('googleAdsId') && 'google ads', on('metaPixelId') && 'meta pixel'].filter(Boolean) as string[]

  return (
    <div className="gutter page">
      <PageHead title="privacy.">what this site collects, and why.</PageHead>

      <div className="space-y-10 lowercase">
        <Block title="analytics & ads">
          <p>
            {tags.length
              ? `this site uses ${tags.join(', ')} to count visits and see what works: pages viewed, beats played, licenses added to cart and checkout clicks. these tools set cookies and get your ip address and browser details.`
              : 'no analytics or ad tags are running on this site right now.'}
          </p>
          <p>
            opt out any time: {out('https://tools.google.com/dlpage/gaoptout', 'google analytics opt-out')}, {out('https://adssettings.google.com', 'google ad settings')},{' '}
            {out('https://www.facebook.com/adpreferences', 'meta ad preferences')}. blocking cookies in your browser works too.
          </p>
        </Block>

        <Block title="buying beats">
          <p>the cart and checkout run on beatstars. payment and billing details go to them, never to this site. their privacy policy covers it.</p>
        </Block>

        <Block title="contact form">
          <p>your name, email and message go to koast's team so they can reply. a scrambled form of your ip address is kept to stop spam.</p>
        </Block>

        <Block title="on your device">
          <p>this site saves a few things in your browser: your beatstars cart id, a copy of the beat list so it loads fast, and any lyrics you write on a beat page. they stay on your device. clear your site data to remove them.</p>
        </Block>

        <Block title="embeds">
          <p>youtube and apple music players, and beat previews streamed from beatstars, load from those services. they may set their own cookies.</p>
        </Block>

        <Block title="questions">
          <p>
            ask through the{' '}
            <Link to="/contact" className="link-quiet">
              contact page
            </Link>
            . no data is sold.
          </p>
          <p className="text-dim">updated december 2026.</p>
        </Block>
      </div>
    </div>
  )
}
