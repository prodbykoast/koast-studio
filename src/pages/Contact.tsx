import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ScrollTrigger } from '../motion/gsap.ts'
import PageHead from '../components/PageHead.tsx'
import { useContent } from '../content/ContentContext.tsx'
import { usePageMeta } from '../usePageMeta.ts'
import { PAGES } from '../seo.ts'
import SocialIcons from '../components/SocialIcons.tsx'

type Fields = { name: string; email: string; message: string }
const EMPTY: Fields = { name: '', email: '', message: '' }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validate(f: Fields) {
  const errors: Partial<Record<keyof Fields, string>> = {}
  if (!f.name.trim()) errors.name = 'name is required.'
  if (!f.email.trim()) errors.email = 'email is required.'
  else if (!EMAIL_RE.test(f.email.trim())) errors.email = 'enter a valid email.'
  if (!f.message.trim()) errors.message = 'message is required.'
  return errors
}

export default function Contact() {
  usePageMeta(PAGES.contact)
  const { contact } = useContent()
  const SOCIALS = contact.socials.filter((s) => s.href)
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({})
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [failMsg, setFailMsg] = useState('')
  const honeypot = useRef<HTMLInputElement>(null)
  const doneRef = useRef<HTMLDivElement>(null)

  // the form and the sent state differ in height: re-measure the scroll reveals below them
  useEffect(() => {
    const id = requestAnimationFrame(() => ScrollTrigger.refresh())
    return () => cancelAnimationFrame(id)
  }, [state === 'sent'])

  const update = (key: keyof Fields) => (e: { target: { value: string } }) => {
    setFields((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined }))
    if (state === 'error') setState('idle')
  }

  // Sent from the site itself (POST /api/contact): never the visitor's mail app, and the
  // destination address never reaches the browser.
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (state === 'sending') return
    const errs = validate(fields)
    setErrors(errs)
    if (Object.keys(errs).length) {
      document.getElementById(`contact-${Object.keys(errs)[0]}`)?.focus()
      return
    }
    setState('sending')
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: fields.name.trim(), email: fields.email.trim(), message: fields.message.trim(), company: honeypot.current?.value ?? '' }),
      })
      const data = (await res.json().catch(() => ({}))) as { fields?: Partial<Record<keyof Fields, string>> }
      if (res.ok) {
        setState('sent')
        setFields(EMPTY)
        requestAnimationFrame(() => doneRef.current?.focus())
        return
      }
      if (res.status === 422 && data.fields) {
        setErrors(data.fields)
        setState('idle')
        return
      }
      setFailMsg(res.status === 429 ? "that's a lot of messages. try again in a few minutes." : "couldn't send it right now. try again in a minute, or reach out on socials.")
      setState('error')
    } catch {
      setFailMsg("couldn't send it right now. check your connection and try again.")
      setState('error')
    }
  }

  const label = 't-label block'

  return (
    <div className="gutter page">
      <PageHead title="Let's Work." selectable>
        for collaborations, custom production, mixing, licensing, placements, or any other inquiries, fill out the form below.
      </PageHead>

      <div className="grid gap-14 border-t border-line pt-8 md:grid-cols-12 md:gap-8 md:pt-12">
        <div data-reveal className="md:col-span-7">
          {state === 'sent' ? (
            <div ref={doneRef} tabIndex={-1} role="status" aria-live="polite" className="contact-sent outline-none">
              <p className="t-title lowercase">message sent.</p>
              <p className="mt-3 text-mute lowercase">thanks for reaching out. koast's team will get back to you.</p>
              <button type="button" onClick={() => setState('idle')} className="btn-line mt-8">
                send another
              </button>
            </div>
          ) : (
          <form noValidate onSubmit={onSubmit} className="space-y-8" aria-describedby="form-status" aria-busy={state === 'sending'}>
            {/* honeypot: hidden from people (and screen readers); bots fill it in */}
            <div aria-hidden="true" className="contact-hp">
              <label htmlFor="contact-company">company</label>
              <input ref={honeypot} id="contact-company" name="company" type="text" tabIndex={-1} autoComplete="off" />
            </div>
            {(['name', 'email'] as const).map((key) => (
              <div key={key}>
                <label htmlFor={`contact-${key}`} className={label}>
                  {key}
                </label>
                <input
                  id={`contact-${key}`}
                  name={key}
                  type={key === 'email' ? 'email' : 'text'}
                  autoComplete={key === 'email' ? 'email' : 'name'}
                  required
                  value={fields[key]}
                  onChange={update(key)}
                  aria-invalid={!!errors[key]}
                  aria-describedby={errors[key] ? `contact-${key}-error` : undefined}
                  className="field field-line"
                />
                {errors[key] && (
                  <p id={`contact-${key}-error`} className="t-small mt-2 text-bone">
                    {errors[key]}
                  </p>
                )}
              </div>
            ))}
            <div>
              <label htmlFor="contact-message" className={label}>
                message
              </label>
              <textarea
                id="contact-message"
                name="message"
                rows={6}
                required
                value={fields.message}
                onChange={update('message')}
                aria-invalid={!!errors.message}
                aria-describedby={errors.message ? 'contact-message-error' : undefined}
                className="field field-line resize-y"
              />
              {errors.message && (
                <p id="contact-message-error" className="t-small mt-2 text-bone">
                  {errors.message}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-center">
              <button type="submit" className="btn-solid w-full sm:w-auto sm:min-w-40" data-added={state === 'sending' || undefined}>
                {state === 'sending' ? 'sending…' : 'send'}
              </button>
              <p id="form-status" role="status" aria-live="polite" className="text-bone lowercase">
                {state === 'error' ? failMsg : ''}
              </p>
            </div>
          </form>
          )}
        </div>

        <aside data-reveal className="md:col-span-4 md:col-start-9" aria-label="other ways to reach koast">
          <h2 className="t-label">socials</h2>
          <SocialIcons socials={SOCIALS} className="-ml-3 mt-3" />
        </aside>
      </div>
    </div>
  )
}
