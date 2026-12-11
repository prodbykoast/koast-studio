import { useState, type FormEvent } from 'react'
import PageHeading from '../components/PageHeading.tsx'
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

const inputClass =
  'mt-2 block w-full border-0 border-b border-line bg-transparent px-0 py-3 text-base text-paper placeholder:text-mute/60 focus:border-paper focus:outline-none focus:ring-0 aria-[invalid=true]:border-red-400'

export default function Contact() {
  usePageTitle('contact')
  const { contact } = useContent()
  const SOCIALS = contact.socials.filter((s) => s.href)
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
      const first = Object.keys(errs)[0]
      document.getElementById(`contact-${first}`)?.focus()
      return
    }
    // No backend: the form is front-end only. If an admin set a contact email, hand the
    // message to the visitor's mail app addressed to it; otherwise behave as before.
    if (EMAIL_RE.test(contact.email)) {
      const subject = encodeURIComponent(`koast.studio inquiry from ${fields.name.trim()}`)
      const body = encodeURIComponent(`${fields.message.trim()}\n\n${fields.name.trim()}\n${fields.email.trim()}`)
      window.location.href = `mailto:${contact.email}?subject=${subject}&body=${body}`
    }
    setSent(true)
    setFields(EMPTY)
  }

  return (
    <section className="mx-auto max-w-7xl px-5 py-16 sm:px-8 sm:py-24 lg:px-12">
      <PageHeading title="Let's Work.">
        for collaborations, custom production, mixing, licensing, placements, or any other inquiries, please fill out the form below.
      </PageHeading>

      <div className="grid gap-16 md:grid-cols-12">
        <form noValidate onSubmit={onSubmit} className="space-y-8 md:col-span-7" aria-describedby="form-status">
          {(['name', 'email'] as const).map((key) => (
            <div key={key}>
              <label htmlFor={`contact-${key}`} className="text-xs tracking-[0.15em] text-mute lowercase">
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
                className={inputClass}
              />
              {errors[key] && (
                <p id={`contact-${key}-error`} className="mt-2 text-xs text-red-400">{errors[key]}</p>
              )}
            </div>
          ))}
          <div>
            <label htmlFor="contact-message" className="text-xs tracking-[0.15em] text-mute lowercase">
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
              className={`${inputClass} resize-y`}
            />
            {errors.message && (
              <p id="contact-message-error" className="mt-2 text-xs text-red-400">{errors.message}</p>
            )}
          </div>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <button
              type="submit"
              className="border border-paper px-10 py-3 text-sm tracking-[0.2em] lowercase transition-colors duration-300 hover:bg-paper hover:text-ink"
            >
              send
            </button>
            <p id="form-status" role="status" aria-live="polite" className="text-sm lowercase">
              {sent ? 'message sent. thank you, koast will be in touch.' : ''}
            </p>
          </div>
        </form>

        <aside className="md:col-span-4 md:col-start-9" aria-labelledby="socials-heading">
          <h2 id="socials-heading" className="text-xs tracking-[0.15em] text-mute lowercase">socials</h2>
          <ul className="mt-4 space-y-3 text-2xl font-light tracking-tight">
            {SOCIALS.map((s) => (
              <li key={s.label}>
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-underline">
                  {s.label} ↗
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  )
}
