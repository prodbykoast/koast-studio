import { useCallback, useEffect, useId, useState } from 'react'
import { ApiError, salesApi, type LicenseTemplate, type NewSale, type SaleDetail, type SaleSummary, type SalesConfig } from './api.ts'
import { Field, Group, Hint, labelClass, Pair, Problem, Select } from './ui.tsx'

// admin > sales: direct sales / beat delivery. Not a content section: no save bar. Server: functions/api/admin/sales.
// Docs: docs/direct-sales.md

const LICENSES = [
  { value: 'lease', label: 'lease' },
  { value: 'unlimited', label: 'unlimited' },
  { value: 'exclusive', label: 'exclusive' },
  { value: 'sync', label: 'sync' },
  { value: 'custom', label: 'custom' },
]
const METHODS = [
  { value: 'stripe', label: 'stripe (send a payment link)' },
  { value: 'apple_pay', label: 'apple pay (already paid)' },
  { value: 'zelle', label: 'zelle (already paid)' },
  { value: 'venmo', label: 'venmo (already paid)' },
  { value: 'other', label: 'other (already paid)' },
  { value: 'free', label: 'free' },
]
const STATUS: Record<string, string> = {
  draft: 'draft',
  awaiting_payment: 'awaiting payment',
  paid: 'paid',
  cancelled: 'cancelled',
  refunded: 'refunded',
  disputed: 'disputed',
}

const when = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d).toLowerCase()
}
const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(2)} gb` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} mb` : `${Math.max(1, Math.round(n / 1024))} kb`)
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? n

type View = { kind: 'list' } | { kind: 'new' } | { kind: 'sale'; id: string; flash?: string[] } | { kind: 'licenses' }

export default function Sales({ hidden, onExpired }: { hidden: boolean; onExpired: () => void }) {
  const [view, setView] = useState<View>({ kind: 'list' })
  const fail = useCallback((e: unknown, set: (m: string) => void) => {
    if (e instanceof ApiError && e.status === 401) return onExpired()
    set(e instanceof Error ? e.message : 'request failed')
  }, [onExpired])

  return (
    <section id="admin-sales" data-tab="sales" hidden={hidden} aria-labelledby="admin-sales-h" className="admin-section">
      <div className="mb-8 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-3">
        <h2 id="admin-sales-h" className="t-headline" tabIndex={-1}>
          sales.
        </h2>
        <div className="flex flex-wrap gap-2">
          {view.kind !== 'list' && (
            <button type="button" className="btn-line admin-mini" onClick={() => setView({ kind: 'list' })}>
              ← all sales
            </button>
          )}
          {view.kind !== 'new' && (
            <button type="button" className="btn-solid admin-mini" onClick={() => setView({ kind: 'new' })}>
              new sale
            </button>
          )}
          {view.kind !== 'licenses' && (
            <button type="button" className="btn-line admin-mini" onClick={() => setView({ kind: 'licenses' })}>
              licenses
            </button>
          )}
        </div>
      </div>
      {!hidden && view.kind === 'list' && <SalesList fail={fail} open={(id) => setView({ kind: 'sale', id })} />}
      {!hidden && view.kind === 'new' && <NewSaleForm fail={fail} created={(id, flash) => setView({ kind: 'sale', id, flash })} />}
      {!hidden && view.kind === 'sale' && <SaleView key={view.id} id={view.id} flash={view.flash} fail={fail} />}
      {!hidden && view.kind === 'licenses' && <Licenses fail={fail} />}
    </section>
  )
}

type Fail = (e: unknown, set: (m: string) => void) => void

/* ---- what still needs setting up ---- */

function Setup({ config }: { config: SalesConfig }) {
  const missing: string[] = []
  if (!config.bucket) missing.push('file storage (DELIVERIES_BUCKET binding)')
  if (!config.links) missing.push('download links (DELIVERY_LINK_SECRET, 32+ characters)')
  if (!config.email) missing.push('delivery email (RESEND_API_KEY): sales still work, share the link yourself')
  if (!config.stripe) missing.push('stripe payment links (STRIPE_SECRET_KEY)')
  if (config.stripe && !config.webhook) missing.push('stripe payment confirmation (STRIPE_WEBHOOK_SECRET)')
  if (!missing.length) return null
  return (
    <div className="panel mb-8 p-4 sm:p-5">
      <p className="t-label">not set up yet</p>
      <ul className="t-small mt-2 grid gap-1 text-mute">
        {missing.map((m) => (
          <li key={m}>· {m}</li>
        ))}
      </ul>
      <Hint>see docs/direct-sales.md. manual and free sales need file storage and download links; stripe also needs both stripe keys.</Hint>
    </div>
  )
}

