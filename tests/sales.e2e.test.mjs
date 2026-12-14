// End-to-end tests for direct sales (admin > sales), the Stripe webhook and the customer download pages.
//
// Runs the real Pages Functions in the local Cloudflare runtime (`wrangler pages dev`) with local D1 + R2,
// against a throwaway state folder. Stripe and Resend are NOT called: STRIPE_API_BASE / RESEND_API_BASE point
// at a local mock (the server only honours localhost bases), and webhook events are signed here with a test
// secret exactly the way Stripe signs them. Nothing touches a real account, bucket or database.
//
// Needs a build first: npm run build && npm test   (or: npm run test:sales)
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'

const ROOT = new URL('..', import.meta.url).pathname
const PASSWORD = 'test-admin-password'
const LINK_SECRET = 'test-link-secret-' + 'x'.repeat(40)
const WEBHOOK_SECRET = 'whsec_test_' + 'y'.repeat(24)

/* ---------------- helpers ---------------- */

const freePort = () =>
  new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address()
      s.close(() => res(port))
    })
  })

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const tokenFor = (saleId, version, secret = LINK_SECRET) => b64url(createHmac('sha256', secret).update(`koast-delivery:${saleId}:${version}`).digest())
const sha = (buf) => createHash('sha256').update(buf).digest('hex')

function signed(event, secret = WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000)) {
  const raw = JSON.stringify(event)
  const v1 = createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')
  return { raw, header: `t=${t},v1=${v1}` }
}

// files with real magic bytes
const mp3 = (n = 4096) => Buffer.concat([Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00', 'latin1'), randomBytes(n)])
const wav = (n = 4096) => {
  const h = Buffer.alloc(12)
  h.write('RIFF', 0, 'latin1')
  h.writeUInt32LE(n + 4, 4)
  h.write('WAVE', 8, 'latin1')
  return Buffer.concat([h, randomBytes(n)])
}
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(512)])
const zip = (n) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), randomBytes(n - 4)])

/* ---------------- mock Stripe + Resend ---------------- */

const mock = { stripe: [], emails: [], failDeactivate: false, failEmail: false, links: 0 }

function startMock(port) {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const send = (status, data) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (req.url === '/emails' && req.method === 'POST') {
        if (mock.failEmail) return send(500, { message: 'mock failure' })
        mock.emails.push({ headers: req.headers, body: JSON.parse(body) })
        return send(200, { id: `email_${mock.emails.length}` })
      }
      if (req.url.startsWith('/v1/')) {
        const params = Object.fromEntries(new URLSearchParams(body))
        mock.stripe.push({ method: req.method, path: req.url, params, headers: req.headers })
        if (req.url === '/v1/prices') return send(200, { id: `price_${mock.stripe.length}` })
        if (req.url === '/v1/payment_links') {
          mock.links += 1
          return send(200, { id: `plink_test_${mock.links}`, url: `https://buy.stripe.com/test_${mock.links}` })
        }
        if (req.url.startsWith('/v1/payment_links/')) {
          if (mock.failDeactivate) return send(500, { error: { message: 'mock stripe down' } })
          return send(200, { id: req.url.split('/').pop(), active: false })
        }
      }
      send(404, { error: { message: 'mock: not found' } })
    })
  })
  return new Promise((res) => server.listen(port, '127.0.0.1', () => res(server)))
}

/* ---------------- local Cloudflare runtime ---------------- */

