import { useState, type FormEvent } from 'react'
import PageHead from '../components/PageHead.tsx'
import { CONTACT_EMAIL } from '../content/defaults.ts'
import { useContent } from '../content/ContentContext.tsx'
import { usePageTitle } from '../usePageTitle.ts'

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
  usePageTitle('contact')
  const { contact } = useContent()
  const SOCIALS = contact.socials.filter((s) => s.href)
  // Public contact address (Cory's call): always management, never overridden.
  const TO = CONTACT_EMAIL
  const [fields, setFields] = useState<Fields>(EMPTY)
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({})
  const [sent, setSent] = useState(false)

  const update = (key: keyof Fields) => (e: { target: { value: string } }) => {
    setFields((f) => ({ ...f, [key]: e.target.value }))
    if (errors[key]) setErrors((er) => ({ ...er, [key]: undefined }))
    if (sent) setSent(false)
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const errs = validate(fields)
    setErrors(errs)
    if (Object.keys(errs).length) {
      document.getElementById(`contact-${Object.keys(errs)[0]}`)?.focus()
      return
    }
    // No mail backend: hand the message to the visitor's mail app, addressed to management.
    const subject = encodeURIComponent(`koast.studio inquiry from ${fields.name.trim()}`)
    const body = encodeURIComponent(`${fields.message.trim()}\n\n${fields.name.trim()}\n${fields.email.trim()}`)
    window.location.href = `mailto:${TO}?subject=${subject}&body=${body}`
    setSent(true)
    setFields(EMPTY)
  }

  const label = 'block text-[11px] font-semibold tracking-[0.14em] uppercase text-mute'

  return (
    <div className="gutter page">
      <PageHead title="Let's Work.">
        for collaborations, custom production, mixing, licensing, placements, or any other inquiries, fill out the form below.
      </PageHead>

      <div className="grid gap-16 md:grid-cols-12 md:gap-8">
        <form data-reveal noValidate onSubmit={onSubmit} className="space-y-6 md:col-span-7" aria-describedby="form-status">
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
                className="field"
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
              className="field resize-y"
            />
            {errors.message && (
              <p id="contact-message-error" className="t-small mt-2 text-bone">
                {errors.message}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-5 pt-2 sm:flex-row sm:items-center">
            <button type="submit" className="btn-solid w-full sm:w-auto sm:min-w-40">
              send
            </button>
            <p id="form-status" role="status" aria-live="polite" className="text-bone lowercase">
              {sent ? 'message sent.' : ''}
            </p>
          </div>
        </form>

        <aside data-reveal className="border-t border-line pt-10 md:col-span-4 md:col-start-9 md:border-t-0 md:pt-0" aria-labelledby="socials-heading">
          <h2 id="email-heading" className="t-label">
            email
          </h2>
          <p className="t-title mt-4 break-all lowercase">
            <a href={`mailto:${TO}`} className="link-quiet" aria-describedby="email-heading">
              {TO}
            </a>
          </p>
          <h2 id="socials-heading" className="t-label mt-12">
            socials
          </h2>
          <ul className="t-title mt-4 space-y-3">
            {SOCIALS.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-quiet">
                  {s.label} ↗
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  )
}