/* ---- history + search ---- */

function SalesList({ fail, open }: { fail: Fail; open: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [data, setData] = useState<{ config: SalesConfig; sales: SaleSummary[] } | null>(null)
  const [err, setErr] = useState('')
  const id = useId()

  useEffect(() => {
    let live = true
    const t = window.setTimeout(
      () =>
        salesApi
          .list(q.trim())
          .then((d) => live && (setData(d), setErr('')))
          .catch((e) => live && fail(e, setErr)),
      q ? 250 : 0,
    )
    return () => {
      live = false
      window.clearTimeout(t)
    }
  }, [q, fail])

  return (
    <div>
      {data && <Setup config={data.config} />}
      <label htmlFor={id} className={labelClass}>
        search by customer
      </label>
      <input id={id} type="search" value={q} placeholder="name or email" autoComplete="off" spellCheck={false} onChange={(e) => setQ(e.target.value)} className="field" />
      {err && <Problem>{err}</Problem>}
      {!data && !err && <p className="mt-4 text-mute lowercase">loading sales…</p>}
      {data && data.sales.length === 0 && <p className="mt-6 text-mute lowercase">{q ? 'no sales match.' : 'no sales yet. hit new sale to make the first one.'}</p>}
      {data && data.sales.length > 0 && (
        <ul className="mt-6 border-t border-line" aria-label="sales">
          {data.sales.map((s) => (
            <li key={s.id} className="border-b border-line">
              <button type="button" className="grid w-full gap-1 py-4 text-left" onClick={() => open(s.id)} aria-label={`open sale ${s.order}, ${s.customer_name}, ${s.beat_title}`}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="font-bold text-bone">{s.customer_name}</span>
                  <span className="t-small text-dim tabular-nums">
                    {s.amount} · {STATUS[s.status] ?? s.status}
                    {s.access === 'revoked' ? ' · revoked' : ''}
                  </span>
                </span>
                <span className="t-small break-all text-mute">{s.customer_email}</span>
                <span className="t-small text-dim">
                  “{s.beat_title}” · {s.license_name.toLowerCase()} · {s.method_label.toLowerCase()} · {s.order} · {when(s.created_at)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/* ---- new sale ---- */

const EMPTY: NewSale = { customer_name: '', customer_email: '', beat_title: '', beat_ref: '', license_type: 'lease', amount: '', payment_method: 'stripe', custom_terms: '', notes: '' }

function NewSaleForm({ fail, created }: { fail: Fail; created: (id: string, flash: string[]) => void }) {
  const [v, setV] = useState<NewSale>(EMPTY)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k: keyof NewSale) => (x: string) => setV((o) => ({ ...o, [k]: x, ...(k === 'payment_method' && x === 'free' ? { amount: '0' } : {}) }))

  const submit = async () => {
    setBusy(true)
    setErr('')
    setFields({})
    try {
      const d = await salesApi.create(v)
      created(d.sale.id, d.warnings ?? [])
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        setErr('fix the fields marked below.')
        setFields(e.fields)
      } else fail(e, setErr)
      setBusy(false)
    }
  }

  const needsTerms = v.license_type === 'custom' || v.license_type === 'sync'
  return (
    <form
      className="grid gap-8"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) submit()
      }}
    >
      <Group title="customer">
        <Pair>
          <Field label="artist / customer name" value={v.customer_name} onChange={set('customer_name')} problem={fields.customer_name} />
          <Field label="email" type="email" inputMode="email" value={v.customer_email} onChange={set('customer_email')} problem={fields.customer_email} hint="the receipt and download link go here." />
        </Pair>
      </Group>
      <Group title="the beat">
        <Pair>
          <Field label="beat title" value={v.beat_title} onChange={set('beat_title')} problem={fields.beat_title} />
          <Field label="beatstars id (optional)" value={v.beat_ref} onChange={set('beat_ref')} problem={fields.beat_ref} hint="used to spot a second exclusive of the same beat. without it, the title is used." />
        </Pair>
      </Group>
      <Group title="license and payment">
        <Pair>
          <Select label="license" value={v.license_type} options={LICENSES} onChange={set('license_type')} hint="the license text is copied into this sale now. editing the template later doesn't change it." />
          <Select label="payment" value={v.payment_method} options={METHODS} onChange={set('payment_method')} />
        </Pair>
        <Pair>
          <Field label="amount (usd)" inputMode="decimal" value={v.amount} onChange={set('amount')} problem={fields.amount} placeholder="50" hint={v.payment_method === 'free' ? 'free sales are 0.' : undefined} />
          <div />
        </Pair>
        <Field
          label={needsTerms ? 'custom terms (required)' : 'custom terms (optional)'}
          textarea
          rows={5}
          value={v.custom_terms}
          onChange={set('custom_terms')}
          problem={fields.custom_terms}
          hint="shown word for word to the customer, under the license. if they conflict with the license, these win."
        />
        <Field label="private notes" textarea rows={3} value={v.notes} onChange={set('notes')} problem={fields.notes} hint="only you see these." />
      </Group>
      {err && <Problem>{err}</Problem>}
      <div>
        <button type="submit" className="btn-solid" disabled={busy}>
          {busy ? 'creating…' : 'create sale'}
        </button>
        <Hint>next: upload the files, then send the payment link or record the payment.</Hint>
      </div>
    </form>
  )
}

/* ---- one sale ---- */

function share(text: string, url: string) {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> }
  return nav.share ? nav.share({ text, url }).catch(() => undefined) : undefined
}

function LinkBox({ label, url, message }: { label: string; url: string; message: string }) {
  const [copied, setCopied] = useState(false)
  const id = useId()
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator
  const body = `${message} ${url}`
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} readOnly value={url} className="field select-all" onFocus={(e) => e.currentTarget.select()} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-line admin-mini"
          onClick={() =>
            navigator.clipboard
              ?.writeText(url)
              .then(() => (setCopied(true), window.setTimeout(() => setCopied(false), 1600)))
              .catch(() => undefined)
          }
        >
          {copied ? 'copied' : 'copy link'}
        </button>
        {canShare && (
          <button type="button" className="btn-line admin-mini" onClick={() => share(message, url)}>
            share…
          </button>
        )}
        <a className="btn-line admin-mini" href={`sms:?&body=${encodeURIComponent(body)}`}>
          text it (imessage)
        </a>
      </div>
      <Hint>message: {body}</Hint>
    </div>
  )
}

function SaleView({ id, flash, fail }: { id: string; flash?: string[]; fail: Fail }) {
  const [d, setD] = useState<SaleDetail | null>(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState<string[]>(flash ?? [])
  const [busy, setBusy] = useState('')
  const [method, setMethod] = useState('')
  const [ref, setRef] = useState('')
  const [notes, setNotes] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)

  const load = useCallback(() => {
    salesApi
      .get(id)
      .then((x) => (setD(x), setErr('')))
      .catch((e) => fail(e, setErr))
  }, [id, fail])
  useEffect(load, [load])

  const act = async (label: string, run: () => Promise<SaleDetail>, confirm?: string) => {
    if (confirm && !window.confirm(confirm)) return
    setBusy(label)
    setErr('')
    try {
      const x = await run()
      setD(x)
      const msgs: string[] = []
      if (x.email) msgs.push(x.email.sent ? `email sent to ${x.sale.customer_email}.` : `email not sent: ${x.email.error}`)
      setNote(msgs)
    } catch (e) {
      fail(e, setErr)
    } finally {
      setBusy('')
    }
  }

  if (!d) return err ? <Problem>{err}</Problem> : <p className="text-mute lowercase">loading sale…</p>
  const { sale, files, config } = d
  const ready = files.filter((f) => f.status === 'ready')
  const manual = method || (sale.payment_method === 'stripe' ? 'zelle' : sale.payment_method)
  const first = firstName(sale.customer_name)
  const open = sale.status === 'draft' || sale.status === 'awaiting_payment'

  return (
    <div className="grid gap-8">
      <Setup config={config} />
      <div>
        <p className="t-label">
          {sale.order} · {STATUS[sale.status] ?? sale.status}
          {sale.access === 'revoked' ? ' · access revoked' : ''}
        </p>
        <p className="t-title mt-3">
          {sale.customer_name} · “{sale.beat_title}”
        </p>
        <p className="t-small mt-1 text-mute">
          {sale.license_name.toLowerCase()} license (v{sale.license_version}) · {sale.amount} · {sale.method_label.toLowerCase()}
          {sale.payment_ref ? ` · ref ${sale.payment_ref}` : ''} · created {when(sale.created_at)}
          {sale.paid_at ? ` · paid ${when(sale.paid_at)}` : ''}
        </p>
      </div>

      {[...sale.warnings, ...note].map((w) => (
        <Problem key={w}>{w}</Problem>
      ))}
      {err && <Problem>{err}</Problem>}

      <Group title="files" hint="mp3, wav, zip (stems), jpg or png. up to 2 gb each. stored privately: only the customer's link can download them, and only after payment.">
        {files.length > 0 && (
          <ul className="border-t border-line">
            {files.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
                <span className="min-w-0">
                  <span className="block break-all text-bone">{f.filename}</span>
                  <span className="t-small text-dim">
                    {f.kind} · {mb(f.size)}
                    {f.status === 'uploading' ? ' · unfinished upload' : ''}
                    {f.downloads ? ` · downloaded ${f.downloads}×` : ''}
                  </span>
                </span>
                {(open || f.status === 'uploading') && (
                  <button
                    type="button"
                    className="btn-line admin-mini"
                    aria-label={`remove ${f.filename}`}
                    disabled={!!busy}
                    onClick={async () => {
                      if (!window.confirm(`remove ${f.filename}?`)) return
                      try {
                        await salesApi.deleteFile(sale.id, f.id)
                        load()
                      } catch (e) {
                        fail(e, setErr)
                      }
                    }}
                  >
                    remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {(open || sale.status === 'paid') && config.bucket && <Uploader saleId={sale.id} fail={fail} done={load} />}
        {sale.status === 'paid' && <Hint>files added after delivery show up on the customer's page right away. resend the email to let them know.</Hint>}
      </Group>

      {sale.status === 'draft' && (
        <Group title="get paid">
          {sale.payment_method === 'stripe' ? (
            <div className="grid gap-3">
              <button type="button" className="btn-solid justify-self-start" disabled={!!busy || !ready.length} onClick={() => act('stripe', () => salesApi.action(sale.id, 'stripe-link'))}>
                {busy === 'stripe' ? 'making link…' : `create stripe payment link · ${sale.amount}`}
              </button>
              <Hint>{ready.length ? 'one-time link. the files unlock and email themselves the moment stripe confirms the payment.' : 'upload the files first.'}</Hint>
            </div>
          ) : (
            <RecordPayment sale={sale} manual={manual} setMethod={setMethod} refValue={ref} setRef={setRef} busy={busy} ready={ready.length} act={act} />
          )}
        </Group>
      )}

      {sale.status === 'awaiting_payment' && (
        <Group title="waiting for payment" hint="the files stay locked until stripe confirms the payment. opening the link or its success page does not unlock anything.">
          {sale.payment_url && <LinkBox label="stripe payment link" url={sale.payment_url} message={`hey ${first}, here's the payment link for “${sale.beat_title}” (${sale.license_name.toLowerCase()}, ${sale.amount}). once it goes through, your files hit your email:`} />}
          <details className="panel p-4">
            <summary className="t-label cursor-pointer">paid another way instead?</summary>
            <div className="mt-4">
              <RecordPayment sale={sale} manual={manual} setMethod={setMethod} refValue={ref} setRef={setRef} busy={busy} ready={ready.length} act={act} note="the stripe link is switched off first, so they can't pay twice." />
            </div>
          </details>
        </Group>
      )}

      {sale.status === 'paid' && (
        <Group title="delivery">
          {sale.download_url ? (
            <LinkBox label="customer download link" url={sale.download_url} message={`hey ${first}, your files for “${sale.beat_title}” are ready:`} />
          ) : (
            <Hint>{sale.access === 'revoked' ? 'access is revoked. make a new link to open it again.' : 'no working link yet. make a new link.'}</Hint>
          )}
          <p className="t-small text-mute">
            {sale.email_count ? `emailed ${sale.email_count}× · last ${when(sale.email_sent_at)}` : 'not emailed yet'}
            {sale.email_error ? ` · last error: ${sale.email_error}` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-line admin-mini" disabled={!!busy || sale.access !== 'open'} onClick={() => act('resend', () => salesApi.action(sale.id, 'resend'))}>
              {busy === 'resend' ? 'sending…' : 'resend email'}
            </button>
            <button
              type="button"
              className="btn-line admin-mini"
              disabled={!!busy}
              onClick={() => act('new-link', () => salesApi.action(sale.id, 'new-link'), 'make a new link? the current link stops working right away.')}
            >
              new link
            </button>
            <button
              type="button"
              className="btn-line admin-mini"
              disabled={!!busy || sale.access !== 'open'}
              onClick={() => act('revoke', () => salesApi.action(sale.id, 'revoke'), 'revoke access? the customer can no longer download anything until you make a new link.')}
            >
              revoke access
            </button>
          </div>
          {sale.license_type === 'exclusive' && <Hint>exclusive: take this beat down from beatstars if you haven't.</Hint>}
        </Group>
      )}

      <Group title="customer and notes">
        <Pair>
          <Field label="customer email" type="email" inputMode="email" value={email ?? sale.customer_email} onChange={setEmail} hint="fix a typo, then resend." />
          <Field label="private notes" textarea rows={3} value={notes ?? sale.notes} onChange={setNotes} />
        </Pair>
        <button
          type="button"
          className="btn-line admin-mini justify-self-start"
          disabled={!!busy || (email === null && notes === null)}
          onClick={() =>
            act('save', async () => {
              const x = await salesApi.patch(sale.id, { ...(email !== null ? { customer_email: email } : {}), ...(notes !== null ? { notes } : {}) })
              setEmail(null)
              setNotes(null)
              return x
            })
          }
        >
          {busy === 'save' ? 'saving…' : 'save'}
        </button>
      </Group>

      <Group title="license" hint="the copy saved with this sale. this exact text is what the customer gets.">
        <details className="panel p-4">
          <summary className="t-label cursor-pointer">
            {sale.license_name.toLowerCase()} · v{sale.license_version}
          </summary>
          <pre className="t-small mt-4 font-sans break-words whitespace-pre-wrap text-bone">{sale.license_terms}</pre>
        </details>
        {sale.custom_terms.trim() && (
          <div>
            <p className={labelClass}>custom terms</p>
            <pre className="t-small mt-2 font-sans break-words whitespace-pre-wrap text-bone">{sale.custom_terms}</pre>
          </div>
        )}
      </Group>

      <Group title="timeline">
        <ol className="grid gap-2">
          {d.events.map((e, i) => (
            <li key={i} className="t-small grid gap-x-4 sm:grid-cols-[11rem_1fr]">
              <span className="text-dim tabular-nums">{when(e.at)}</span>
              <span className="text-mute">
                {e.type.replace(/_/g, ' ')}
                {e.detail ? `: ${e.detail}` : ''}
              </span>
            </li>
          ))}
        </ol>
      </Group>

      {sale.status !== 'cancelled' && sale.status !== 'refunded' && (
        <div className="border-t border-line pt-6">
          <button
            type="button"
            className="btn-line admin-mini"
            disabled={!!busy}
            onClick={() =>
              act(
                'cancel',
                () => salesApi.action(sale.id, 'cancel'),
                sale.status === 'paid'
                  ? 'cancel this paid sale? downloads stop right away. this does not refund anyone: refund stripe payments in stripe, manual ones yourself.'
                  : sale.status === 'awaiting_payment'
                    ? 'cancel this sale? the stripe link is switched off first.'
                    : 'cancel this draft?',
              )
            }
          >
            {busy === 'cancel' ? 'cancelling…' : 'cancel sale'}
          </button>
        </div>
      )}
    </div>
  )
}

function RecordPayment({
  sale,
  manual,
  setMethod,
  refValue,
  setRef,
  busy,
  ready,
  act,
  note,
}: {
  sale: SaleDetail['sale']
  manual: string
  setMethod: (v: string) => void
  refValue: string
  setRef: (v: string) => void
  busy: string
  ready: number
  act: (label: string, run: () => Promise<SaleDetail>, confirm?: string) => Promise<void>
  note?: string
}) {
  const free = sale.amount_cents === 0
  const options = free ? [{ value: 'free', label: 'free' }] : METHODS.filter((m) => m.value !== 'stripe' && m.value !== 'free').map((m) => ({ value: m.value, label: m.label.replace(' (already paid)', '') }))
  const method = free ? 'free' : manual === 'free' ? 'zelle' : manual
  return (
    <div className="grid gap-4">
      {!free && (
        <Pair>
          <Select label="paid with" value={method} options={options} onChange={setMethod} />
          <Field label="payment reference (optional)" value={refValue} onChange={setRef} hint="e.g. the zelle or venmo confirmation." />
        </Pair>
      )}
      <button
        type="button"
        className="btn-solid justify-self-start"
        disabled={!!busy || !ready}
        onClick={() =>
          act('pay', () => salesApi.action(sale.id, 'record-payment', { method, payment_ref: refValue }), free ? undefined : `confirm you received ${sale.amount} by ${method.replace('_', ' ')}? the files are released right away.`)
        }
      >
        {busy === 'pay' ? 'sending…' : free ? 'send free files' : `mark paid · ${sale.amount} · send files`}
      </button>
      <Hint>{ready ? (note ?? 'releases the files and emails the receipt, link and license.') : 'upload the files first.'}</Hint>
    </div>
  )
}

function Uploader({ saleId, fail, done }: { saleId: string; fail: Fail; done: () => void }) {
  const id = useId()
  const [prog, setProg] = useState<{ name: string; p: number } | null>(null)
  const [err, setErr] = useState('')
  const onFiles = async (input: HTMLInputElement) => {
    const list = [...(input.files ?? [])]
    input.value = ''
    setErr('')
    for (const f of list) {
      setProg({ name: f.name, p: 0 })
      try {
        await salesApi.upload(saleId, f, (p) => setProg({ name: f.name, p }))
      } catch (e) {
        fail(e, (m) => setErr(`${f.name}: ${m}`))
      }
    }
    setProg(null)
    done()
  }
  return (
    <div>
      <label htmlFor={id} className={`btn-line cursor-pointer ${prog ? 'pointer-events-none opacity-50' : ''}`}>
        {prog ? 'uploading…' : 'add files'}
      </label>
      <input id={id} type="file" multiple accept=".mp3,.wav,.zip,.jpg,.jpeg,.png,audio/mpeg,audio/wav,application/zip,image/jpeg,image/png" className="sr-only" disabled={!!prog} onChange={(e) => onFiles(e.currentTarget)} />
      {prog && (
        <div className="mt-3" role="status" aria-live="polite">
          <p className="t-small truncate text-mute">
            {prog.name} · {Math.round(prog.p * 100)}%
          </p>
          <div className="mt-2 h-1 w-full max-w-sm bg-line">
            <div className="h-1 bg-bone" style={{ width: `${Math.round(prog.p * 100)}%` }} />
          </div>
        </div>
      )}
      {err && <Problem>{err}</Problem>}
    </div>
  )
}

/* ---- license templates ---- */

function Licenses({ fail }: { fail: Fail }) {
  const [list, setList] = useState<LicenseTemplate[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    salesApi
      .licenses()
      .then((r) => setList(r.templates))
      .catch((e) => fail(e, setErr))
  }, [fail])
  if (!list) return err ? <Problem>{err}</Problem> : <p className="text-mute lowercase">loading licenses…</p>
  return (
    <div className="grid gap-8">
      <Hint>
        koast's own license wording, from the tiers on the site. placeholders: {'{{customer}} {{beat}} {{date}} {{amount}} {{order}}'}. saving makes a new version: past sales keep the exact text they were sold with. have a music lawyer read these before relying on them.
      </Hint>
      {list.map((t) => (
        <LicenseEditor key={t.type} t={t} fail={fail} saved={setList} />
      ))}
    </div>
  )
}

function LicenseEditor({ t, fail, saved }: { t: LicenseTemplate; fail: Fail; saved: (l: LicenseTemplate[]) => void }) {
  const [name, setName] = useState(t.name)
  const [body, setBody] = useState(t.body)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = name !== t.name || body !== t.body
  return (
    <Group title={t.type} hint={`v${t.version}${t.builtIn ? ' · built-in default' : ` · saved ${when(t.updated_at)}`}`}>
      <Field label="name" value={name} onChange={setName} />
      <Field label="license text" textarea rows={14} value={body} onChange={setBody} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn-line admin-mini"
          disabled={!dirty || busy}
          onClick={async () => {
            setBusy(true)
            setMsg('')
            try {
              const r = await salesApi.saveLicense(t.type, name, body)
              saved(r.templates)
              setMsg('saved. new sales use this version.')
            } catch (e) {
              fail(e, setMsg)
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'saving…' : `save ${t.type}`}
        </button>
        {msg && <span className="t-small text-mute lowercase">{msg}</span>}
      </div>
    </Group>
  )
}