async function startSite({ port, state, bindings }) {
  const args = ['wrangler', 'pages', 'dev', 'dist', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', state]
  for (const [k, v] of Object.entries(bindings)) args.push('--binding', `${k}=${v}`)
  const child = spawn('npx', args, { cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let log = ''
  child.stdout.on('data', (d) => (log += d))
  child.stderr.on('data', (d) => (log += d))
  const base = `http://127.0.0.1:${port}`
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${base}/api/content`)
      if (r.status === 200) return { child, base, log: () => log }
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  stop(child)
  throw new Error(`wrangler pages dev did not start:\n${log.slice(-3000)}`)
}

/** Kill npx and everything it started (wrangler, workerd): it runs in its own process group. */
function stop(child) {
  if (!child) return
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
}

let site, mockServer, state, cookie, MOCK

const api = async (path, { method = 'GET', body, raw, headers = {}, auth = true } = {}) => {
  const h = { ...headers }
  if (auth && cookie) h.Cookie = cookie
  if (body !== undefined) h['Content-Type'] = 'application/json'
  const r = await fetch(site.base + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) })
  const type = r.headers.get('Content-Type') ?? ''
  const data = type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
  return { status: r.status, data, headers: r.headers }
}

async function upload(saleId, filename, buf) {
  const start = await api(`/api/admin/sales/${saleId}/files`, { method: 'POST', body: { filename, size: buf.length } })
  if (start.status !== 200) return start
  const { file, partSize, parts } = start.data
  const done = []
  for (let n = 1; n <= parts; n++) {
    const r = await api(`/api/admin/sales/${saleId}/files/${file.id}/parts/${n}`, { method: 'PUT', raw: buf.subarray((n - 1) * partSize, n * partSize), headers: { 'Content-Type': 'application/octet-stream' } })
    if (r.status !== 200) return r
    done.push({ partNumber: r.data.partNumber, etag: r.data.etag })
  }
  const c = await api(`/api/admin/sales/${saleId}/files/${file.id}/complete`, { method: 'POST', body: { parts: done } })
  return { ...c, file }
}

const newSale = (over = {}) =>
  api('/api/admin/sales', {
    method: 'POST',
    body: { customer_name: 'Test Artist', customer_email: 'artist@example.com', beat_title: 'Night Drive', beat_ref: '', license_type: 'lease', amount: '0', payment_method: 'free', custom_terms: '', notes: '', ...over },
  })

const webhook = (event, secret) => {
  const { raw, header } = signed(event, secret)
  return api('/api/stripe/webhook', { method: 'POST', raw, headers: { 'Stripe-Signature': header, 'Content-Type': 'application/json' }, auth: false })
}

const linkFrom = (email) => email.body.text.match(/download your files: (\S+)/)?.[1]
const emailsTo = (addr) => mock.emails.filter((e) => e.body.to[0] === addr)

/* ---------------- setup ---------------- */

before(async () => {
  assert.ok(existsSync(join(ROOT, 'dist', 'index.html')), 'run `npm run build` first')
  state = mkdtempSync(join(tmpdir(), 'koast-sales-e2e-'))
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'koast-studio-content', '--local', '--persist-to', state], {
    cwd: ROOT,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    stdio: 'pipe',
  })
  const mockPort = await freePort()
  MOCK = `http://127.0.0.1:${mockPort}`
  mockServer = await startMock(mockPort)
  site = await startSite({
    port: await freePort(),
    state,
    bindings: {
      ADMIN_PASSWORD: PASSWORD,
      DELIVERY_LINK_SECRET: LINK_SECRET,
      RESEND_API_KEY: 're_test_key',
      STRIPE_SECRET_KEY: 'rk_test_key',
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      STRIPE_API_BASE: MOCK,
      RESEND_API_BASE: MOCK,
    },
  })
  const login = await api('/api/admin/login', { method: 'POST', body: { password: PASSWORD }, auth: false })
  assert.equal(login.status, 200)
  cookie = login.headers.get('set-cookie').split(';')[0]
})

after(async () => {
  stop(site?.child)
  mockServer?.closeAllConnections()
  await new Promise((r) => (mockServer ? mockServer.close(() => r()) : r()))
  if (state) rmSync(state, { recursive: true, force: true })
})

/* ---------------- tests ---------------- */

describe('direct sales', () => {
  test('admin sales endpoints answer 401 without a login', async () => {
    for (const [path, method] of [
      ['/api/admin/sales', 'GET'],
      ['/api/admin/sales', 'POST'],
      ['/api/admin/sales/licenses', 'GET'],
      ['/api/admin/sales/s_000000000000000000000000/resend', 'POST'],
    ]) {
      const r = await api(path, { method, body: method === 'POST' ? {} : undefined, auth: false })
      assert.equal(r.status, 401, `${method} ${path}`)
    }
  })

  test('existing flows still work: public content, admin content, contact form email', async () => {
    assert.equal((await api('/api/content', { auth: false })).status, 200)
    assert.equal((await api('/api/admin/content')).status, 200)
    const before = mock.emails.length
    const c = await api('/api/contact', { method: 'POST', body: { name: 'Jo', email: 'jo@example.com', message: 'hello there' }, auth: false })
    assert.equal(c.status, 200)
    const sent = mock.emails.slice(before)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].body.from, 'koast.studio <contact@koast.studio>')
    assert.equal(sent[0].body.reply_to, 'jo@example.com')
  })

  let freeSale, freeLink
  test('manual / free sale end to end: draft, upload, record, one email, download page, files', async () => {
    const c = await newSale({ customer_name: 'Free Person', customer_email: 'free@example.com', beat_title: 'Free Beat' })
    assert.equal(c.status, 200)
    freeSale = c.data.sale
    assert.equal(freeSale.status, 'draft')
    assert.match(freeSale.license_terms, /Licensee: Free Person/)
    assert.match(freeSale.license_terms, /Fee: free/)

    // nothing to release yet
    const early = await api(`/api/admin/sales/${freeSale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(early.status, 409)

    const audio = mp3()
    assert.equal((await upload(freeSale.id, 'Free Beat.mp3', audio)).status, 200)
    assert.equal((await upload(freeSale.id, 'Free Beat.wav', wav())).status, 200)
    assert.equal((await upload(freeSale.id, 'cover.png', png())).status, 200)

    const n = emailsTo('free@example.com').length
    const paid = await api(`/api/admin/sales/${freeSale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(paid.status, 200)
    assert.equal(paid.data.sale.status, 'paid')
    assert.equal(paid.data.email.sent, true)
    const mails = emailsTo('free@example.com').slice(n)
    assert.equal(mails.length, 1)
    const m = mails[0]
    assert.equal(m.body.from, 'koast <deliveries@koast.studio>')
    assert.equal(m.body.reply_to, 'koastmgmt@gmail.com')
    assert.match(m.headers['idempotency-key'], new RegExp(`^koast-sale-${freeSale.id}-email-1$`))
    assert.ok(m.body.html.includes('download your files'))
    assert.ok(m.body.text.includes('1 year'))
    freeLink = linkFrom(m)
    assert.equal(freeLink, paid.data.sale.download_url)
    assert.equal(freeLink, `${site.base}/d/${tokenFor(freeSale.id, 1)}`)

    const page = await fetch(freeLink)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('cache-control'), 'private, no-store')
    assert.match(page.headers.get('x-robots-tag'), /noindex/)
    const html = await page.text()
    for (const s of ['Free Beat.mp3', 'Free Beat.wav', 'cover.png', 'LEASE LICENSE']) assert.ok(html.includes(s), s)

    const fileId = html.match(/href="\/d\/[^/]+\/(f_[0-9a-f]{24})"/)[1]
    const files = paid.data.files
    const mp3File = files.find((f) => f.filename === 'Free Beat.mp3')
    const dl = await fetch(`${freeLink}/${mp3File.id}`)
    assert.equal(dl.status, 200)
    assert.match(dl.headers.get('content-disposition'), /^attachment; filename="Free Beat\.mp3"/)
    assert.equal(sha(Buffer.from(await dl.arrayBuffer())), sha(audio))
    assert.ok(fileId)
  })

  test('paid files are never reachable under the public /media/* route', async () => {
    const { files } = (await api(`/api/admin/sales/${freeSale.id}`)).data
    assert.ok(files.every((f) => !('r2_key' in f)), 'storage keys are not exposed')
    for (const f of files) {
      for (const p of [`/media/sales/${freeSale.id}/${f.id}.mp3`, `/media/sales/${freeSale.id}/${f.id}.wav`, `/media/sales/${freeSale.id}/${f.id}.png`, `/media/${f.id}`]) {
        assert.equal((await fetch(site.base + p)).status, 404, p)
      }
    }
  })

  let stripeSale
  test('stripe-link sale: awaiting payment, one-use link, no email', async () => {
    const c = await newSale({ customer_name: 'Stripe Buyer', customer_email: 'buyer@example.com', beat_title: 'Gold Coast', license_type: 'exclusive', amount: '50', payment_method: 'stripe' })
    assert.equal(c.status, 200)
    stripeSale = c.data.sale
    assert.ok(c.data.warnings.some((w) => /beatstars/i.test(w)), 'exclusive reminder')
    assert.equal((await upload(stripeSale.id, 'Gold Coast stems.zip', zip(5000))).status, 200)

    const before = mock.stripe.length
    const r = await api(`/api/admin/sales/${stripeSale.id}/stripe-link`, { method: 'POST', body: {} })
    assert.equal(r.status, 200)
    assert.equal(r.data.sale.status, 'awaiting_payment')
    assert.equal(r.data.sale.download_url, null)
    assert.match(r.data.sale.payment_url, /^https:\/\/buy\.stripe\.com\/test_\d+\?prefilled_email=buyer%40example\.com$/)
    const calls = mock.stripe.slice(before)
    const price = calls.find((x) => x.path === '/v1/prices')
    const link = calls.find((x) => x.path === '/v1/payment_links')
    assert.equal(price.params.unit_amount, '5000')
    assert.equal(price.params.currency, 'usd')
    assert.equal(link.params['restrictions[completed_sessions][limit]'], '1')
    assert.equal(link.params['metadata[sale_id]'], stripeSale.id)
    assert.equal(link.headers['idempotency-key'], `koast-sale-${stripeSale.id}-link`)
    assert.equal(link.headers.authorization, 'Bearer rk_test_key')
    assert.equal(emailsTo('buyer@example.com').length, 0)
    stripeSale = r.data.sale
  })

  test('unpaid sale withholds files: 404 on the page and the file, no email', async () => {
    const files = (await api(`/api/admin/sales/${stripeSale.id}`)).data.files
    // even the exact link the sale WOULD get is dead before payment
    for (const v of [0, 1, 2]) {
      const t = tokenFor(stripeSale.id, v)
      assert.equal((await fetch(`${site.base}/d/${t}`)).status, 404)
      assert.equal((await fetch(`${site.base}/d/${t}/${files[0].id}`)).status, 404)
    }
    assert.equal((await fetch(`${site.base}/d/${'A'.repeat(43)}`)).status, 404)
    assert.equal((await api(`/api/admin/sales/${stripeSale.id}/resend`, { method: 'POST', body: {} })).status, 409)
    assert.equal(emailsTo('buyer@example.com').length, 0)
  })

  const session = (sale, over = {}) => ({
    id: `evt_${randomBytes(6).toString('hex')}`,
    type: 'checkout.session.completed',
    data: { object: { id: 'cs_test_1', object: 'checkout.session', payment_link: sale.stripe_link_id, payment_status: 'paid', amount_total: 5000, currency: 'usd', payment_intent: 'pi_test_1', metadata: {}, ...over } },
  })

  let paidEvent
  test('bad webhook signature is rejected with no state change', async () => {
    paidEvent = session(stripeSale)
    for (const r of [
      await webhook(paidEvent, 'whsec_wrong'),
      await api('/api/stripe/webhook', { method: 'POST', raw: JSON.stringify(paidEvent), headers: { 'Content-Type': 'application/json' }, auth: false }),
      await api('/api/stripe/webhook', { method: 'POST', raw: JSON.stringify(paidEvent), headers: { 'Stripe-Signature': signed(paidEvent, WEBHOOK_SECRET, Math.floor(Date.now() / 1000) - 3600).header }, auth: false }),
    ]) {
      assert.equal(r.status, 400)
    }
    const s = (await api(`/api/admin/sales/${stripeSale.id}`)).data.sale
    assert.equal(s.status, 'awaiting_payment')
    assert.equal(emailsTo('buyer@example.com').length, 0)
  })

  let stripeLink
  test('verified payment releases the files with exactly one email', async () => {
    const r = await webhook(paidEvent)
    assert.equal(r.status, 200)
    const d = (await api(`/api/admin/sales/${stripeSale.id}`)).data
    assert.equal(d.sale.status, 'paid')
    assert.equal(d.sale.payment_ref, 'pi_test_1')
    const mails = emailsTo('buyer@example.com')
    assert.equal(mails.length, 1)
    stripeLink = linkFrom(mails[0])
    assert.equal(stripeLink, d.sale.download_url)
    assert.equal((await fetch(stripeLink)).status, 200)
    assert.equal((await fetch(`${stripeLink}/${d.files[0].id}`)).status, 200)
  })

  test('duplicate webhook (same event, and a second paid event) never sends a second email', async () => {
    const again = await webhook(paidEvent)
    assert.equal(again.status, 200)
    assert.equal(again.data.duplicate, true)
    const second = await webhook({ ...session(stripeSale), type: 'checkout.session.async_payment_succeeded' })
    assert.equal(second.status, 200)
    assert.equal(emailsTo('buyer@example.com').length, 1)
  })

  test('resend keeps the same link; new link kills the old one; revoke stops downloads', async () => {
    const r = await api(`/api/admin/sales/${stripeSale.id}/resend`, { method: 'POST', body: {} })
    assert.equal(r.status, 200)
    const mails = emailsTo('buyer@example.com')
    assert.equal(mails.length, 2)
    assert.equal(linkFrom(mails[1]), stripeLink)
    assert.notEqual(mails[0].headers['idempotency-key'], mails[1].headers['idempotency-key'])
    assert.equal(r.data.sale.email_count, 2)

    const nl = await api(`/api/admin/sales/${stripeSale.id}/new-link`, { method: 'POST', body: {} })
    assert.equal(nl.status, 200)
    const fresh = nl.data.sale.download_url
    assert.notEqual(fresh, stripeLink)
    assert.equal((await fetch(stripeLink)).status, 404, 'old link is dead')
    assert.equal((await fetch(fresh)).status, 200)

    const rv = await api(`/api/admin/sales/${stripeSale.id}/revoke`, { method: 'POST', body: {} })
    assert.equal(rv.status, 200)
    assert.equal(rv.data.sale.access, 'revoked')
    assert.equal((await fetch(fresh)).status, 404)
    assert.equal((await fetch(`${fresh}/${nl.data.files[0].id}`)).status, 404)
    assert.equal((await api(`/api/admin/sales/${stripeSale.id}/resend`, { method: 'POST', body: {} })).status, 409)

    const back = await api(`/api/admin/sales/${stripeSale.id}/new-link`, { method: 'POST', body: {} })
    assert.equal((await fetch(back.data.sale.download_url)).status, 200)
    stripeLink = back.data.sale.download_url
  })

  test('a full refund in stripe cuts off access', async () => {
    const r = await webhook({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_test_1', refunded: true, amount_refunded: 5000 } } })
    assert.equal(r.status, 200)
    const s = (await api(`/api/admin/sales/${stripeSale.id}`)).data.sale
    assert.equal(s.status, 'refunded')
    assert.equal((await fetch(stripeLink)).status, 404)
  })

  test('a payment whose amount does not match is not released', async () => {
    const c = await newSale({ customer_name: 'Mismatch', customer_email: 'mismatch@example.com', beat_title: 'Odd', amount: '20', payment_method: 'stripe' })
    await upload(c.data.sale.id, 'odd.mp3', mp3())
    const s = (await api(`/api/admin/sales/${c.data.sale.id}/stripe-link`, { method: 'POST', body: {} })).data.sale
    assert.equal((await webhook(session(s, { amount_total: 100, payment_intent: 'pi_mismatch' }))).status, 200)
    const d = (await api(`/api/admin/sales/${s.id}`)).data
    assert.equal(d.sale.status, 'awaiting_payment')
    assert.ok(d.events.some((e) => e.type === 'payment_mismatch'))
    assert.equal(emailsTo('mismatch@example.com').length, 0)
  })

  test('cancel switches off the stripe link first (and refuses if stripe fails); a late payment is not released', async () => {
    const c = await newSale({ customer_name: 'Cancel Me', customer_email: 'cancel@example.com', beat_title: 'Gone', amount: '30', payment_method: 'stripe' })
    await upload(c.data.sale.id, 'gone.mp3', mp3())
    const s = (await api(`/api/admin/sales/${c.data.sale.id}/stripe-link`, { method: 'POST', body: {} })).data.sale

    mock.failDeactivate = true
    const fail = await api(`/api/admin/sales/${s.id}/cancel`, { method: 'POST', body: {} })
    assert.equal(fail.status, 502)
    assert.equal((await api(`/api/admin/sales/${s.id}`)).data.sale.status, 'awaiting_payment')
    mock.failDeactivate = false

    const before = mock.stripe.length
    const ok = await api(`/api/admin/sales/${s.id}/cancel`, { method: 'POST', body: {} })
    assert.equal(ok.status, 200)
    assert.equal(ok.data.sale.status, 'cancelled')
    const deact = mock.stripe.slice(before).find((x) => x.path === `/v1/payment_links/${s.stripe_link_id}`)
    assert.equal(deact.params.active, 'false')

    await webhook(session(s, { amount_total: 3000, payment_intent: 'pi_late' }))
    const d = (await api(`/api/admin/sales/${s.id}`)).data
    assert.equal(d.sale.status, 'cancelled')
    assert.ok(d.events.some((e) => e.type === 'paid_after_cancel'))
    assert.equal(emailsTo('cancel@example.com').length, 0)
  })

  test('history search by customer name and email', async () => {
    const byName = (await api('/api/admin/sales?q=stripe%20buy')).data.sales
    assert.deepEqual(byName.map((s) => s.customer_email), ['buyer@example.com'])
    const byEmail = (await api('/api/admin/sales?q=free%40example')).data.sales
    assert.deepEqual(byEmail.map((s) => s.customer_name), ['Free Person'])
    assert.equal((await api('/api/admin/sales?q=nobody-here')).data.sales.length, 0)
    assert.ok((await api('/api/admin/sales')).data.sales.length >= 4)
    // LIKE wildcards are literal
    assert.equal((await api('/api/admin/sales?q=%25')).data.sales.length, 0)
  })

  test('custom terms appear word for word in the email and on the download page', async () => {
    const custom = 'Term 1: 50/50 publishing split.\n  Term 2: credit as "Koast" & <Friends>.\n\nTerm 3: “smart quotes” stay.'
    const c = await newSale({ customer_name: 'Custom Client', customer_email: 'custom@example.com', beat_title: 'Bespoke', license_type: 'custom', amount: '250', payment_method: 'zelle', custom_terms: custom })
    assert.equal(c.status, 200)
    assert.equal(c.data.sale.custom_terms, custom)
    await upload(c.data.sale.id, 'bespoke.wav', wav())
    const p = await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', payment_ref: 'ZL-123' } })
    assert.equal(p.status, 200)
    assert.equal(p.data.sale.payment_ref, 'ZL-123')
    const [m] = emailsTo('custom@example.com')
    assert.ok(m.body.text.includes(custom), 'plain text has the exact terms')
    assert.ok(m.body.html.includes('Term 2: credit as &quot;Koast&quot; &amp; &lt;Friends&gt;.'), 'html has them escaped')
    const html = await (await fetch(p.data.sale.download_url)).text()
    assert.ok(html.includes('Term 1: 50/50 publishing split.\n  Term 2: credit as &quot;Koast&quot; &amp; &lt;Friends&gt;.\n\nTerm 3: “smart quotes” stay.'))
    // custom / sync need terms
    assert.equal((await newSale({ license_type: 'sync', amount: '100', payment_method: 'venmo' })).status, 422)
  })

  test('editing a license template never changes a past sale', async () => {
    const pastBefore = (await api(`/api/admin/sales/${freeSale.id}`)).data.sale
    const t = (await api('/api/admin/sales/licenses')).data.templates.find((x) => x.type === 'lease')
    assert.equal(t.version, 1)
    const save = await api('/api/admin/sales/licenses/lease', { method: 'PUT', body: { name: 'Lease', body: 'EDITED LEASE for {{customer}} on {{beat}}.' } })
    assert.equal(save.status, 200)
    const pastAfter = (await api(`/api/admin/sales/${freeSale.id}`)).data.sale
    assert.equal(pastAfter.license_terms, pastBefore.license_terms)
    assert.equal(pastAfter.license_version, 1)
    const html = await (await fetch(freeLink)).text()
    assert.ok(html.includes('LEASE LICENSE') && !html.includes('EDITED LEASE'))
    const fresh = await newSale({ customer_name: 'Later Person', customer_email: 'later@example.com', beat_title: 'Later' })
    assert.equal(fresh.data.sale.license_terms, 'EDITED LEASE for Later Person on Later.')
    assert.equal(fresh.data.sale.license_version, 2)
  })

  test('a second exclusive sale of the same beat is flagged', async () => {
    const a = await newSale({ customer_name: 'Excl One', customer_email: 'x1@example.com', beat_title: 'Twin', beat_ref: '777', license_type: 'exclusive', amount: '500', payment_method: 'apple_pay' })
    await upload(a.data.sale.id, 'twin.wav', wav())
    assert.equal((await api(`/api/admin/sales/${a.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'apple_pay' } })).status, 200)
    const b = await newSale({ customer_name: 'Excl Two', customer_email: 'x2@example.com', beat_title: 'Twin (different title)', beat_ref: '777', license_type: 'exclusive', amount: '500', payment_method: 'stripe' })
    assert.equal(b.status, 200)
    assert.ok(b.data.warnings.some((w) => /already has an exclusive/.test(w)))
    assert.ok(b.data.sale.warnings.some((w) => /another exclusive/.test(w)))
    const lease = await newSale({ customer_name: 'Lease After', customer_email: 'x3@example.com', beat_title: 'Twin', beat_ref: '777' })
    assert.ok(lease.data.warnings.some((w) => /sold as an exclusive/.test(w)))
  })

  test('uploads: wrong type, fake extension and oversize are rejected; multi-part upload is exact', async () => {
    const s = (await newSale({ customer_name: 'Uploader', customer_email: 'up@example.com', beat_title: 'Files' })).data.sale
    const exe = await api(`/api/admin/sales/${s.id}/files`, { method: 'POST', body: { filename: 'beat.exe', size: 100 } })
    assert.equal(exe.status, 415)
    const big = await api(`/api/admin/sales/${s.id}/files`, { method: 'POST', body: { filename: 'stems.zip', size: 2 * 1024 ** 3 + 1 } })
    assert.equal(big.status, 413)
    const fake = await upload(s.id, 'not-really.mp3', png())
    assert.equal(fake.status, 415)
    const fakeZip = await upload(s.id, 'stems.zip', mp3())
    assert.equal(fakeZip.status, 415)
    const files = (await api(`/api/admin/sales/${s.id}`)).data.files
    assert.equal(files.length, 0, 'rejected uploads leave nothing behind')

    const stems = zip(40 * 1024 * 1024) // 2 parts: 32 MB + 8 MB
    const ok = await upload(s.id, 'Files stems.zip', stems)
    assert.equal(ok.status, 200)
    const p = await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    const f = p.data.files.find((x) => x.filename === 'Files stems.zip')
    assert.equal(f.size, stems.length)
    const dl = await fetch(`${p.data.sale.download_url}/${f.id}`)
    assert.equal(sha(Buffer.from(await dl.arrayBuffer())), sha(stems))
    const part = await fetch(`${p.data.sale.download_url}/${f.id}`, { headers: { Range: 'bytes=100-199' } })
    assert.equal(part.status, 206)
    assert.equal(Buffer.from(await part.arrayBuffer()).equals(stems.subarray(100, 200)), true)
  })

  test('manual payment rules: stripe sales are not marked paid by hand without a method, free must be $0', async () => {
    assert.equal((await newSale({ amount: '10', payment_method: 'free' })).status, 422)
    assert.equal((await newSale({ amount: '0', payment_method: 'zelle' })).status, 422)
    assert.equal((await newSale({ amount: '0.20', payment_method: 'stripe' })).status, 422)
    const s = (await newSale({ customer_name: 'Rules', customer_email: 'rules@example.com', amount: '25', payment_method: 'venmo' })).data.sale
    await upload(s.id, 'r.mp3', mp3())
    assert.equal((await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'stripe' } })).status, 422)
    assert.equal((await api(`/api/admin/sales/${s.id}/stripe-link`, { method: 'POST', body: {} })).status, 409)
  })

  test('a failed email is recorded on the sale and can be resent', async () => {
    const s = (await newSale({ customer_name: 'Bounce', customer_email: 'bounce@example.com', beat_title: 'Retry' })).data.sale
    await upload(s.id, 'retry.mp3', mp3())
    mock.failEmail = true
    const p = await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    mock.failEmail = false
    assert.equal(p.status, 200)
    assert.equal(p.data.sale.status, 'paid')
    assert.equal(p.data.email.sent, false)
    assert.match(p.data.sale.email_error, /resend 500/)
    assert.equal(p.data.sale.email_count, 0)
    const r = await api(`/api/admin/sales/${s.id}/resend`, { method: 'POST', body: {} })
    assert.equal(r.data.sale.email_count, 1)
    assert.equal(r.data.sale.email_error, null)
  })

  test('admin login is rate limited after 5 wrong passwords', async () => {
    const tries = []
    for (let i = 0; i < 6; i++) tries.push((await api('/api/admin/login', { method: 'POST', body: { password: 'wrong' }, auth: false })).status)
    assert.deepEqual(tries, [401, 401, 401, 401, 401, 429])
    assert.equal((await api('/api/admin/login', { method: 'POST', body: { password: PASSWORD }, auth: false })).status, 429)
  })
})

describe('direct sales without secrets (not provisioned yet)', () => {
  let bare, bareState
  before(async () => {
    bareState = mkdtempSync(join(tmpdir(), 'koast-sales-bare-'))
    execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'koast-studio-content', '--local', '--persist-to', bareState], {
      cwd: ROOT,
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
      stdio: 'pipe',
    })
    bare = await startSite({ port: await freePort(), state: bareState, bindings: { ADMIN_PASSWORD: PASSWORD } })
  })
  after(() => {
    stop(bare?.child)
    if (bareState) rmSync(bareState, { recursive: true, force: true })
  })

  test('feature reports what is missing instead of crashing', async () => {
    const call = async (path, opts = {}) => {
      const h = { Cookie: opts.cookie ?? '' }
      if (opts.body) h['Content-Type'] = 'application/json'
      const r = await fetch(bare.base + path, { method: opts.method ?? 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      return { status: r.status, data: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : await r.text() }
    }
    // a valid admin session cookie, signed the same way functions/_lib/auth.ts does
    const payload = b64url(Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 600 })))
    const sig = b64url(createHmac('sha256', PASSWORD).update(payload).digest())
    const c = `koast_admin=${payload}.${sig}`

    const list = await call('/api/admin/sales', { cookie: c })
    assert.equal(list.status, 200)
    assert.equal(list.data.config.links, false)
    assert.equal(list.data.config.email, false)
    assert.equal(list.data.config.stripe, false)
    assert.equal(list.data.config.webhook, false)

    const s = await call('/api/admin/sales', { method: 'POST', cookie: c, body: { customer_name: 'No Keys', customer_email: 'nokeys@example.com', beat_title: 'Quiet', license_type: 'lease', amount: '40', payment_method: 'stripe' } })
    assert.equal(s.status, 200)
    const link = await call(`/api/admin/sales/${s.data.sale.id}/stripe-link`, { method: 'POST', cookie: c, body: {} })
    assert.equal(link.status, 503)
    assert.match(link.data.error, /STRIPE_SECRET_KEY/)
    const pay = await call(`/api/admin/sales/${s.data.sale.id}/record-payment`, { method: 'POST', cookie: c, body: { method: 'zelle' } })
    assert.equal(pay.status, 503)
    assert.match(pay.data.error, /DELIVERY_LINK_SECRET/)
    const hook = await call('/api/stripe/webhook', { method: 'POST', body: { id: 'evt_x' } })
    assert.equal(hook.status, 503)
    // the rest of the site is fine
    assert.equal((await call('/api/content')).status, 200)
    assert.equal((await call('/api/admin/content', { cookie: c })).status, 200)
  })
})
