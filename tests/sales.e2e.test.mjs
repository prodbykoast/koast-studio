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
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { after, before, describe, test } from 'node:test'

const norm = (x) => x.replace(/\s+/g, ' ').trim()
// the license copy as the documents print it: the stored copy minus its all-caps title line (shown as the heading) and
// the "Order … / Licensor … / Beat …" facts paragraph (shown as the details rows). Every word after those is checked.
const licBody = (t) => {
  const paras = t.replace(/\r\n/g, '\n').split(/\n\s*\n/)
  if (paras.length && /[A-Z]/.test(paras[0]) && !/[a-z]/.test(paras[0]) && !paras[0].includes('\n')) paras.shift()
  if (paras.length && /^Order \S+, dated /.test(paras[0])) paras.shift()
  return paras.join('\n\n')
}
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
        if (req.url === '/v1/products') return send(200, { id: `prod_${mock.stripe.length}` })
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

async function upload(saleId, filename, buf, to = {}) {
  const start = await api(`/api/admin/sales/${saleId}/files`, { method: 'POST', body: { filename, size: buf.length, ...to } })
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

/** Run SQL against the local D1 the site is using (to fake a sale made before a migration). */
const d1 = (sql) =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'koast-studio-content', '--local', '--persist-to', state, '--command', sql], {
    cwd: ROOT,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    stdio: 'pipe',
  })

/** Run a query against the local D1 and return its rows. */
const d1json = (sql) => {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'koast-studio-content', '--local', '--persist-to', state, '--json', '--command', sql], {
    cwd: ROOT,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    stdio: 'pipe',
  }).toString()
  return JSON.parse(out.slice(out.indexOf('[')))[0].results
}

const fetchText = async (url) => {
  const r = await fetch(url)
  return { status: r.status, headers: r.headers, text: await r.text() }
}

// the delivery email never mentions the license: no wording (either spelling), no tier names, no terms
const LICENSE_WORDS = /licen[cs]e|licensor|licensee|\bterms?\b|\blease\b|\bunlimited\b|\bexclusive\b/i
const noLicenseMail = (email) => {
  const { subject, html, text } = email.body
  const shown = html.replace(/<style[\s\S]*?<\/style>/g, ' ')
  for (const [k, v] of [['subject', subject], ['html', shown], ['text', text]]) assert.ok(!LICENSE_WORDS.test(v), `email ${k} mentions "${v.match(LICENSE_WORDS)?.[0]}"`)
}
const linkFrom = (email) => {
  noLicenseMail(email)
  const href = email.body.html.match(/<a class="btn" href="([^"]+)"/)?.[1]
  const url = email.body.text.match(/^Download your files: (\S+)$/m)?.[1]
  assert.equal(href, url, 'the button and the plain-text link agree')
  return url
}
const emailsTo = (addr) => mock.emails.filter((e) => e.body.to[0] === addr)
// the landing page's socials (src/content/defaults.ts, as Home renders them); checked against the live Home page below
const LANDING_SOCIALS = [
  { label: 'instagram', href: 'https://www.instagram.com/koast' },
  { label: 'tiktok', href: 'https://www.tiktok.com/@prodbykoast' },
  { label: 'youtube', href: 'https://www.youtube.com/@prodbykoast' },
]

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

    // no files yet: sending is allowed, but only once the admin confirms a license-only send
    const early = await api(`/api/admin/sales/${freeSale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(early.status, 409)
    assert.equal(early.data.code, 'no_files')
    assert.match(early.data.error, /license only\. send anyway\?/)
    assert.equal((await api(`/api/admin/sales/${freeSale.id}`)).data.sale.status, 'draft', 'nothing changed')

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
    assert.equal(m.body.subject, 'Your files are ready')
    assert.ok(m.body.html.includes('your files are ready to download.') && m.body.html.includes('alt="Download your files"'))
    assert.ok(m.body.text.includes('1 year'))
    freeLink = linkFrom(m)
    assert.equal(freeLink, paid.data.sale.download_url)
    assert.equal(freeLink, `${site.base}/d/${tokenFor(freeSale.id, 1)}`)

    const page = await fetch(freeLink)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('cache-control'), 'private, no-store')
    assert.match(page.headers.get('x-robots-tag'), /noindex/)
    const html = await page.text()
    for (const s of ['Free Beat.mp3', 'Free Beat.wav', 'Lease · non-exclusive']) assert.ok(html.includes(s), s)
    // the png is the beat's cover: shown, never listed or downloadable
    assert.ok(!html.includes('cover.png'), 'artwork is not in the file list')
    assert.match(html, /<span class="cover"><img src="\/cover\/f_[0-9a-f]{24}\/[A-Za-z0-9_-]{43}"/)
    assert.equal((await fetch(`${freeLink}/${paid.data.files.find((f) => f.filename === 'cover.png').id}`)).status, 404, 'artwork download refused')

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
    const product = calls.find((x) => x.path === '/v1/products')
    const price = calls.find((x) => x.path === '/v1/prices')
    const link = calls.find((x) => x.path === '/v1/payment_links')
    // the product the customer sees: beat + license, no order number; the order lives in metadata only
    assert.equal(product.params.name, 'Gold Coast · Exclusive license')
    assert.ok(!Object.entries(product.params).some(([k, v]) => !k.startsWith('metadata[') && /KST-|\bKS?-/.test(v)), 'no order number outside metadata')
    assert.equal(product.params['metadata[sale_id]'], stripeSale.id)
    assert.equal(product.params['metadata[order]'], stripeSale.order)
    assert.equal(product.headers['idempotency-key'], `koast-sale-${stripeSale.id}-product`)
    // no image unless the beat's cover is already public on the site (the catalog); delivered artwork never goes to Stripe
    assert.ok(!Object.values(product.params).some((v) => /\/cover\/|\/d\/|\/api\/admin\//.test(v)), 'no private file address')
    assert.ok(/^prod_\d+$/.test(price.params.product) && !('product_data[name]' in price.params))
    assert.equal(price.params['metadata[sale_id]'], stripeSale.id)
    assert.equal(price.params['metadata[order]'], stripeSale.order)
    assert.equal(link.params['metadata[order]'], stripeSale.order)
    assert.equal(link.params['payment_intent_data[metadata][sale_id]'], stripeSale.id)
    assert.equal(link.params['payment_intent_data[metadata][order]'], stripeSale.order)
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

  test('shared stripe account: MAKE WAVS and untagged events are acked 200 and ignored with no side effects', async () => {
    const c = await newSale({ customer_name: 'Shared Account', customer_email: 'shared@example.com', beat_title: 'Shared Beat', amount: '40', payment_method: 'stripe' })
    await upload(c.data.sale.id, 'shared.mp3', mp3())
    const before = mock.stripe.length
    const sale = (await api(`/api/admin/sales/${c.data.sale.id}/stripe-link`, { method: 'POST', body: {} })).data.sale
    // everything Koast creates carries the Koast tag next to sale_id / order
    const made = mock.stripe.slice(before)
    for (const path of ['/v1/products', '/v1/prices', '/v1/payment_links']) {
      const p = made.find((x) => x.path === path).params
      assert.equal(p['metadata[app]'], 'koast', path)
      assert.equal(p['metadata[sale_id]'], sale.id, path)
    }
    assert.equal(made.find((x) => x.path === '/v1/payment_links').params['payment_intent_data[metadata][app]'], 'koast')

    const snapshot = async () => {
      const d = (await api(`/api/admin/sales/${sale.id}`)).data
      return { status: d.sale.status, events: d.events.length, emails: mock.emails.length, sales: d1json('SELECT COUNT(*) AS n FROM sales')[0].n, ev: d1json('SELECT COUNT(*) AS n FROM sale_events')[0].n }
    }
    const start = await snapshot()
    const ev = (type, object) => ({ id: `evt_${randomBytes(6).toString('hex')}`, type, data: { object } })
    const paidSession = (over) => ({ id: 'cs_mw_1', object: 'checkout.session', payment_status: 'paid', amount_total: 4000, currency: 'usd', payment_intent: 'pi_mw_1', ...over })
    const foreign = [
      // a MAKE WAVS purchase (its own link and metadata)
      ['makewavs purchase', ev('checkout.session.completed', paidSession({ payment_link: 'plink_makewavs_1', metadata: { app: 'makewavs', order_id: 'MW-1001' } })), 'ignored: foreign app makewavs'],
      // MAKE WAVS metadata that even names this Koast sale's link and id: still not Koast's
      ['makewavs naming koast', ev('checkout.session.async_payment_succeeded', paidSession({ payment_link: sale.stripe_link_id, metadata: { source: 'MAKE WAVS', sale_id: sale.id } })), 'ignored: foreign app make wavs'],
      // no Koast identifiers at all
      ['untagged session', ev('checkout.session.completed', paidSession({ payment_link: null, metadata: {} })), 'ignored: no koast sale (payment link / sale_id)'],
      // a Koast sale id on someone else's payment link
      ['other link', ev('checkout.session.completed', paidSession({ payment_link: 'plink_other_9', metadata: { sale_id: sale.id } })), "ignored: payment link is not this sale's"],
      ['makewavs refund', ev('charge.refunded', { id: 'ch_mw', payment_intent: 'pi_mw_1', refunded: true, amount_refunded: 4000, metadata: { app: 'makewavs' } }), 'ignored: foreign app makewavs'],
      ['untagged refund', ev('charge.refunded', { id: 'ch_x', payment_intent: 'pi_unknown', refunded: true, amount_refunded: 100, metadata: {} }), 'ignored: no koast sale (payment intent)'],
      ['untagged dispute', ev('charge.dispute.created', { id: 'dp_x', payment_intent: 'pi_unknown', status: 'needs_response', metadata: {} }), 'ignored: no koast sale (payment intent)'],
      ['other type', ev('customer.created', { id: 'cus_1', metadata: {} }), 'ignored: event type not handled'],
    ]
    for (const [label, event, outcome] of foreign) {
      const r = await webhook(event)
      assert.equal(r.status, 200, label)
      assert.deepEqual(r.data, { received: true, ignored: true }, label)
      assert.equal(d1json(`SELECT outcome FROM stripe_events WHERE id = '${event.id}'`)[0].outcome, outcome, label)
      // a retry of the same delivery is a plain duplicate
      assert.equal((await webhook(event)).data.duplicate, true, label)
    }
    assert.deepEqual(await snapshot(), start, 'no sale, event or email changed')

    // the same sale's own (legacy: sale_id / order only, no app tag, no payment link on the session) event still processes
    const legacy = ev('checkout.session.completed', { id: 'cs_koast_legacy', object: 'checkout.session', payment_status: 'paid', amount_total: 4000, currency: 'usd', payment_intent: 'pi_shared_1', metadata: { sale_id: sale.id, order: sale.order } })
    const ok = await webhook(legacy)
    assert.deepEqual(ok.data, { received: true })
    assert.equal(d1json(`SELECT outcome FROM stripe_events WHERE id = '${legacy.id}'`)[0].outcome, null)
    const d = (await api(`/api/admin/sales/${sale.id}`)).data
    assert.equal(d.sale.status, 'paid')
    assert.equal(emailsTo('shared@example.com').length, 1)

    // refunds and disputes carry no checkout metadata: they still find the Koast sale by its stored payment intent
    assert.equal((await webhook(ev('charge.refunded', { id: 'ch_s1', payment_intent: 'pi_shared_1', refunded: false, amount_refunded: 500, metadata: {} }))).data.ignored, undefined)
    assert.ok((await api(`/api/admin/sales/${sale.id}`)).data.events.some((e) => e.type === 'partial_refund'))
    await webhook(ev('charge.dispute.created', { id: 'dp_s1', payment_intent: 'pi_shared_1', status: 'needs_response', metadata: {} }))
    assert.equal((await api(`/api/admin/sales/${sale.id}`)).data.sale.status, 'disputed')
    await webhook(ev('charge.dispute.closed', { id: 'dp_s1', payment_intent: 'pi_shared_1', status: 'won', metadata: {} }))
    assert.equal((await api(`/api/admin/sales/${sale.id}`)).data.sale.status, 'paid')
    // a MAKE WAVS dispute on its own payment changes nothing here
    await webhook(ev('charge.dispute.created', { id: 'dp_mw', payment_intent: 'pi_mw_1', status: 'needs_response', metadata: { app: 'makewavs' } }))
    assert.equal((await api(`/api/admin/sales/${sale.id}`)).data.sale.status, 'paid')
    assert.equal(emailsTo('shared@example.com').length, 1)
  })

  test('a tagged koast session (sale_id, order, app: koast on its payment link) releases the files', async () => {
    const c = await newSale({ customer_name: 'Tagged Buyer', customer_email: 'tagged@example.com', beat_title: 'Tagged Beat', amount: '25', payment_method: 'stripe' })
    await upload(c.data.sale.id, 'tagged.mp3', mp3())
    const sale = (await api(`/api/admin/sales/${c.data.sale.id}/stripe-link`, { method: 'POST', body: {} })).data.sale
    const r = await webhook(session(sale, { id: 'cs_tagged', amount_total: 2500, payment_intent: 'pi_tagged_1', metadata: { sale_id: sale.id, order: sale.order, app: 'koast' } }))
    assert.deepEqual(r.data, { received: true })
    assert.equal((await api(`/api/admin/sales/${sale.id}`)).data.sale.status, 'paid')
    assert.equal(emailsTo('tagged@example.com').length, 1)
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

  test('custom terms appear word for word on the download page, never in the email', async () => {
    const custom = 'Term 1: 50/50 publishing split.\n  Term 2: credit as "Koast" & <Friends>.\n\nTerm 3: “smart quotes” stay.'
    const c = await newSale({ customer_name: 'Custom Client', customer_email: 'custom@example.com', beat_title: 'Bespoke', license_type: 'custom', amount: '250', payment_method: 'zelle', custom_terms: custom })
    assert.equal(c.status, 200)
    assert.equal(c.data.sale.custom_terms, custom)
    await upload(c.data.sale.id, 'bespoke.wav', wav())
    const p = await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', payment_ref: 'ZL-123' } })
    assert.equal(p.status, 200)
    assert.equal(p.data.sale.payment_ref, 'ZL-123')
    const [m] = emailsTo('custom@example.com')
    assert.ok(!m.body.text.includes('50/50 publishing') && !m.body.html.includes('50/50 publishing'), 'the email carries no terms')
    linkFrom(m)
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
    assert.ok(html.includes('<p class="lic-sum">Lease · non-exclusive</p>') && html.includes('Koast grants Free Person') && !html.includes('EDITED LEASE'))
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
    assert.equal((await newSale({ amount: '0.20', payment_method: 'stripe' })).status, 422)
    assert.equal((await newSale({ amount: '-5', payment_method: 'zelle' })).data.fields.amount, "the amount can't be negative.")
    assert.equal((await newSale({ amount: 'ten', payment_method: 'zelle' })).status, 422)
    const s = (await newSale({ customer_name: 'Rules', customer_email: 'rules@example.com', amount: '25', payment_method: 'venmo' })).data.sale
    await upload(s.id, 'r.mp3', mp3())
    assert.equal((await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'stripe' } })).status, 422)
    assert.equal((await api(`/api/admin/sales/${s.id}/stripe-link`, { method: 'POST', body: {} })).status, 409)
  })

  test('amount is optional; $0 is allowed; an Other label stands in for the amount everywhere, never "free"', async () => {
    // paid = record the payment (with an mp3, so no license-only confirm) and collect what the customer sees
    const deliver = async (body, record) => {
      const c = await newSale({ customer_name: body.customer_name, customer_email: body.customer_email, beat_title: body.beat_title ?? 'Amount Beat', license_type: 'unlimited', ...body }) // (the lease template is edited earlier in this run)
      assert.equal(c.status, 200, JSON.stringify(c.data))
      await upload(c.data.sale.id, 'a.mp3', mp3())
      const p = await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: record })
      assert.equal(p.status, 200, JSON.stringify(p.data))
      const [m] = emailsTo(body.customer_email)
      const url = linkFrom(m)
      const page = (await fetchText(url)).text
      const txt = (await fetchText(`${url}/license.txt`)).text
      const pdf = Buffer.from(await (await fetch(`${url}/license.pdf`)).arrayBuffer()).toString('latin1')
      const listed = (await api(`/api/admin/sales?q=${encodeURIComponent(body.customer_email)}`)).data.sales[0]
      return { created: c.data, paid: p.data, m, html: m.body.html, text: m.body.text, page, txt, pdf, listed }
    }
    const noFree = (r, where) => {
      for (const [k, v] of [['email', r.text], ['page', r.page.replace(/<[^>]+>/g, ' ')], ['txt', r.txt.split('\n').slice(0, 8).join('\n')]]) {
        assert.ok(!/\bfree\b/i.test(v.replace(/royalty[- ]free/gi, '')), `${where}: ${k} never says free`)
      }
    }

    // blank, no label: the amount line is left out (no "$0", no "free", no "Fee:" sentence)
    const blank = await deliver({ customer_name: 'Blank Amt', customer_email: 'blankamt@example.com', amount: '', payment_method: 'zelle' }, { method: 'zelle' })
    assert.equal(blank.created.sale.amount_omitted, true)
    assert.equal(blank.created.sale.paid_text, null)
    assert.ok(!/Fee:/.test(blank.created.items[0].license_terms), 'no fee sentence in the license copy')
    assert.ok(!blank.text.includes('Paid:') && !blank.html.includes('>Paid<'), 'no Paid row in the email')
    assert.ok(!/\$0/.test(blank.html + blank.text + blank.page + blank.txt), 'never shown as $0')
    assert.ok(!/^(Paid|Fee)\b/m.test(blank.txt) && !blank.pdf.includes('(Paid') && !blank.pdf.includes('(FEE)'), 'no fee row in the license files')
    assert.equal(blank.listed.paid_text, null)
    noFree(blank, 'blank')

    // explicit $0, no label: shows $0 with its method, never "free"
    const zero = await deliver({ customer_name: 'Zero Amt', customer_email: 'zeroamt@example.com', amount: '0', payment_method: 'venmo' }, { method: 'venmo' })
    assert.equal(zero.created.sale.amount_omitted, false)
    assert.equal(zero.created.sale.paid_text, '$0.00 · Venmo')
    assert.match(zero.created.items[0].license_terms, /Fee: \$0\.00\./)
    assert.ok(zero.text.includes('subtotal: $0.00\npaid with: Venmo\ntotal paid: $0.00') && zero.page.includes('$0.00 · Venmo') && /^Fee: \$0\.00$/m.test(zero.txt))
    noFree(zero, 'zero')

    // $0 + Other "Forearm Tattoo": the label everywhere, no $0, no free
    const tat = await deliver({ customer_name: 'Ink Person', customer_email: 'ink@example.com', amount: '0', payment_method: 'other', payment_label: 'Forearm Tattoo' }, { method: 'other' })
    assert.equal(tat.created.sale.paid_text, 'Forearm Tattoo')
    assert.match(tat.created.items[0].license_terms, /Fee: Forearm Tattoo\./)
    assert.ok(tat.text.includes('PAYMENT\npaid with: Forearm Tattoo\n') && tat.html.includes('Forearm Tattoo'))
    assert.ok(tat.page.includes('<p class="meta-line">Forearm Tattoo</p>'))
    assert.ok(/^Fee: Forearm Tattoo$/m.test(tat.txt) && tat.pdf.includes('(FEE)') && tat.pdf.includes('(Forearm Tattoo)'))
    assert.equal(tat.listed.paid_text, 'Forearm Tattoo')
    assert.ok(!/\$0/.test(tat.html + tat.text + tat.page + tat.txt), 'the label replaces $0')
    noFree(tat, 'tattoo')

    // blank + label: same as $0 + label
    const blankLabel = await deliver({ customer_name: 'Trade Person', customer_email: 'trade@example.com', amount: '', payment_method: 'other', payment_label: 'Studio Time' }, { method: 'other' })
    assert.equal(blankLabel.created.sale.paid_text, 'Studio Time')
    assert.ok(blankLabel.text.includes('PAYMENT\npaid with: Studio Time\n') && !/\$0/.test(blankLabel.text))
    noFree(blankLabel, 'blank + label')

    // positive + label: the amount shows, the label rides along
    const both = await deliver({ customer_name: 'Both Person', customer_email: 'both@example.com', amount: '75', payment_method: 'other', payment_label: 'Forearm Tattoo' }, { method: 'other' })
    assert.equal(both.created.sale.paid_text, '$75.00 · Forearm Tattoo')
    assert.match(both.created.items[0].license_terms, /Fee: \$75\.00 \(Forearm Tattoo\)\./)
    assert.ok(both.text.includes('subtotal: $75.00\npaid with: Forearm Tattoo\ntotal paid: $75.00'))

    // escaped label in html; Other without a label is refused
    assert.equal((await newSale({ customer_name: 'L', customer_email: 'l@example.com', amount: '0', payment_method: 'other', payment_label: '   ' })).status, 422)
    const evil = await newSale({ customer_name: 'Evil', customer_email: 'evil-amt@example.com', amount: '', payment_method: 'other', payment_label: '<img src=x> Tat & Co' })
    assert.equal(evil.data.sale.paid_text, '<img src=x> Tat & Co')

    // a $0 sale recorded as Other "Forearm Tattoo": the license copy is restated to match the receipt
    const sw = await deliver({ customer_name: 'Switch Person', customer_email: 'switch@example.com', amount: '0', payment_method: 'zelle' }, { method: 'other', payment_label: 'Forearm Tattoo' })
    assert.match(sw.paid.items[0].license_terms, /Fee: Forearm Tattoo\./)
    assert.ok(sw.text.includes('PAYMENT\npaid with: Forearm Tattoo\n') && sw.txt.split('\n').includes('Fee: Forearm Tattoo'))

    // stripe: never a $0 / unpriced checkout
    for (const amount of ['', '0']) {
      const r = await newSale({ customer_name: 'S', customer_email: 's0@example.com', amount, payment_method: 'stripe' })
      assert.equal(r.status, 422, `stripe with "${amount}"`)
      assert.match(r.data.fields.amount, /stripe needs an amount of at least \$0\.50/)
    }
    const legacy = (await newSale({ customer_name: 'Old Stripe', customer_email: 'oldstripe@example.com', amount: '20', payment_method: 'stripe' })).data.sale
    await upload(legacy.id, 'o.mp3', mp3())
    d1(`UPDATE sales SET amount_cents = 0 WHERE id = '${legacy.id}'`)
    const before = mock.stripe.length
    const link = await api(`/api/admin/sales/${legacy.id}/stripe-link`, { method: 'POST', body: {} })
    assert.equal(link.status, 409)
    assert.equal(link.data.code, 'no_amount')
    assert.match(link.data.error, /stripe can't take that, so no link was made/)
    assert.equal(mock.stripe.length, before, 'no stripe call at all')
  })

  test('admin shows a $0 "Forearm Tattoo" sale by its label (real browser)', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const c = (await newSale({ customer_name: 'Tattoo Trade', customer_email: 'tattoo@example.com', beat_title: 'Ink Beat', amount: '0', payment_method: 'other', payment_label: 'Forearm Tattoo' })).data
    const blank = (await newSale({ customer_name: 'No Price', customer_email: 'noprice@example.com', beat_title: 'Unpriced', amount: '', payment_method: 'venmo' })).data
    const name = cookie.slice(0, cookie.indexOf('='))
    const value = cookie.slice(cookie.indexOf('=') + 1)
    const shotDir = process.env.SALES_SHOTS
    const browser = await chromium.launch()
    try {
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        await ctx.addCookies([{ name, value, url: site.base }])
        const pg = await ctx.newPage()
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        const row = pg.getByRole('button', { name: new RegExp(`open ${c.sale.order}, `) })
        assert.ok((await row.innerText()).includes('Forearm Tattoo'), 'list shows the label')
        assert.ok(!/\$0|free/i.test(await row.innerText()))
        assert.ok((await pg.getByRole('button', { name: new RegExp(`open ${blank.sale.order}, `) }).innerText()).includes('no amount'))
        if (shotDir) await pg.screenshot({ path: join(shotDir, `amount-list-${label}.png`) })
        await row.click()
        await pg.locator('.sale-title').waitFor()
        const head = pg.locator('.sale-title + p')
        assert.equal(await head.innerText(), 'Forearm Tattoo')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `amount-tattoo-${label}.png`), fullPage: true })
        // new sale: the amount reads optional for manual methods
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.getByRole('button', { name: 'new sale' }).click()
        await pg.locator('#admin-sales').getByLabel('method', { exact: true }).selectOption('other')
        assert.equal(await pg.locator('#admin-sales').getByLabel('amount (usd)', { exact: true }).getAttribute('placeholder'), 'optional')
        await pg.locator('#admin-sales').getByLabel('paid as', { exact: true }).fill('Forearm Tattoo')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `amount-new-${label}.png`), fullPage: true })
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
  })

  test('email: custom terms stay off the email (download page and license files only); html and text in sync', async () => {
    const short = 'Split: 50/50 publishing.'
    const long = Array.from({ length: 120 }, (_, i) => `clause${i}`).join(' ')
    const c = await api('/api/admin/sales', {
      method: 'POST',
      body: { customer_name: 'Sum Mary', customer_email: 'summary@example.com', amount: '90', payment_method: 'venmo', items: [{ beat_title: 'One', license_type: 'unlimited', custom_terms: short }, { beat_title: 'Two', license_type: 'unlimited', custom_terms: long }] },
    })
    assert.equal(c.status, 200)
    for (const it of c.data.items) await upload(c.data.sale.id, `${it.beat_title}.mp3`, mp3(), { item_id: it.id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'venmo' } })).status, 200)
    const [m] = emailsTo('summary@example.com')
    const { html, text } = m.body
    const url = linkFrom(m)
    for (const x of [html, text]) {
      assert.ok(!x.includes(c.data.sale.order) && x.includes('One') && x.includes('Two') && x.includes('$90.00') && x.includes('Venmo'))
      assert.ok(!x.includes(short) && !x.includes('clause0'), 'no custom terms in the email')
      assert.ok(!x.includes(`${url}/pdf`) && !x.includes(`${url}/txt`), 'no license file links in the email')
    }
    assert.ok(text.includes('PAYMENT\nsubtotal: $90.00\npaid with: Venmo\ntotal paid: $90.00\n'))
    const page = (await fetchText(url)).text
    assert.ok(page.includes(short) && page.includes(`/pdf-2"`), 'the custom terms and license files are on the download page')
    // the full terms are all in the license file
    assert.ok((await fetchText(`${url}/license-2.txt`)).text.includes('clause119'))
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

  test('order numbers are KST-### everywhere (email, page, license, stripe, search)', async () => {
    const d = (await api(`/api/admin/sales/${freeSale.id}`)).data
    const order = d.sale.order
    assert.match(order, /^KST-\d{3}$/)
    assert.equal(d1json(`SELECT order_no FROM sales WHERE id = '${freeSale.id}'`)[0].order_no, order, 'stored on the sale')
    assert.ok(d.sale.license_terms.includes(`Order ${order},`))
    const [m] = emailsTo('free@example.com')
    assert.ok(!m.body.subject.includes(order) && !/KST-/.test(m.body.subject), 'no order number in the subject')
    // the order number heads the card, right with "Order confirmed."
    assert.ok(!/receipt/i.test(m.body.text) && !/receipt ·/i.test(m.body.html), 'no receipt header')
    // the order number stays in the data (sale, license, page) but the email shows no order line
    assert.ok(m.body.text.startsWith('ORDER CONFIRMED.\n') && !m.body.text.includes(order) && !m.body.html.includes(order), 'no order number in the email')
    const page = await fetchText(freeLink)
    assert.ok(page.text.includes(`order ${order}`))
    const lic = await fetchText(`${freeLink}/license.txt`)
    assert.ok(lic.text.includes(`Order: ${order}`))
    // stripe: the order number is kept out of the product the customer sees, and kept in metadata for reconciliation
    const prod = mock.stripe.find((x) => x.path === '/v1/products' && x.params['metadata[sale_id]'] === stripeSale.id).params
    assert.ok(!/KST-/.test(prod.name), prod.name)
    assert.match(prod['metadata[order]'], /^KST-\d{3}$/)
    assert.equal(prod['metadata[order]'], stripeSale.order)
    for (const q of [order, order.toLowerCase(), order.replace('-', ' ')]) {
      const hits = (await api(`/api/admin/sales?q=${encodeURIComponent(q)}`)).data.sales
      assert.deepEqual(hits.map((x) => x.id), [freeSale.id], q)
    }
    // the old K- / KS- forms of this sale's id no longer name it: it was issued a KST number
    for (const s of [m.body.html, m.body.text, page.text, lic.text, d.sale.license_terms]) assert.ok(!/\bKS?-[0-9A-F]{8}\b/.test(s))
  })

  test('every sale gets its own KST number; the database refuses a duplicate', async () => {
    const all = d1json('SELECT id, order_no FROM sales WHERE order_no IS NOT NULL')
    assert.ok(all.length >= 5)
    assert.ok(all.every((r) => /^KST-\d{3}$/.test(r.order_no)))
    assert.equal(new Set(all.map((r) => r.order_no)).size, all.length, 'no two sales share a number')
    // storage-level guarantee: the unique index rejects a second sale with the same number
    assert.throws(() => d1(`UPDATE sales SET order_no = '${all[0].order_no}' WHERE id = '${all[1].id}'`), /UNIQUE constraint failed: sales\.order_no/)
    assert.equal(d1json(`SELECT order_no FROM sales WHERE id = '${all[1].id}'`)[0].order_no, all[1].order_no, 'unchanged')
  })

  test('new numbers skip every taken one (old and new), and a full range is reported, not looped on', async () => {
    // fill KST-100..KST-999 except one free number with placeholder sales (deleted again at the end)
    const taken = new Set(d1json('SELECT order_no FROM sales WHERE order_no IS NOT NULL').map((r) => r.order_no))
    const free = Array.from({ length: 900 }, (_, i) => `KST-${100 + i}`).filter((n) => !taken.has(n))
    const keep = free[free.length - 1]
    const fill = `WITH RECURSIVE n(x) AS (SELECT 100 UNION ALL SELECT x + 1 FROM n WHERE x < 999)
      INSERT INTO sales (id, created_at, updated_at, customer_name, customer_email, beat_title, beat_key, license_type, license_name, license_version, license_terms, amount_cents, payment_method, status, order_no)
      SELECT 's_fill' || x, '2026-01-01', '2026-01-01', 'Filler', 'fill@example.com', 'Fill', 'title:fill', 'lease', 'Lease', 1, '', 0, 'free', 'cancelled', 'KST-' || x
      FROM n WHERE 'KST-' || x NOT IN (SELECT order_no FROM sales WHERE order_no IS NOT NULL) AND 'KST-' || x != '${keep}'`
    d1(fill)
    try {
      assert.equal(d1json('SELECT COUNT(*) AS n FROM sales WHERE order_no IS NOT NULL')[0].n, 899)
      // two sales at once with one number left: exactly one gets it, the other is told the range is full
      const [x, y] = await Promise.all([newSale({ customer_name: 'Last One', customer_email: 'last1@example.com' }), newSale({ customer_name: 'Last Two', customer_email: 'last2@example.com' })])
      const ok = [x, y].filter((r) => r.status === 200)
      const full = [x, y].filter((r) => r.status === 503)
      assert.equal(ok.length, 1, JSON.stringify([x.status, y.status]))
      assert.equal(ok[0].data.sale.order, keep, 'the one free number')
      assert.equal(full.length, 1)
      assert.match(full[0].data.error, /every order number \(KST-100 to KST-999\) is used/)
      assert.equal(d1json("SELECT COUNT(*) AS n FROM sales WHERE customer_name LIKE 'Last %'")[0].n, 1, 'the refused sale left nothing behind')
      d1(`DELETE FROM sale_items WHERE sale_id = '${ok[0].data.sale.id}'; DELETE FROM sale_events WHERE sale_id = '${ok[0].data.sale.id}'; DELETE FROM sales WHERE id = '${ok[0].data.sale.id}'`)
    } finally {
      d1("DELETE FROM sales WHERE id LIKE 's_fill%'")
    }
    assert.match((await newSale({ customer_name: 'After Fill', customer_email: 'after@example.com' })).data.sale.order, /^KST-\d{3}$/)
  })

  test('license downloads: .txt and .pdf with the exact license, behind the same link checks', async () => {
    const sale = (await api(`/api/admin/sales/${freeSale.id}`)).data.sale
    const order = sale.order
    const txt = await fetch(`${freeLink}/license.txt`)
    assert.equal(txt.status, 200)
    assert.equal(txt.headers.get('content-type'), 'text/plain; charset=utf-8')
    assert.match(txt.headers.get('content-disposition'), new RegExp(`^attachment; filename="koast-license-${order}-free-beat\\.txt"`))
    assert.equal(txt.headers.get('cache-control'), 'private, no-store')
    const body = await txt.text()
    assert.ok(body.startsWith('koast\n' + '='.repeat(72) + '\nLEASE LICENSE (NON-EXCLUSIVE)\n'), 'wordmark header, then the license title')
    for (const line of [`Order: ${order}`, 'Licensor: Koast', 'Licensee: Free Person (free@example.com)', 'Beat: Free Beat', `License: ${sale.license_name}`, 'Fee: Free']) assert.ok(body.split('\n').includes(line), line)
    assert.match(body, /^Date: [A-Z][a-z]+ \d{1,2}, \d{4}$/m)
    assert.ok(norm(body).includes(norm(licBody(sale.license_terms))), 'the exact stored license copy (wrapped)')
    assert.ok(body.split('\n').every((l) => l.length <= 72 || !l.includes(' ')), 'wrapped at 72')
    assert.ok(!/&(amp|lt|gt|quot|#\d+);/.test(body), 'no HTML entities')

    const pdf = await fetch(`${freeLink}/license.pdf`)
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers.get('content-type'), 'application/pdf')
    assert.match(pdf.headers.get('content-disposition'), new RegExp(`^attachment; filename="koast-license-${order}-free-beat\\.pdf"`))
    const bytes = Buffer.from(await pdf.arrayBuffer())
    assert.equal(Number(pdf.headers.get('content-length')), bytes.length)
    const raw = bytes.toString('latin1')
    assert.ok(raw.startsWith('%PDF-1.4'))
    assert.ok(raw.trimEnd().endsWith('%%EOF'))
    assert.match(raw, /\/Type \/Catalog/)
    for (const s of ['(ORDER)', `(${order})`, '(LICENSOR)', '(Koast)', '(LICENSEE)', '(Free Person \\(free@example.com\\))', '(FEE)', '(Free)']) assert.ok(raw.includes(s), s)
    // xref offsets point at real objects
    const xref = Number(raw.match(/startxref\n(\d+)/)[1])
    assert.ok(raw.slice(xref).startsWith('xref'))
    const first = Number(raw.slice(xref).split('\n')[3].slice(0, 10))
    assert.ok(raw.slice(first).startsWith('1 0 obj'))

    // HEAD works too, with no body
    const head = await fetch(`${freeLink}/license.pdf`, { method: 'HEAD' })
    assert.equal(head.status, 200)

    // denied: bad names, beats that don't exist, wrong / unpaid / revoked / refunded links
    for (const p of ['license-1.txt', 'license-2.txt', 'license.doc', 'license-01.pdf', 'LICENSE.txt']) assert.equal((await fetch(`${freeLink}/${p}`)).status, 404, p)
    assert.equal((await fetch(`${site.base}/d/${'A'.repeat(43)}/license.txt`)).status, 404)
    assert.equal((await fetch(`${site.base}/d/${tokenFor(stripeSale.id, 4)}/license.pdf`)).status, 404, 'refunded sale')
    assert.equal((await fetch(`${site.base}/d/${tokenFor(stripeSale.id, 1)}/license.txt`)).status, 404, 'replaced link')
  })

  test('delivery email: order confirmed card, one "Download your files" button, payment, help, footer; no license; text in sync', async () => {
    const [m] = emailsTo('free@example.com')
    const { html, text, subject } = m.body
    assert.equal(subject, 'Your files are ready')
    assert.ok(html.includes('>ORDER CONFIRMED.</h1>') && !html.includes(freeSale.order) && !text.includes(freeSale.order), 'no order number line')
    // the buyer's name lowercase (display only; stored as entered)
    assert.equal(freeSale.customer_name, d1json(`SELECT customer_name FROM sales WHERE id = '${freeSale.id}'`)[0].customer_name)
    const first = freeSale.customer_name.split(/\s+/)[0]
    assert.ok(/[A-Z]/.test(first), 'fixture name has capitals')
    for (const x of [html, text]) assert.ok(x.includes(`thanks ${first.toLowerCase()}.`) && !x.includes(`thanks ${first}`), 'name lowercase')
    // white text only: no cream or grey text colours anywhere in the email
    assert.ok(!/#a9a397|#858075/i.test(html), 'no muted / dim greys')
    const colors = new Set([...html.matchAll(/(?:^|[;"\s{])color:\s*(#[0-9a-f]{6})/gi)].map((x) => x[1].toLowerCase()))
    assert.deepEqual([...colors].filter((c) => !['#ffffff', '#060606'].includes(c)), [], 'text colours: white, plus the dark button label')
    assert.ok(colors.has('#ffffff') && colors.has('#060606') && !/#efe7d6/i.test(html), 'no cream left in the email')
    assert.match(freeSale.order, /^KST-\d{3}$/)
    noLicenseMail(m)

    // layer 1: dark only, declared every way clients read it
    assert.ok(html.includes('<meta name="color-scheme" content="dark only">'))
    assert.ok(html.includes('<meta name="supported-color-schemes" content="dark only">'))
    assert.ok(html.includes(':root{color-scheme:dark only;'))
    assert.match(html, /@media \(prefers-color-scheme:dark\)\{[^}]*background-color:#000000!important/)
    assert.match(html, /\[data-ogsc\] \.tx\{color:#ffffff!important\}/)
    assert.match(html, /\[data-ogsb\] \.bg/)
    // layer 2: bgcolor on html, body and every table / cell: the page (site ink-3), the black card, the divider, the cover well, the button ring
    assert.match(html, /<html [^>]*bgcolor="#0d0d0e"/)
    assert.match(html, /<body [^>]*bgcolor="#0d0d0e"/)
    const tables = html.match(/<table\b[^>]*>/g)
    assert.deepEqual(tables.filter((x) => !/bgcolor="#(000000|0d0d0e)"/.test(x)).length, 0, 'every table has the page or card bgcolor, the button table too')
    assert.match(html, /<table [^>]*class="bg card" width="100%" bgcolor="#000000"[^>]*style="max-width:600px;border:0;border-radius:16px;/, 'the dark card, no frame')
    // no frame anywhere: the only border is the 1px divider above the total row; VML shapes have no stroke
    const borders = (html.replace(/<style[\s\S]*?<\/style>/g, '').match(/border(-[a-z]+)?:[^;"]+/g) || []).filter((b) => !/^border:0$/.test(b) && !/^border-radius:/.test(b))
    assert.ok(borders.every((b) => b === 'border-top:1px solid #ffffff'), `only the total divider may draw a line: ${borders.join(', ')}`)
    assert.doesNotMatch(html, /outline:|box-shadow:/, 'no outline or shadow frame')
    for (const v of html.match(/<v:[a-z]+[^>]*>/g) || []) assert.match(v, /stroke="f"/, 'VML has no stroke')
    const cells = html.match(/<td\b[^>]*>/g)
    assert.ok(cells.every((x) => /bgcolor="#[0-9a-f]{6}"/.test(x)), 'every cell has a bgcolor')
    assert.deepEqual(cells.filter((x) => !/bgcolor="#(000000|1f1f22|0d0d0e)"/.test(x)), [], 'no white or grey cell anywhere (the button sits on a black cell)')
    // layer 3: every inline color / background-color is !important (the Outlook-only VML block aside: Outlook doesn't invert)
    const decls = [...html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '').matchAll(/style="([^"]*)"/g)].flatMap(([, st]) => st.split(';')).filter((d) => /^\s*(color|background-color)\s*:/.test(d))
    assert.ok(decls.length > 40)
    assert.deepEqual(decls.filter((d) => !/!important\s*$/.test(d)), [])
    // layer 4: gradient locks on body, the card and the logo cell
    const grad = 'background-color:#000000 !important;background-image:linear-gradient(#000000,#000000) !important;'
    assert.ok(/<body [^>]*style="[^"]*background-image:linear-gradient\(#0d0d0e,#0d0d0e\) !important/.test(html))
    assert.ok(tables.filter((x) => x.includes(grad)).length >= 2, 'card + inner tables')
    assert.match(html, new RegExp(`<td class="lg1" bgcolor="#000000" style="padding:40px 40px 0 27px;${grad.replace(/[()]/g, '\\$&')}"><a [^>]*><img `), 'logo cell is locked')
    // layer 5: all text in the dk / gs / gd Gmail blend wrappers; the gradient-clip lock is gone without a trace
    assert.ok(html.includes('u + .body .gs{background:#000000;mix-blend-mode:screen}\nu + .body .gd{background:#000000;mix-blend-mode:difference}'), 'the Gmail-only blend layers, painted black')
    assert.ok(!/background-clip|text-fill-color|class="tc"|\.tc\{|class="bl"|\.bl\{/.test(html), 'no gradient-clip remnants')
    assert.ok(!/class="b(m|df|t)"/.test(html), 'no button blend spans')
    const dks = html.match(/<div class="dk" style="([^"]*)"><div class="gs"><div class="gd">/g) ?? []
    assert.ok(dks.length >= 8 && dks.every((d) => d.includes('style="background-color:#000000 !important;background-image:linear-gradient(#000000,#000000) !important;color:#ffffff !important;"')), 'every dk surface painted black, white text')
    assert.equal((html.match(/<div class="gs">/g) ?? []).length, dks.length)
    assert.equal((html.match(/<div class="gd">/g) ?? []).length, dks.length)
    // every heading / text element sits in a dk/gs/gd wrapper: strip the wrapped blocks, the button, the hidden preheader, the
    // style block and the Outlook VML, and no visible text is left
    let rest = html.replace(/<style[\s\S]*?<\/style>/, '').replace(/<title>[^<]*<\/title>/, '').replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '').replace(/<div style="display:none;[^"]*">[^<]*<\/div>/, '').replace(/<a class="btn"[\s\S]*?<\/a>/, '')
    for (let prev; prev !== rest; ) {
      prev = rest
      rest = rest.replace(/<div class="dk"[^>]*><div class="gs"><div class="gd">(?:(?!<div class="dk")[\s\S])*?<\/div><\/div><\/div>/, '')
    }
    assert.equal(rest.replace(/<[^>]+>/g, '').replace(/&nbsp;|\s/g, ''), '', 'no heading or body text outside the blend wrappers')
    for (const tag of ['h1', 'p', 's', 'td']) {
      for (const [el] of html.replace(/<style[\s\S]*?<\/style>/, '').matchAll(new RegExp(`<${tag}\\b[^>]*style="[^"]*"[^>]*>`, 'g'))) {
        const c = el.match(/(?:^|[;"\s])color:\s*(#[0-9a-f]{6})/i)?.[1]
        if (c) assert.equal(c.toLowerCase(), '#ffffff', `inline fallback colour on ${el.slice(0, 60)}`)
      }
    }
    // the beat's cover art: a scoped image address, fixed size, alt text, outside the blend layers
    const cover = html.match(/<td width="104"[^>]*><img src="([^"]+)" width="104" height="104" alt="cover art: Free Beat"/)
    assert.ok(cover, 'cover art beside the beat')
    assert.match(cover[1], new RegExp(`^${site.base}/cover/f_[0-9a-f]{24}/[A-Za-z0-9_-]{43}$`))
    const layers = html.match(/<div class="gd">[\s\S]*?<\/div>/g)
    assert.ok(layers.some((x) => x.includes('Free Beat')) && layers.every((x) => !x.includes('/cover/')), 'cover is not inside the blend layers')
    assert.ok(text.includes('Free Beat') && !text.includes('/cover/'), 'plain text has no image address')
    // layer 6: the logo (header + footer) is the opaque email logo, never the white-on-transparent site logo
    assert.ok(html.includes(`src="${site.base}/assets/email-logo.png" width="120" height="52"`))
    assert.ok(html.includes(`src="${site.base}/assets/email-logo.png" width="96" height="42"`))
    assert.ok(!html.includes('koast.studio-logo.png'))
    const png = readFileSync(join(ROOT, 'public', 'assets', 'email-logo.png'))
    assert.equal(png.subarray(12, 16).toString('latin1'), 'IHDR')
    assert.equal(png[25], 2, 'email logo is RGB with no alpha channel (black baked in)')
    assert.equal((await fetch(`${site.base}/assets/email-logo.png`)).status, 200)
    // one button: the site's white pill, full width, "Download your files", to the download page
    const url = linkFrom(m)
    assert.equal(url, freeLink)
    assert.equal((html.match(/<a class="btn"/g) ?? []).length, 1, 'one button')
    assert.equal((html.match(/999px/g) ?? []).length, 1, 'only the link itself is a pill')
    assert.ok(!html.includes('btn-ring') && !/bgcolor="#ffffff"/.test(html), 'no white ring cell behind the pill (the grey box in Gmail)')
    assert.ok(html.includes(`<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:48px;v-text-anchor:middle;width:520px;" arcsize="50%" stroke="f" fillcolor="#ffffff"><w:anchorlock/>`) && html.includes('>Download your files</center></v:roundrect><![endif]-->'), 'Outlook VML fallback to the same link')
    assert.match(html, /<td class="btn-cell" bgcolor="#000000" style="padding:0;background-color:#000000 !important;background-image:linear-gradient\(#000000,#000000\) !important;"><!--\[if mso\]>[\s\S]*?<!\[endif\]--><!--\[if !mso\]><!--><a class="btn" href="([^"]+)" style="display:block;text-align:center;background-color:#ffffff !important;background-image:linear-gradient\(#ffffff,#ffffff\) !important;border-radius:999px;padding:14px 24px;font-family:'Inter Tight', ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif;font-size:15px;font-weight:600;line-height:15px;letter-spacing:normal;text-transform:none;white-space:nowrap;color:#060606 !important;text-decoration:none;-webkit-tap-highlight-color:transparent;"><img src="[^"]+\/assets\/email-btn-download-your-files\.png" width="133" height="20" alt="Download your files" style="display:block;margin:0 auto;width:133px;height:20px;border:0;[^"]*color:#060606 !important;"><\/a><!--<!\[endif\]--><\/td>/)
    assert.equal(html.match(/<a class="btn" href="([^"]+)"/)[1], url, 'the button links to the download page')
    // the button keeps white / black where clients force their own dark mode, and Inter Tight is loaded where fonts load
    assert.match(html, /@media \(prefers-color-scheme:dark\)\{[^\n]*\.btn\{background-color:#ffffff!important;color:#060606!important\}\}\n/)
    assert.ok(html.includes('[data-ogsc] .btn{color:#060606!important}[data-ogsb] .btn{background-color:#ffffff!important}'))
    assert.ok(html.includes('<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400..800&display=swap" rel="stylesheet">'))
    // mobile: the card loses its side padding and the heading steps down
    assert.match(html, /@media \(max-width:480px\)\{[^\n]*\.cpad\{padding-left:22px!important;padding-right:22px!important\}[^\n]*\.h1\{font-size:30px!important/)
    // payment: a free sale shows just the total
    assert.ok(html.includes('>Payment</p>') && text.includes('PAYMENT\ntotal: free\n'))
    // never the license body (that lives on the download page as .txt / .pdf)
    const bodyLines = freeSale.license_terms.split('\n').filter((l) => l.trim().length > 30)
    assert.ok(bodyLines.length > 3)
    for (const l of bodyLines) {
      const e = l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      assert.ok(!html.includes(e) && !text.includes(l), `license body line is not in the email: ${l.slice(0, 40)}`)
    }
    assert.ok(!html.includes(`${url}/pdf`) && !html.includes(`${url}/txt`) && !text.includes(`${url}/pdf`), 'no license file links')
    assert.ok(html.length < 20000, `the email stays small (${html.length} bytes)`)
    // order: logo, order confirmed, item, button, retention note, payment, help, footer logo, socials
    const at = (s) => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i }
    const seq = ['width="120" height="52"', '>ORDER CONFIRMED.</h1>', '>Your order</p>', 'alt="cover art: Free Beat"', 'alt="Download your files"', 'the link works for 1 year', '>Payment</p>', '>Need help?</p>', 'reply to this email and we’ll sort it out.', 'width="96" height="42"', 'class="social"']
    for (let i = 1; i < seq.length; i++) assert.ok(at(seq[i - 1]) < at(seq[i]), `${seq[i - 1]} before ${seq[i]}`)
    assert.ok(!html.includes('koastbeats@') && !html.includes('koastmgmt@') && !text.includes('koastmgmt@'))
    assert.ok(!('attachments' in m.body), 'no attachment')
    // footer: the landing socials as hosted icon images (opaque, so dark mode can't flip them), alt text, same links
    const icons = [...html.matchAll(/<a class="social" href="([^"]+)"[^>]*><img src="([^"]+)" width="24" height="24" alt="([^"]+)"/g)]
    assert.deepEqual(icons.map((x) => ({ label: x[3], href: x[1] })), LANDING_SOCIALS)
    for (const [, , src, label] of icons) {
      assert.equal(src, `${site.base}/assets/email-${label}.png`)
      const res = await fetch(src)
      assert.equal(res.status, 200, src)
      assert.equal(res.headers.get('content-type'), 'image/png')
      const png = Buffer.from(await res.arrayBuffer())
      assert.equal(png[25], 2, `${label} icon is RGB with no alpha (black baked in)`)
    }
    for (const x of LANDING_SOCIALS) assert.ok(text.includes(`\n${x.label}: ${x.href}\n`), x.label)
    // plain text: same pieces, same order
    const t = (s) => { const i = text.indexOf(s); assert.ok(i >= 0, s); return i }
    const tseq = ['ORDER CONFIRMED.\n', 'YOUR ORDER\nFree Beat\n', `\nDownload your files: ${url}\n`, 'the link works for 1 year', 'PAYMENT\n', 'NEED HELP?\nreply to this email', 'koast · koast.studio']
    for (let i = 1; i < tseq.length; i++) assert.ok(t(tseq[i - 1]) < t(tseq[i]), tseq[i])
    // the link in the email works, and the page it opens still carries the license
    const page = await fetchText(url)
    assert.equal(page.status, 200)
    assert.ok(page.text.includes('<div class="license">') && page.text.includes('read the full terms') && page.text.includes('/pdf"') && page.text.includes('/txt"'), 'license stays on the download page')
    assert.equal((await fetch(`${url}/license.txt`)).status, 200)
    assert.equal((await fetch(`${url}/license.pdf`)).status, 200)
  })

  test('download page states: ready, unpaid, revoked / refunded, invalid', async () => {
    const ready = await fetchText(freeLink)
    assert.equal(ready.status, 200)
    assert.ok(!ready.text.includes('cover.png'), 'artwork is the cover, not a listed file')
    for (const s of ['your files.', 'Free Beat.mp3', 'Free Beat.wav', 'MP3 · 4 KB', '>pdf</a>', '>txt</a>', '/txt"', '/pdf"', '<span class="tier">· Lease</span>']) assert.ok(ready.text.includes(s), s)
    assert.ok(!ready.text.includes('<table'), 'no admin-style tables')
    // the file list, then the license, then its downloads
    const i = (s) => ready.text.indexOf(s)
    assert.ok(i('Free Beat.mp3') < i('class="lic-sum"') && i('class="lic-sum"') < i('/txt"') && i('/txt"') < i('<details class="lic-full">'))

    const unpaid = (await newSale({ customer_name: 'Unpaid', customer_email: 'unpaid@example.com', beat_title: 'Later', amount: '10', payment_method: 'zelle' })).data.sale
    for (const [label, url] of [
      ['unpaid', `${site.base}/d/${tokenFor(unpaid.id, 1)}`],
      ['refunded', stripeLink],
      ['invalid', `${site.base}/d/not-a-token`],
    ]) {
      const r = await fetchText(url)
      assert.equal(r.status, 404, label)
      assert.ok(r.text.includes('link not active.'), label)
      assert.ok(!r.text.includes('download license'), label)
    }
    // revoked
    const s = (await newSale({ customer_name: 'Revoked', customer_email: 'revoked@example.com', beat_title: 'Cut' })).data.sale
    await upload(s.id, 'cut.mp3', mp3())
    const paid = (await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'free' } })).data.sale
    assert.equal((await fetch(paid.download_url)).status, 200)
    await api(`/api/admin/sales/${s.id}/revoke`, { method: 'POST', body: {} })
    const rv = await fetchText(paid.download_url)
    assert.equal(rv.status, 404)
    assert.ok(rv.text.includes('link not active.'))
    assert.equal((await fetch(`${paid.download_url}/license.txt`)).status, 404)
  })

  test('"other" payment needs a label; it is stored, escaped and shown everywhere', async () => {
    const base = { customer_name: 'Labeler', customer_email: 'label@example.com', beat_title: 'Label', amount: '75', payment_method: 'other' }
    const none = await newSale(base)
    assert.equal(none.status, 422)
    assert.ok(none.data.fields.payment_label)
    const long = await newSale({ ...base, payment_label: 'x'.repeat(41) })
    assert.equal(long.status, 422)
    assert.ok(long.data.fields.payment_label)

    const c = await newSale({ ...base, payment_label: '  Svc & <Co>\n' })
    assert.equal(c.status, 200)
    assert.equal(c.data.sale.payment_label, 'Svc & <Co>')
    assert.equal(c.data.sale.method_label, 'Svc & <Co>')
    const listed = (await api('/api/admin/sales?q=label%40example')).data.sales[0]
    assert.equal(listed.method_label, 'Svc & <Co>')

    await upload(c.data.sale.id, 'label.mp3', mp3())
    // recording it without a label is refused; the sale's own label is used when none is sent
    const p = await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'other', payment_ref: 'R-1' } })
    assert.equal(p.status, 200)
    assert.equal(p.data.sale.method_label, 'Svc & <Co>')
    assert.ok(p.data.events.some((e) => e.type === 'paid' && e.detail.includes('$75.00 · Svc & <Co>')))
    const [m] = emailsTo('label@example.com')
    assert.ok(m.body.html.includes('>Svc &amp; &lt;Co&gt;<'))
    assert.ok(!m.body.html.includes('<Co>'))
    assert.ok(m.body.text.includes('paid with: Svc & <Co>\n'))
    const page = await fetchText(p.data.sale.download_url)
    assert.ok(page.text.includes('$75.00 · Svc &amp; &lt;Co&gt;'))
    const lic = await fetchText(`${p.data.sale.download_url}/license.txt`)
    assert.ok(lic.text.includes('Fee: $75.00'))

    // a manual sale switched to "other" at payment time needs a label then
    const z = (await newSale({ customer_name: 'Switch', customer_email: 'switch@example.com', amount: '20', payment_method: 'zelle' })).data.sale
    await upload(z.id, 'z.mp3', mp3())
    const noLabel = await api(`/api/admin/sales/${z.id}/record-payment`, { method: 'POST', body: { method: 'other' } })
    assert.equal(noLabel.status, 422)
    const ok = await api(`/api/admin/sales/${z.id}/record-payment`, { method: 'POST', body: { method: 'other', payment_label: 'Cash' } })
    assert.equal(ok.status, 200)
    assert.equal(ok.data.sale.method_label, 'Cash')
  })

  let multi
  test('multi-beat sale: per-beat files, slots and licenses; one email; page and license files grouped by beat', async () => {
    const custom = 'Beat 2 only: 30/70 split & credit "prod. koast".'
    const c = await api('/api/admin/sales', {
      method: 'POST',
      body: {
        customer_name: 'Multi Buyer',
        customer_email: 'multi@example.com',
        items: [
          { beat_title: 'Sunset Loop', beat_ref: '', license_type: 'lease', custom_terms: '' },
          { beat_title: 'Harbor Lights', beat_ref: 'BS-42', license_type: 'unlimited', custom_terms: custom },
        ],
        amount: '120',
        payment_method: 'other',
        payment_label: 'Service',
        notes: '',
      },
    })
    assert.equal(c.status, 200)
    multi = c.data.sale
    const [a, b] = c.data.items
    assert.equal(c.data.items.length, 2)
    assert.equal(a.beat_title, 'Sunset Loop')
    assert.equal(b.beat_title, 'Harbor Lights')
    assert.equal(a.license_name, 'Lease')
    assert.equal(b.license_name, 'Unlimited')
    assert.equal(b.custom_terms, custom)
    // (the lease template was edited earlier in this run, so check the amount on the unlimited one)
    assert.ok(a.license_terms.includes('Sunset Loop'))
    assert.ok(b.license_terms.includes('$120.00 order total'), b.license_terms)
    assert.ok(b.license_terms.includes('Harbor Lights') && b.license_terms.includes(multi.order))
    // the first beat is mirrored on the sale row (older readers keep working)
    assert.equal(multi.beat_title, 'Sunset Loop')

    // slot + beat rules
    const start = (body) => api(`/api/admin/sales/${multi.id}/files`, { method: 'POST', body: { size: 100, ...body } })
    assert.equal((await start({ filename: 'x.mp3', slot: 'mp3' })).status, 400, 'beat required on a multi-beat sale')
    assert.equal((await start({ filename: 'x.mp3', slot: 'mp3', item_id: 'i_000000000000000000000000' })).status, 400, 'beat must be on this sale')
    assert.equal((await start({ filename: 'x.zip', slot: 'mp3', item_id: a.id })).status, 415, 'mp3 slot takes mp3')
    assert.equal((await start({ filename: 'x.mp3', slot: 'stems', item_id: a.id })).status, 415, 'stems slot takes zip')
    assert.equal((await start({ filename: 'x.wav', slot: 'artwork', item_id: a.id })).status, 415, 'artwork is jpg / png')
    assert.equal((await start({ filename: 'x.mp3', slot: 'vocals', item_id: a.id })).status, 400, 'unknown slot')

    const aMp3 = mp3()
    assert.equal((await upload(multi.id, 'sunset first.mp3', mp3(), { item_id: a.id, slot: 'mp3' })).status, 200)
    assert.equal((await upload(multi.id, 'sunset.mp3', aMp3, { item_id: a.id, slot: 'mp3' })).status, 200)
    assert.equal((await upload(multi.id, 'sunset stems.zip', zip(3000), { item_id: a.id, slot: 'stems' })).status, 200)
    assert.equal((await upload(multi.id, 'sunset art.png', png(), { item_id: a.id, slot: 'artwork' })).status, 200)
    let d = (await api(`/api/admin/sales/${multi.id}`)).data
    assert.deepEqual(d.items[0].files.map((f) => `${f.slot}:${f.filename}`).sort(), ['artwork:sunset art.png', 'mp3:sunset.mp3', 'stems:sunset stems.zip'], 'a new file replaces the slot')
    assert.ok(d.events.some((e) => e.type === 'file_replaced' && e.detail === 'sunset first.mp3 -> sunset.mp3'))
    assert.equal(d.items[1].files.length, 0)

    // a beat with no files needs a confirm (license-only for that beat); the other beat's files don't hide it
    const early = await api(`/api/admin/sales/${multi.id}/record-payment`, { method: 'POST', body: {} })
    assert.equal(early.status, 409)
    assert.equal(early.data.code, 'no_files')
    assert.match(early.data.error, /no files on "Harbor Lights": those beats go out as license only/)
    assert.equal((await upload(multi.id, 'harbor.mp3', mp3(), { item_id: b.id, slot: 'mp3' })).status, 200)
    assert.equal((await upload(multi.id, 'harbor stems.zip', zip(2000), { item_id: b.id, slot: 'stems' })).status, 200)

    const p = await api(`/api/admin/sales/${multi.id}/record-payment`, { method: 'POST', body: {} })
    assert.equal(p.status, 200)
    assert.equal(p.data.sale.method_label, 'Service')
    const mails = emailsTo('multi@example.com')
    assert.equal(mails.length, 1, 'one email for the whole order')
    const { subject, html, text } = mails[0].body
    assert.equal(subject, 'Your files are ready')
    assert.ok(!subject.includes(multi.order), 'no order number in the subject')
    const url = linkFrom(mails[0])
    // both beats, each with what it carries, then one total for the order; no tiers, terms or license files
    for (const s of ['YOUR ORDER\nSunset Loop\n', '\nHarbor Lights\n', 'PAYMENT\nsubtotal: $120.00\npaid with: Service\ntotal paid: $120.00\n']) assert.ok(text.includes(s), s)
    assert.ok(text.indexOf('\nSunset Loop\n') < text.indexOf('\nHarbor Lights\n'))
    assert.ok(!text.includes(custom) && !html.includes('30/70') && !html.includes(`${url}/pdf`) && !text.includes(`${url}/txt`))
    assert.ok(html.includes('>Service<'))
    assert.equal((html.match(/<a class="btn"/g) ?? []).length, 1)

    // the page groups files and licenses by beat
    const page = await fetchText(url)
    assert.equal(page.status, 200)
    const i = (s) => page.text.indexOf(s)
    assert.ok(i('<h2>Sunset Loop</h2>') < i('sunset.mp3') && i('sunset.mp3') < i('/txt"') && i('/txt"') < i('<h2>Harbor Lights</h2>'))
    assert.ok(i('<h2>Harbor Lights</h2>') < i('harbor.mp3') && i('harbor.mp3') < i('/pdf-2"') && i('/pdf-2"') < i('Beat 2 only'), 'files, then the pdf / txt buttons, then (inside the collapsed full terms) the custom terms')
    assert.ok(!page.text.includes('sunset first.mp3'))

    // each beat's license files
    const l1 = await fetch(`${url}/license.txt`)
    assert.match(l1.headers.get('content-disposition'), new RegExp(`filename="koast-license-${multi.order}-sunset-loop\\.txt"`))
    const t1 = await l1.text()
    assert.ok(norm(t1).includes(norm(licBody(a.license_terms))) && !t1.includes('CUSTOM TERMS'))
    for (const line of ['Beat 1 of 2: Sunset Loop · Lease (this license)', 'Beat 2 of 2: Harbor Lights (BS-42) · Unlimited', 'Licensor: Koast']) assert.ok(t1.split('\n').includes(line), line)
    assert.match(t1, /^Fee: \$120\.00 order total \(Service\)$/m)
    const l2 = await fetch(`${url}/license-2.txt`)
    assert.match(l2.headers.get('content-disposition'), new RegExp(`filename="koast-license-${multi.order}-harbor-lights\\.txt"`))
    const t2 = await l2.text()
    assert.ok(t2.includes('Beat 2 of 2: Harbor Lights (BS-42) · Unlimited (this license)') && t2.split('\n').includes('License: Unlimited') && norm(t2).includes(norm(licBody(b.license_terms))) && t2.includes(`CUSTOM TERMS\n(These add to the license above. Where they differ, these apply.)\n\n`) && norm(t2.split('CUSTOM TERMS')[1]).includes(norm(custom)))
    const p2 = await fetch(`${url}/license-2.pdf`)
    assert.equal(p2.headers.get('content-type'), 'application/pdf')
    assert.match(p2.headers.get('content-disposition'), /harbor-lights\.pdf"/)
    assert.ok(Buffer.from(await p2.arrayBuffer()).toString('latin1').includes('(Harbor Lights)'))
    assert.equal((await fetch(`${url}/license-3.txt`)).status, 404)

    // files download from either beat; the replaced one is gone from storage
    const files = p.data.files
    const sunset = files.find((f) => f.filename === 'sunset.mp3')
    assert.equal(sha(Buffer.from(await (await fetch(`${url}/${sunset.id}`)).arrayBuffer())), sha(aMp3))

    // the list and search know about both beats
    const hit = (await api('/api/admin/sales?q=harbor')).data.sales
    assert.deepEqual(hit.map((s) => s.id), [multi.id])
    assert.equal(hit[0].beats, 2)
    assert.equal(hit[0].method_label, 'Service')

    // access rules apply to the whole order
    await api(`/api/admin/sales/${multi.id}/revoke`, { method: 'POST', body: {} })
    for (const p of ['', '/license.txt', '/license-2.pdf', `/${sunset.id}`]) assert.equal((await fetch(`${url}${p}`)).status, 404, p || 'page')
  })

  test('no file slot is required: mp3 only, any one slot alone, or none (license-only, after a confirm)', async () => {
    const send = async (name, slots) => {
      const email = `${name}@example.com`
      const c = await newSale({ customer_name: name, customer_email: email, beat_title: `Beat ${name}` })
      assert.equal(c.status, 200)
      const sale = c.data.sale
      const item = c.data.items[0].id
      for (const [slot, file, buf] of slots) assert.equal((await upload(sale.id, file, buf, { item_id: item, slot })).status, 200, `${slot} upload`)
      const body = slots.length ? { method: 'free' } : { method: 'free', no_files: true }
      const p = await api(`/api/admin/sales/${sale.id}/record-payment`, { method: 'POST', body })
      assert.equal(p.status, 200, JSON.stringify(p.data))
      assert.equal(p.data.sale.status, 'paid')
      const mails = emailsTo(email)
      assert.equal(mails.length, 1)
      const page = await fetchText(linkFrom(mails[0]))
      assert.equal(page.status, 200)
      return { sale, mail: mails[0], page }
    }
    // mp3 only: stems and artwork left empty, sends with no confirm and no error
    const mp3Only = await send('mp3only', [['mp3', 'only.mp3', mp3()]])
    assert.ok(mp3Only.page.text.includes('only.mp3'))
    assert.equal((mp3Only.page.text.match(/class="fname"/g) ?? []).length, 1)
    assert.ok(mp3Only.mail.body.html.includes('alt="Download your files"') && mp3Only.mail.body.text.includes('\nDownload your files: ') && mp3Only.mail.body.text.includes('\nMP3\n'))
    // each slot works alone
    const stemsOnly = await send('stemsonly', [['stems', 'only stems.zip', zip(1500)]])
    assert.ok(stemsOnly.page.text.includes('only stems.zip'))
    assert.equal((stemsOnly.page.text.match(/class="fname"/g) ?? []).length, 1)
    // artwork alone is not a file: it asks like an empty send, then goes out license-only with the cover shown
    const artOnly = (await newSale({ customer_name: 'artonly', customer_email: 'artonly@example.com', beat_title: 'Art Only' })).data
    assert.equal((await upload(artOnly.sale.id, 'only art.png', png(), { item_id: artOnly.items[0].id, slot: 'artwork' })).status, 200)
    const artAsk = await api(`/api/admin/sales/${artOnly.sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(artAsk.status, 409)
    assert.equal(artAsk.data.code, 'no_files')
    assert.equal((await api(`/api/admin/sales/${artOnly.sale.id}/record-payment`, { method: 'POST', body: { method: 'free', no_files: true } })).status, 200)
    const [artMail] = emailsTo('artonly@example.com')
    assert.equal(artMail.body.subject, 'Your files are ready')
    assert.ok(artMail.body.html.includes('alt="Download your files"') && artMail.body.text.includes('\nDownload your files: ') && artMail.body.html.includes('everything for your order is on your download page.'))
    assert.ok(artMail.body.html.includes('alt="cover art: Art Only"'), 'cover still shown in the email')
    const artPage = await fetchText(linkFrom(artMail))
    assert.ok(!artPage.text.includes('class="fname"') && !artPage.text.includes('only art.png'), 'no file rows')
    assert.ok(artPage.text.includes('<h1>your license.</h1>') && artPage.text.includes('alt="cover art for Art Only"'))
    // none: a 409 asks first (nothing sent, nothing changed); confirmed, it goes out license-only with working links
    const bare = (await newSale({ customer_name: 'nofiles', customer_email: 'nofiles@example.com', beat_title: 'Bare Beat' })).data.sale
    const ask = await api(`/api/admin/sales/${bare.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(ask.status, 409)
    assert.equal(ask.data.code, 'no_files')
    assert.equal(ask.data.error, 'no files uploaded: the customer gets the license only. send anyway?')
    assert.equal(emailsTo('nofiles@example.com').length, 0)
    const none = await api(`/api/admin/sales/${bare.id}/record-payment`, { method: 'POST', body: { method: 'free', no_files: true } })
    assert.equal(none.status, 200)
    const [m] = emailsTo('nofiles@example.com')
    assert.equal(emailsTo('nofiles@example.com').length, 1)
    // the email's one button opens the page that holds the license downloads
    assert.equal(m.body.subject, 'Your files are ready')
    assert.ok(m.body.html.includes('alt="Download your files"'))
    const url = linkFrom(m)
    assert.ok(m.body.text.includes(`\nDownload your files: ${url}\n`) && m.body.text.includes('everything for your order is on your download page.') && !/no files/.test(m.body.text))
    const page = await fetchText(url)
    assert.equal(page.status, 200)
    assert.ok(!page.text.includes('class="fname"'), 'no file rows')
    assert.ok(!/no files for this beat/i.test(page.text), 'no "missing files" message')
    assert.ok(page.text.includes('<h1>your license.</h1>') && page.text.includes('<span class="item-title">Bare Beat</span>') && page.text.includes('class="terms"'))
    const firstLine = none.data.sale.license_terms.split('\n')[0].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
    assert.ok(firstLine.length > 5 && page.text.includes(firstLine), 'the license copy is on the page')
    for (const ext of ['txt', 'pdf']) {
      assert.ok(page.text.includes(`/${ext}" download`))
      assert.equal((await fetch(`${url}/${ext}`)).status, 200)
      assert.equal((await fetch(`${url}/license.${ext}`)).status, 200, 'the named address still works for older emails')
    }
    for (const href of [...m.body.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]).filter((h) => h.includes('/d/'))) assert.equal((await fetch(href)).status, 200, href)
    // a stripe link with no files asks the same way, then works once confirmed
    const st = (await newSale({ customer_name: 'nofilesstripe', customer_email: 'nfs@example.com', beat_title: 'Bare Stripe', amount: '30', payment_method: 'stripe' })).data.sale
    const askLink = await api(`/api/admin/sales/${st.id}/stripe-link`, { method: 'POST', body: {} })
    assert.equal(askLink.status, 409)
    assert.equal(askLink.data.code, 'no_files')
    assert.match(askLink.data.error, /make the link anyway\?/)
    const link = await api(`/api/admin/sales/${st.id}/stripe-link`, { method: 'POST', body: { no_files: true } })
    assert.equal(link.status, 200)
    assert.equal(link.data.sale.status, 'awaiting_payment')
  })

  test('artwork is a display-only cover: admin preview, scoped cover address on the page and in the email, never a download', async () => {
    const art = readFileSync(join(ROOT, 'public', 'assets', 'email-logo.png')) // a real, decodable PNG
    const title = 'Cover "Art" <&> Beat'
    const c = await newSale({ customer_name: 'Art Fan', customer_email: 'art@example.com', beat_title: title })
    const sale = c.data.sale
    const item = c.data.items[0].id
    const up = await upload(sale.id, 'cover.png', art, { item_id: item, slot: 'artwork' })
    assert.equal(up.status, 200)
    assert.equal((await upload(sale.id, 'track.mp3', mp3(), { item_id: item, slot: 'mp3' })).status, 200)
    const d = (await api(`/api/admin/sales/${sale.id}`)).data
    const files = d.items[0].files
    const png = files.find((f) => f.slot === 'artwork')
    const audio = files.find((f) => f.slot === 'mp3')
    // admin detail: image artwork gets an admin-only preview url; other files get none; no download token anywhere
    assert.equal(png.preview_url, `/api/admin/sales/${sale.id}/files/${png.id}/preview`)
    assert.equal(audio.preview_url, null)
    assert.ok(!JSON.stringify(d.items).includes('/d/'), 'no customer download link in the file list')

    // the preview: the exact image, inline, private, sandboxed, and not counted as a download
    const r = await fetch(site.base + png.preview_url, { headers: { Cookie: cookie } })
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('content-type'), 'image/png')
    assert.match(r.headers.get('content-disposition'), /^inline; filename="cover\.png"/)
    assert.equal(r.headers.get('cache-control'), 'private, no-store')
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(art))
    assert.equal((await fetch(site.base + png.preview_url, { method: 'HEAD', headers: { Cookie: cookie } })).status, 200)
    // auth: no cookie, a forged cookie, the wrong sale, a non-image file, a bad id -> nothing served
    assert.equal((await fetch(site.base + png.preview_url)).status, 401)
    assert.equal((await fetch(site.base + png.preview_url, { headers: { Cookie: 'koast_admin=eyJleHAiOjk5OTk5OTk5OTl9.forged' } })).status, 401)
    assert.equal((await fetch(`${site.base}/api/admin/sales/${freeSale.id}/files/${png.id}/preview`, { headers: { Cookie: cookie } })).status, 404)
    assert.equal((await fetch(`${site.base}/api/admin/sales/${sale.id}/files/${audio.id}/preview`, { headers: { Cookie: cookie } })).status, 404)
    assert.equal((await fetch(`${site.base}/api/admin/sales/${sale.id}/files/f_nope/preview`, { headers: { Cookie: cookie } })).status, 404)

    // paid: artwork is the beat's cover, shown through a scoped image-only address; never a listed or downloadable file
    assert.equal((await api(`/api/admin/sales/${sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })).status, 200)
    const [m] = emailsTo('art@example.com')
    const link = linkFrom(m)
    const token = link.split('/d/')[1]
    const page = await fetchText(link)
    const esc = 'Cover &quot;Art&quot; &lt;&amp;&gt; Beat'
    const cov = page.text.match(/<span class="cover"><img src="(\/cover\/(f_[0-9a-f]{24})\/([A-Za-z0-9_-]{43}))" width="112" height="112" alt="cover art for ([^"]*)" decoding="async" onerror="this.style.visibility='hidden'"><\/span>/)
    assert.ok(cov, 'cover on the page')
    const [, coverPath, coverFile, sig, alt] = cov
    assert.equal(coverFile, png.id)
    assert.equal(alt, esc, 'alt is escaped')
    assert.ok(page.text.includes(`<span class="item-title">${esc}</span>`))
    assert.ok(!page.text.includes('cover.png') && !page.text.includes(`/d/${token}/${png.id}`), 'not in the file list')
    assert.equal((page.text.match(/class="fname"/g) ?? []).length, 1, 'only the mp3 is a file')
    assert.ok(page.text.includes('<h1>your files.</h1>'))
    // the email shows the same cover (absolute), with alt text, and counts one file
    assert.ok(m.body.html.includes(`<img src="${site.base}${coverPath}" width="104" height="104" alt="cover art: ${esc}"`))
    assert.equal(m.body.subject, 'Your files are ready')
    // the cover: the exact image, inline, private, sandboxed, embeddable by mail clients, not counted as a download
    const view = await fetch(site.base + coverPath)
    assert.equal(view.status, 200)
    assert.equal(view.headers.get('content-type'), 'image/png')
    assert.match(view.headers.get('content-disposition'), /^inline;/)
    assert.equal(view.headers.get('cache-control'), 'private, no-store')
    assert.equal(view.headers.get('content-security-policy'), "default-src 'none'; sandbox")
    assert.equal(view.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(view.headers.get('cross-origin-resource-policy'), 'cross-origin')
    assert.ok(Buffer.from(await view.arrayBuffer()).equals(art))
    assert.equal((await fetch(site.base + coverPath, { method: 'HEAD' })).status, 200)
    // artwork can't be downloaded with the customer's link, inline or as an attachment
    assert.equal((await fetch(`${link}/${png.id}`)).status, 404, 'artwork download refused')
    assert.equal((await fetch(`${link}/${png.id}?view=1`)).status, 404, 'old inline route gone')
    // the cover address is scoped: not another file, not another sale, not a download token, not tampered
    assert.equal((await fetch(`${site.base}/cover/${audio.id}/${sig}`)).status, 404, 'same sig, the mp3')
    const freeFiles = (await api(`/api/admin/sales/${freeSale.id}`)).data.files
    for (const f of freeFiles) assert.equal((await fetch(`${site.base}/cover/${f.id}/${sig}`)).status, 404, `another sale's ${f.filename}`)
    assert.equal((await fetch(`${site.base}/d/${sig}`)).status, 404, 'not a download token')
    assert.equal((await fetch(`${site.base}/d/${sig}/${audio.id}`)).status, 404)
    assert.equal((await fetch(`${site.base}/d/${sig}/license.txt`)).status, 404)
    assert.equal((await fetch(`${site.base}/cover/${png.id}/${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`)).status, 404, 'tampered')
    assert.equal((await fetch(`${site.base}/cover/${png.id}/${token}`)).status, 404, 'the download token is not a cover sig')
    assert.equal((await fetch(`${site.base}/cover/${png.id}/${sig}`, { method: 'POST' })).status, 405)
    const counts = (await api(`/api/admin/sales/${sale.id}`)).data.files
    assert.deepEqual(counts.map((f) => f.downloads), [0, 0], 'covers and refusals are not downloads')

    // a new link (replaced) retires the old cover address; the new page carries a new one that works
    const nl = await api(`/api/admin/sales/${sale.id}/new-link`, { method: 'POST', body: {} })
    assert.equal(nl.status, 200)
    assert.equal((await fetch(site.base + coverPath)).status, 404, 'old cover address dead after a new link')
    const page2 = await fetchText(nl.data.sale.download_url)
    const coverPath2 = page2.text.match(/<span class="cover"><img src="([^"]+)"/)[1]
    assert.notEqual(coverPath2, coverPath)
    assert.equal((await fetch(site.base + coverPath2)).status, 200)
    // revoked: the cover goes with the downloads; the admin preview stays (admin cookie)
    assert.equal((await api(`/api/admin/sales/${sale.id}/revoke`, { method: 'POST', body: {} })).status, 200)
    assert.equal((await fetch(site.base + coverPath2)).status, 404)
    assert.equal((await fetch(site.base + png.preview_url, { headers: { Cookie: cookie } })).status, 200, 'the admin still sees it')
  })

  test('artwork fallbacks: no artwork, an image that will not load, an object missing from storage', async () => {
    // no artwork: no thumbnail on the page (and the license-only flow is untouched)
    const plain = (await newSale({ customer_name: 'No Art', customer_email: 'noart@example.com', beat_title: 'Plain' })).data
    assert.equal((await upload(plain.sale.id, 'p.mp3', mp3(), { item_id: plain.items[0].id, slot: 'mp3' })).status, 200)
    assert.equal((await api(`/api/admin/sales/${plain.sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })).status, 200)
    const page = await fetchText(linkFrom(emailsTo('noart@example.com')[0]))
    assert.ok(!page.text.includes('class="cover"') && !page.text.includes('/cover/'))
    assert.ok(page.text.includes('<span class="item-title">Plain</span>'))
    assert.ok(!emailsTo('noart@example.com')[0].body.html.includes('cover art'), 'no cover in the email either')
    // stored object gone: the preview answers 404 (the UI then shows an empty tile), never a 500
    const gone = (await newSale({ customer_name: 'Gone Art', customer_email: 'gone@example.com', beat_title: 'Gone' })).data
    const g = await upload(gone.sale.id, 'gone.png', png(), { item_id: gone.items[0].id, slot: 'artwork' })
    d1(`UPDATE sale_files SET r2_key = 'sales/missing/object.png' WHERE id = '${g.file.id}'`)
    const url = (await api(`/api/admin/sales/${gone.sale.id}`)).data.items[0].files[0].preview_url
    assert.equal((await fetch(site.base + url, { headers: { Cookie: cookie } })).status, 404)
  })

  /* ---- delete, duplicate, save draft ---- */

  /** Does the local R2 bucket hold this object? (wrangler reads the same persisted state the site uses) */
  const r2Has = (key) => {
    try {
      execFileSync('npx', ['wrangler', 'r2', 'object', 'get', `koast-studio-deliveries/${key}`, '--local', '--persist-to', state, '--pipe'], {
        cwd: ROOT,
        env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
        stdio: 'pipe',
      })
      return true
    } catch {
      return false
    }
  }
  const remove = (id, confirm, extra = {}) => api(`/api/admin/sales/${id}`, { method: 'DELETE', body: confirm === undefined ? {} : { confirm }, ...extra })
  const duplicate = (id, include_files) => api(`/api/admin/sales/${id}/duplicate`, { method: 'POST', body: include_files === undefined ? {} : { include_files } })
  const rowsOf = (id) => ({
    sales: d1json(`SELECT COUNT(*) AS n FROM sales WHERE id = '${id}'`)[0].n,
    items: d1json(`SELECT COUNT(*) AS n FROM sale_items WHERE sale_id = '${id}'`)[0].n,
    files: d1json(`SELECT COUNT(*) AS n FROM sale_files WHERE sale_id = '${id}'`)[0].n,
    events: d1json(`SELECT COUNT(*) AS n FROM sale_events WHERE sale_id = '${id}'`)[0].n,
  })
  /** A local test sale numbered KST-403 (the real KST-403 lives in production and is never touched by these tests). */
  const fake403 = async () => {
    const existing = d1json("SELECT id FROM sales WHERE order_no = 'KST-403'")
    if (existing.length) return existing[0].id
    const s = (await newSale({ customer_name: 'Protected Fixture', customer_email: 'protected@example.com', beat_title: 'Fixture Beat' })).data.sale
    d1(`UPDATE sales SET order_no = 'KST-403' WHERE id = '${s.id}'`)
    return s.id
  }

  test('delete: admin only, same-origin, needs the order number typed back; a wrong or missing confirmation deletes nothing', async () => {
    const s = (await newSale({ customer_name: 'Delete Guard', customer_email: 'delguard@example.com', beat_title: 'Guard Beat' })).data.sale
    const before = rowsOf(s.id)
    // no login: refused by the admin middleware before any sale code runs
    const anon = await api(`/api/admin/sales/${s.id}`, { method: 'DELETE', body: { confirm: s.order }, auth: false })
    assert.equal(anon.status, 401)
    // a forged cookie is no login either
    const forged = await api(`/api/admin/sales/${s.id}`, { method: 'DELETE', body: { confirm: s.order }, auth: false, headers: { Cookie: `${cookie.slice(0, cookie.indexOf('='))}=forged.token` } })
    assert.equal(forged.status, 401)
    // another site can't post it with the admin's cookie
    const cross = await remove(s.id, s.order, { headers: { Origin: 'https://evil.example' } })
    assert.equal(cross.status, 403)
    // nor when its browser leaves Origin off but says (Sec-Fetch-Site) the request is from another site
    const blind = await remove(s.id, s.order, { headers: { 'Sec-Fetch-Site': 'cross-site' } })
    assert.equal(blind.status, 403)
    assert.equal((await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'X' }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
    assert.equal((await api('/api/admin/login', { method: 'POST', body: { password: 'x' }, auth: false, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
    // no confirmation, a wrong one, the wrong case of another order, an empty body: 422 / 415, nothing deleted
    assert.equal((await remove(s.id)).status, 422)
    const wrong = await remove(s.id, 'KST-000')
    assert.equal(wrong.status, 422)
    assert.equal(wrong.data.code, 'confirm')
    assert.match(wrong.data.error, new RegExp(`type ${s.order} to confirm\\. deleting a sale can’t be undone\\.`))
    assert.equal((await remove(s.id, true)).status, 422)
    assert.equal((await api(`/api/admin/sales/${s.id}`, { method: 'DELETE' })).status, 415, 'no body at all')
    assert.deepEqual(rowsOf(s.id), before, 'still all there')
    assert.equal((await api(`/api/admin/sales/${s.id}`)).status, 200)
    // the right number: gone, every row
    const ok = await remove(s.id, s.order)
    assert.equal(ok.status, 200)
    assert.deepEqual(ok.data, { ok: true, deleted: s.order, files: { removed: 0, kept_shared: 0 } })
    assert.deepEqual(rowsOf(s.id), { sales: 0, items: 0, files: 0, events: 0 })
    assert.equal((await api(`/api/admin/sales/${s.id}`)).status, 404)
    assert.equal((await remove(s.id, s.order)).status, 404, 'deleting twice: not found')
  })

  test('delete: KST-403 can never be deleted, even by a crafted request; it is left exactly as it was', async () => {
    const id = await fake403()
    const snap = () => JSON.stringify([d1json(`SELECT * FROM sales WHERE id = '${id}'`), d1json(`SELECT * FROM sale_items WHERE sale_id = '${id}' ORDER BY id`), d1json(`SELECT * FROM sale_files WHERE sale_id = '${id}' ORDER BY id`), d1json(`SELECT * FROM sale_events WHERE sale_id = '${id}' ORDER BY id`)])
    const before = snap()
    const view = await api(`/api/admin/sales/${id}`)
    assert.equal(view.data.sale.order, 'KST-403')
    assert.equal(view.data.sale.protected, true)
    for (const body of [{ confirm: 'KST-403' }, { confirm: 'kst-403' }, {}, { confirm: 'KST-403', force: true }]) {
      const r = await api(`/api/admin/sales/${id}`, { method: 'DELETE', body })
      assert.equal(r.status, 403, JSON.stringify(body))
      assert.equal(r.data.code, 'protected')
      assert.equal(r.data.error, 'KST-403 is protected: it can’t be deleted.')
    }
    assert.equal(snap(), before, 'not deleted and not changed (no event logged either)')
    // any other sale says it isn't protected
    const other = (await newSale({ customer_name: 'Not Protected', customer_email: 'np@example.com' })).data.sale
    assert.equal(other.protected, false)
  })

  test('duplicate: a new independent draft with the customer, beats, licenses, value prices and payment details; nothing of the original’s progress', async () => {
    const c = await api('/api/admin/sales', {
      method: 'POST',
      body: {
        customer_name: 'Repeat Customer',
        customer_email: 'repeat@example.com',
        items: [
          { beat_title: 'Repeat One', beat_ref: 'bs-111', license_type: 'unlimited', custom_terms: 'no radio edits.', value_price: '250' },
          { beat_title: 'Repeat Two', beat_ref: '', license_type: 'lease', custom_terms: '', value_price: '' },
        ],
        amount: '0',
        payment_method: 'other',
        payment_label: 'Studio Time',
        notes: 'private: met at the session',
      },
    })
    assert.equal(c.status, 200)
    const src = c.data
    await upload(src.sale.id, 'one.mp3', mp3(), { item_id: src.items[0].id, slot: 'mp3' })
    // deliver the original: paid, emailed, linked
    const paid = await api(`/api/admin/sales/${src.sale.id}/record-payment`, { method: 'POST', body: { method: 'other', payment_label: 'Studio Time', payment_ref: 'REF-ORIG-1', no_files: true } })
    assert.equal(paid.status, 200, JSON.stringify(paid.data))
    assert.equal(paid.data.sale.status, 'paid')
    const origRow = JSON.stringify(d1json(`SELECT * FROM sales WHERE id = '${src.sale.id}'`))
    const origEvents = rowsOf(src.sale.id).events
    const mails = mock.emails.length
    const stripeCalls = mock.stripe.length

    const r = await duplicate(src.sale.id)
    assert.equal(r.status, 200)
    const d = r.data
    // new identity, draft, unpaid, unsent
    assert.notEqual(d.sale.id, src.sale.id)
    assert.match(d.sale.order, /^KST-\d{3}$/)
    assert.notEqual(d.sale.order, src.sale.order)
    assert.equal(d.duplicated_from, src.sale.order)
    assert.equal(d.files_copied, 0)
    assert.equal(d.sale.status, 'draft')
    assert.equal(d.sale.download_url, null)
    assert.equal(d.sale.payment_url, null)
    const row = d1json(`SELECT * FROM sales WHERE id = '${d.sale.id}'`)[0]
    for (const k of ['paid_at', 'closed_at', 'stripe_link_id', 'stripe_link_url', 'stripe_session_id', 'stripe_payment_intent', 'token_hash', 'access_revoked_at', 'email_sent_at', 'email_error', 'stripe_price_id']) assert.equal(row[k], null, k)
    assert.equal(row.payment_ref, '', 'no transaction reference')
    assert.equal(row.email_count, 0)
    assert.equal(row.email_attempts, 0)
    assert.equal(row.token_version, 0)
    assert.equal(row.notes, '', 'private notes stay on the original')
    assert.ok(row.created_at > JSON.parse(origRow)[0].created_at, 'its own timestamps')
    // customer + payment details
    assert.equal(d.sale.customer_name, 'Repeat Customer')
    assert.equal(d.sale.customer_email, 'repeat@example.com')
    assert.equal(d.sale.payment_method, 'other')
    assert.equal(d.sale.payment_label, 'Studio Time')
    assert.equal(d.sale.amount_cents, 0)
    // beats, licenses, value prices
    assert.deepEqual(
      d.items.map((it) => [it.beat_title, it.beat_ref, it.license_type, it.license_name, it.custom_terms, it.value_cents]),
      src.items.map((it) => [it.beat_title, it.beat_ref, it.license_type, it.license_name, it.custom_terms, it.value_cents]),
    )
    assert.equal(d.items[0].value_cents, 25000)
    assert.ok(d.items.every((it, i) => it.id !== src.items[i].id && it.files.length === 0), 'new beat rows, no files by default')
    // the license names the new order, never the old one
    // (an earlier test may have edited a template to one without the order number: then neither copy names one)
    d.items.forEach((it, i) => {
      assert.ok(!it.license_terms.includes(src.sale.order), 'never the old order number')
      if (src.items[i].license_terms.includes(src.sale.order)) assert.ok(it.license_terms.includes(d.sale.order), 'filled for the new order')
      else assert.equal(it.license_terms, src.items[i].license_terms)
    })
    assert.ok(d.items.some((it) => it.license_terms.includes(d.sale.order)), 'at least the unlimited license names the new order')
    // timeline: only its own creation + where it came from
    const ev = d1json(`SELECT type, detail FROM sale_events WHERE sale_id = '${d.sale.id}' ORDER BY id`)
    assert.deepEqual(ev.map((e) => e.type), ['created', 'duplicated'])
    assert.equal(ev[1].detail, `copied from ${src.sale.order} · files not included`)
    assert.equal(d1json(`SELECT COUNT(*) AS n FROM sale_files WHERE sale_id = '${d.sale.id}'`)[0].n, 0)
    // nothing sent, no stripe call, the original untouched
    assert.equal(mock.emails.length, mails, 'no email')
    assert.equal(mock.stripe.length, stripeCalls, 'no stripe call')
    assert.equal(JSON.stringify(d1json(`SELECT * FROM sales WHERE id = '${src.sale.id}'`)), origRow)
    assert.equal(rowsOf(src.sale.id).events, origEvents)
    // it is an ordinary draft: editable, in the drafts filter, deletable on its own
    const listed = (await api(`/api/admin/sales?status=draft&q=${d.sale.order}`)).data.sales
    assert.equal(listed.length, 1)
    assert.equal((await api(`/api/admin/sales/${d.sale.id}`, { method: 'PATCH', body: { notes: 'repeat order' } })).data.sale.status, 'draft')
  })

  test('duplicate with files: off by default, shared when asked; deleting either sale never breaks the other’s files; storage is cleaned once nothing uses an object', async () => {
    const art = readFileSync(join(ROOT, 'public', 'assets', 'email-logo.png'))
    const a = (await newSale({ customer_name: 'Files Original', customer_email: 'filesorig@example.com', beat_title: 'Files Beat' })).data
    const it = a.items[0].id
    assert.equal((await upload(a.sale.id, 'files.mp3', mp3(), { item_id: it, slot: 'mp3' })).status, 200)
    assert.equal((await upload(a.sale.id, 'files.png', art, { item_id: it, slot: 'artwork' })).status, 200)
    const keysOf = (id) => d1json(`SELECT r2_key, filename, kind, slot, item_id, downloads, status FROM sale_files WHERE sale_id = '${id}' ORDER BY filename`)
    const aKeys = keysOf(a.sale.id)
    assert.equal(aKeys.length, 2)
    assert.ok(aKeys.every((f) => r2Has(f.r2_key)))

    // default (no option, or false): no files
    assert.equal((await duplicate(a.sale.id)).data.files_copied, 0)
    const none = (await duplicate(a.sale.id, false)).data
    assert.equal(none.files_copied, 0)
    assert.equal(keysOf(none.sale.id).length, 0)
    // asked: each ready file on the matching new beat, the same stored object (no copy), fresh counters
    const b = (await duplicate(a.sale.id, true)).data
    assert.equal(b.files_copied, 2)
    const bKeys = keysOf(b.sale.id)
    assert.deepEqual(bKeys.map((f) => [f.r2_key, f.filename, f.kind, f.slot, f.downloads, f.status]), aKeys.map((f) => [f.r2_key, f.filename, f.kind, f.slot, 0, 'ready']))
    assert.ok(bKeys.every((f) => f.item_id === b.items[0].id), 'on the new beat')
    assert.equal(b.items[0].files.length, 2)
    assert.equal(d1json(`SELECT detail FROM sale_events WHERE sale_id = '${b.sale.id}' AND type = 'duplicated'`)[0].detail, `copied from ${a.sale.order} · 2 files included (shared with ${a.sale.order})`)

    // removing a shared file from the copy keeps the object for the original
    const bArt = b.items[0].files.find((f) => f.slot === 'artwork')
    assert.equal((await api(`/api/admin/sales/${b.sale.id}/files/${bArt.id}`, { method: 'DELETE' })).status, 200)
    const artKey = aKeys.find((f) => f.slot === 'artwork').r2_key
    assert.ok(r2Has(artKey), 'still stored: the original uses it')
    const aArt = (await api(`/api/admin/sales/${a.sale.id}`)).data.items[0].files.find((f) => f.slot === 'artwork')
    assert.equal((await api(aArt.preview_url)).status, 200, 'the original’s artwork still loads')

    // delete the original: the shared mp3 stays for the copy; the artwork only the original used is removed
    const delA = await remove(a.sale.id, a.sale.order)
    assert.equal(delA.status, 200)
    assert.deepEqual(delA.data.files, { removed: 1, kept_shared: 1 })
    const mp3Key = aKeys.find((f) => f.slot === 'mp3').r2_key
    assert.ok(r2Has(mp3Key), 'the copy still has its mp3')
    assert.ok(!r2Has(artKey), 'no orphan: the object nobody uses is gone')
    // the copy still delivers: pay it and download the shared file
    const paid = await api(`/api/admin/sales/${b.sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(paid.status, 200, JSON.stringify(paid.data))
    const page = await fetchText(paid.data.sale.download_url)
    const href = page.text.match(/href="(\/d\/[^"]+\/f_[0-9a-f]{24})"/)?.[1]
    assert.ok(href, 'a file link on the copy’s download page')
    assert.equal((await fetch(site.base + href)).status, 200, 'the shared file downloads from the copy')
    // and deleting the copy too cleans the last object
    const delB = await remove(b.sale.id, b.sale.order)
    assert.deepEqual(delB.data.files, { removed: 1, kept_shared: 0 })
    assert.ok(!r2Has(mp3Key))
    // the other (file-less) copies are unaffected
    assert.equal((await api(`/api/admin/sales/${none.sale.id}`)).status, 200)
  })

  test('delete: a pending stripe link is switched off first; if that fails nothing is deleted', async () => {
    const s = (await newSale({ customer_name: 'Stripe Delete', customer_email: 'stripedel@example.com', beat_title: 'Link Beat', amount: '60', payment_method: 'stripe' })).data.sale
    const link = await api(`/api/admin/sales/${s.id}/stripe-link`, { method: 'POST', body: { no_files: true } })
    assert.equal(link.status, 200, JSON.stringify(link.data))
    assert.equal(link.data.sale.status, 'awaiting_payment')
    mock.failDeactivate = true
    try {
      const r = await remove(s.id, s.order)
      assert.equal(r.status, 502)
      assert.match(r.data.error, /couldn't switch off the stripe link, so nothing was deleted/)
      assert.equal(rowsOf(s.id).sales, 1)
    } finally {
      mock.failDeactivate = false
    }
    const before = mock.stripe.length
    assert.equal((await remove(s.id, s.order)).status, 200)
    assert.ok(mock.stripe.slice(before).some((c) => /payment_links\//.test(c.path ?? c.url ?? '') && (c.params?.active ?? c.body?.active) === 'false'), 'the link was deactivated')
    assert.equal(rowsOf(s.id).sales, 0)
  })

  test('save draft: creating and saving a draft never sends, pays, links or delivers', async () => {
    const mails = mock.emails.length
    const stripeCalls = mock.stripe.length
    const c = await newSale({ customer_name: 'Draft Only', customer_email: 'draftonly@example.com', beat_title: 'Draft Beat', amount: '40', payment_method: 'zelle' })
    assert.equal(c.status, 200)
    const id = c.data.sale.id
    for (const body of [{ notes: 'first pass' }, { customer_email: 'draftonly2@example.com' }, { amount: '45', payment_method: 'venmo' }]) {
      const r = await api(`/api/admin/sales/${id}`, { method: 'PATCH', body })
      assert.equal(r.status, 200)
      assert.equal(r.data.sale.status, 'draft')
    }
    const row = d1json(`SELECT status, paid_at, token_hash, email_count, stripe_link_id FROM sales WHERE id = '${id}'`)[0]
    assert.deepEqual(row, { status: 'draft', paid_at: null, token_hash: null, email_count: 0, stripe_link_id: null })
    assert.equal(mock.emails.length, mails)
    assert.equal(mock.stripe.length, stripeCalls)
    const saved = (await api(`/api/admin/sales/${id}`)).data.sale
    assert.equal(saved.notes, 'first pass')
    assert.equal(saved.customer_email, 'draftonly2@example.com')
    assert.equal(saved.amount_cents, 4500)
  })

  test('admin ui (real browser): save draft with saving / saved / error states, duplicate opens the new draft, delete asks for the order number, KST-403 shows no delete', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const pid = await fake403()
    const browser = await chromium.launch()
    const mails = mock.emails.length
    try {
      const name = cookie.slice(0, cookie.indexOf('='))
      const value = cookie.slice(cookie.indexOf('=') + 1)
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      await ctx.addCookies([{ name, value, url: site.base }])
      const pg = await ctx.newPage()
      pg.on('dialog', (dlg) => dlg.accept())
      const sales = pg.locator('#admin-sales')
      const field = (l) => sales.getByLabel(l, { exact: true })
      const who = `ui${Date.now().toString(36)}`

      // new sale: the action is "save draft"; a refused save says "not saved" and keeps the form
      await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
      await pg.evaluate(() => localStorage.clear())
      await sales.getByRole('button', { name: 'new sale' }).click()
      await field('name').fill(`${who} Buyer`)
      await field('title').fill(`${who} beat`)
      await field('method').selectOption('zelle')
      await field('amount (usd)').fill('30')
      await sales.locator('[data-save-state="unsaved"]').waitFor()
      assert.match(await sales.locator('[data-save-state="unsaved"]').textContent(), /not saved yet · kept on this device/)
      await sales.getByRole('button', { name: 'save draft' }).click() // no email yet: refused
      await sales.locator('[data-save-state="error"]').waitFor()
      assert.match(await sales.locator('[data-save-state="error"]').textContent(), /^draft not saved: check the marked fields\.$/)
      assert.equal(await field('name').inputValue(), `${who} Buyer`, 'nothing lost')
      assert.equal((await api(`/api/admin/sales?q=${who}`)).data.sales.length, 0)
      // saving: the button says so while it runs, then the draft opens with "draft saved"
      await field('email').fill(`${who}@example.com`)
      let release
      const held = new Promise((r) => (release = r))
      await pg.route('**/api/admin/sales', async (route) => {
        if (route.request().method() === 'POST') await held
        await route.continue()
      })
      await sales.getByRole('button', { name: 'save draft' }).click()
      await sales.getByRole('button', { name: 'saving draft…' }).waitFor()
      release()
      await sales.locator('.sale-title').waitFor()
      await pg.unroute('**/api/admin/sales')
      const flash = await sales.textContent()
      assert.match(flash, /draft saved as KST-\d{3}\. nothing was sent and it isn’t paid/)
      const made = (await api(`/api/admin/sales?q=${who}`)).data.sales
      assert.equal(made.length, 1)
      assert.equal(made[0].status, 'draft')

      // in the draft: edits read "unsaved changes" until saved; a failed save says so and keeps the edit
      const state = () => sales.locator('[data-save-state]').getAttribute('data-save-state')
      assert.equal(await state(), 'clean')
      await field('private notes').fill('call back friday')
      assert.equal(await state(), 'unsaved')
      assert.match(await sales.locator('[data-save-state]').textContent(), /unsaved changes/)
      await pg.route(`**/api/admin/sales/${made[0].id}`, (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'something went wrong. try again.' }) }) : route.continue()))
      await sales.getByRole('button', { name: 'save draft' }).click()
      await pg.waitForFunction(() => document.querySelector('#admin-sales [data-save-state]')?.getAttribute('data-save-state') === 'error')
      assert.match(await sales.locator('[data-save-state]').textContent(), /not saved: something went wrong\. try again\. your edits are still here\./)
      assert.equal(await field('private notes').inputValue(), 'call back friday')
      assert.notEqual((await api(`/api/admin/sales/${made[0].id}`)).data.sale.notes, 'call back friday', 'really not saved')
      await pg.unroute(`**/api/admin/sales/${made[0].id}`)
      await sales.getByRole('button', { name: 'save draft' }).click()
      await pg.waitForFunction(() => document.querySelector('#admin-sales [data-save-state]')?.getAttribute('data-save-state') === 'saved')
      assert.match(await sales.locator('[data-save-state]').textContent(), /draft saved · nothing was sent/)
      const after = (await api(`/api/admin/sales/${made[0].id}`)).data.sale
      assert.equal(after.notes, 'call back friday')
      assert.equal(after.status, 'draft')

      // duplicate: files off by default; opens the new draft, clearly named
      assert.equal(await sales.locator('[data-include-files]').isChecked(), false)
      await sales.getByRole('button', { name: 'duplicate as new draft' }).click()
      await pg.waitForFunction((o) => !document.querySelector('#admin-sales .t-label')?.textContent?.startsWith(o), made[0].order)
      const label = await sales.locator('.t-label').first().textContent()
      const copyOrder = label.match(/KST-\d{3}/)[0]
      assert.notEqual(copyOrder, made[0].order)
      assert.match(label, /· draft$/)
      assert.match(await sales.textContent(), new RegExp(`new draft ${copyOrder}, copied from ${made[0].order}, no files\\. review it before sending\\.`))

      // delete the copy: names it, says it can't be undone, only goes once the number is typed
      await sales.getByRole('button', { name: 'delete sale' }).click()
      const dlg = pg.locator(`[data-delete-dialog="${copyOrder}"]`)
      await dlg.waitFor()
      assert.match(await dlg.textContent(), new RegExp(`delete ${copyOrder}\\?\\s*${who} Buyer · ${who} beat\\.[\\s\\S]*this can’t be undone`))
      const go = dlg.getByRole('button', { name: `delete ${copyOrder}` })
      assert.equal(await go.isDisabled(), true)
      await dlg.locator('[data-delete-confirm]').fill('KST-000')
      assert.equal(await go.isDisabled(), true)
      await dlg.getByRole('button', { name: 'go back' }).click()
      assert.equal(await dlg.count(), 0)
      assert.equal((await api(`/api/admin/sales?q=${copyOrder}`)).data.sales.length, 1, 'going back deletes nothing')
      await sales.getByRole('button', { name: 'delete sale' }).click()
      assert.match(await dlg.textContent(), new RegExp(`the delete button turns on once ${copyOrder} is typed exactly`))
      await dlg.locator('[data-delete-confirm]').fill('KST-00')
      await dlg.locator('[data-delete-confirm]').press('Enter') // not the number yet: nothing happens
      assert.equal(await dlg.count(), 1)
      assert.equal((await api(`/api/admin/sales?q=${copyOrder}`)).data.sales.length, 1)
      await dlg.locator('[data-delete-confirm]').fill(copyOrder)
      await dlg.locator('[data-delete-confirm]').press('Enter') // the number: enter deletes
      await sales.locator('[data-flash="list"]').waitFor()
      assert.match(await sales.locator('[data-flash="list"]').textContent(), new RegExp(`^deleted ${copyOrder}\\. 0 files removed from storage\\.$`))
      assert.equal((await api(`/api/admin/sales?q=${copyOrder}`)).data.sales.length, 0)

      // a confirm that undoes something starts on "go back": a stray enter never revokes
      const paidUp = await api(`/api/admin/sales/${made[0].id}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })
      assert.equal(paidUp.status, 200, JSON.stringify(paidUp.data))
      await pg.goto(`${site.base}/admin?v=${Date.now()}#sales/${made[0].id}`)
      await sales.getByRole('button', { name: 'revoke' }).click()
      const ask = pg.locator('dialog.sale-confirm[open]')
      await ask.waitFor()
      assert.equal(await pg.evaluate(() => document.activeElement?.textContent), 'go back')
      await pg.keyboard.press('Enter')
      await ask.waitFor({ state: 'detached' })
      assert.equal((await api(`/api/admin/sales/${made[0].id}`)).data.sale.access, 'open', 'not revoked')

      // KST-403: no delete action, a clear reason instead
      await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
      await sales.getByRole('button', { name: /open KST-403, / }).click()
      await sales.locator('[data-delete-protected]').waitFor()
      assert.equal(await sales.locator('[data-delete-protected]').textContent(), 'KST-403 is protected: it can’t be deleted.')
      assert.equal(await sales.getByRole('button', { name: 'delete sale' }).count(), 0)
      assert.equal(rowsOf(pid).sales, 1)
      assert.equal(mock.emails.length, mails + 1, 'only the payment recorded on purpose (via the api) emailed: saving, duplicating, deleting and the dismissed revoke sent nothing')
      await ctx.close()
    } finally {
      await browser.close()
    }
  })

  test('admin navigation (real browser): lands on the overview, says where you are, deep links and back work, unsaved sale edits ask before leaving, public pages untouched', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const s = (await newSale({ customer_name: 'Nav Walker', customer_email: 'navwalker@example.com', beat_title: 'Nav Beat', amount: '25', payment_method: 'zelle' })).data.sale
    const browser = await chromium.launch()
    try {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      await ctx.addCookies([{ name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: site.base }])
      const pg = await ctx.newPage()
      const errors = []
      pg.on('pageerror', (e) => errors.push(String(e)))
      // no hash: the overview, marked current in the nav
      await pg.goto(`${site.base}/admin?v=${Date.now()}`)
      const ov = pg.locator('#admin-overview')
      await ov.getByRole('heading', { name: 'overview.' }).waitFor()
      assert.equal(await pg.locator('[data-tab-link="overview"]').getAttribute('aria-current'), 'page')
      // grouped nav, every section reachable
      for (const tab of ['overview', 'home', 'beats', 'sounds', 'music', 'about', 'contact', 'messages', 'sales', 'settings']) assert.equal(await pg.locator(`[data-tab-link="${tab}"]`).count(), 1, tab)
      // needs you: the draft count goes straight to the drafts filter
      await ov.locator('[data-overview="todo"]').getByRole('button', { name: /draft sales? not sent yet/ }).click()
      await pg.waitForFunction(() => location.hash === '#sales')
      await pg.locator('#admin-sales [data-filter="draft"][aria-pressed="true"]').waitFor()
      // a section says where you are, with a way back
      await pg.locator('[data-tab-link="music"]').click()
      const crumbs = pg.locator('#admin-music .admin-crumbs')
      assert.equal(norm(await crumbs.textContent()), 'overviewsite pagesmusic')
      assert.equal(await crumbs.locator('[aria-current="page"]').textContent(), 'music')
      await crumbs.getByRole('link', { name: 'overview' }).click()
      await ov.waitFor({ state: 'visible' })
      // deep link to a sale, the crumb names it; back returns to where you were
      await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
      await pg.getByRole('button', { name: new RegExp(`open ${s.order}, `) }).click()
      await pg.waitForFunction((id) => location.hash === `#sales/${id}`, s.id)
      assert.equal(await pg.locator('#admin-sales .admin-crumbs [aria-current="page"]').textContent(), s.order)
      await pg.goBack()
      await pg.locator('#admin-sales [data-sale]').first().waitFor()
      await pg.goForward()
      await pg.locator('#admin-sales .sale-title').waitFor()
      await pg.reload()
      await pg.locator('#admin-sales .sale-title').waitFor()
      // unsaved notes: leaving asks; saying no keeps the edit, saying yes leaves
      await pg.locator('#admin-sales').getByLabel('private notes', { exact: true }).fill('do not lose this')
      let asked = 0
      pg.once('dialog', (d) => (asked++, assert.match(d.message(), new RegExp(`${s.order} has unsaved changes`)), d.dismiss()))
      await pg.locator('[data-tab-link="home"]').click()
      assert.equal(asked, 1)
      assert.equal(await pg.locator('#admin-sales').isVisible(), true, 'stayed on the sale')
      assert.equal(await pg.locator('#admin-sales').getByLabel('private notes', { exact: true }).inputValue(), 'do not lose this')
      pg.once('dialog', (d) => (asked++, d.dismiss()))
      await pg.locator('#admin-sales').getByRole('button', { name: 'all sales' }).click()
      assert.equal(asked, 2)
      assert.ok(pg.url().endsWith(`#sales/${s.id}`))
      pg.once('dialog', (d) => (asked++, d.accept()))
      await pg.locator('[data-tab-link="home"]').click()
      await pg.locator('#admin-home').waitFor({ state: 'visible' })
      assert.equal(asked, 3)
      assert.notEqual((await api(`/api/admin/sales/${s.id}`)).data.sale.notes, 'do not lose this', 'leaving never saves')
      assert.deepEqual(errors, [])
      // the public site carries none of the admin's markup or noindex
      for (const path of ['/', '/beats', '/contact']) {
        await pg.goto(`${site.base}${path}?v=${Date.now()}`)
        await pg.waitForLoadState('networkidle')
        assert.equal(await pg.locator('[class*="admin-"]').count(), 0, path)
        assert.equal(await pg.locator('meta[name="robots"][content*="noindex"]').count(), 0, path)
      }
      await ctx.close()
    } finally {
      await browser.close()
    }
  })

  test('admin sales screen shows the cover art thumbnail (real browser), with a clean fallback', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const art = readFileSync(join(ROOT, 'public', 'assets', 'email-logo.png'))
    const ok = (await newSale({ customer_name: 'Thumb Ok', customer_email: 'thumbok@example.com', beat_title: 'Thumb Beat' })).data
    await upload(ok.sale.id, 'thumb.png', art, { item_id: ok.items[0].id, slot: 'artwork' })
    await upload(ok.sale.id, 'thumb.mp3', mp3(), { item_id: ok.items[0].id, slot: 'mp3' })
    // a .png whose bytes pass the type check but don't decode: the browser can't draw it
    const broken = (await newSale({ customer_name: 'Thumb Broken', customer_email: 'thumbbad@example.com', beat_title: 'Broken Beat' })).data
    let paidCover = null
    await upload(broken.sale.id, 'bad.png', png(), { item_id: broken.items[0].id, slot: 'artwork' })

    const browser = await chromium.launch()
    try {
      const name = cookie.slice(0, cookie.indexOf('='))
      const value = cookie.slice(cookie.indexOf('=') + 1)
      const shotDir = process.env.SALES_SHOTS
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        await ctx.addCookies([{ name, value, url: site.base }])
        const pg = await ctx.newPage()
        const openSale = async (s) => {
          await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
          await pg.getByRole('button', { name: new RegExp(`open ${s.order}, `) }).click()
        }
        await openSale(ok.sale)
        const thumb = pg.locator('.sale-thumb').first()
        await thumb.locator('img').waitFor()
        await pg.waitForSelector('.sale-thumb[data-state="ok"]')
        const info = await thumb.evaluate((el) => {
          const img = el.querySelector('img')
          const r = el.getBoundingClientRect()
          return { w: r.width, h: r.height, natural: img.naturalWidth, alt: img.alt, src: img.getAttribute('src'), fit: getComputedStyle(img).objectFit }
        })
        assert.deepEqual([info.w, info.h], [48, 48], label)
        assert.ok(info.natural > 0, 'the image decoded')
        assert.equal(info.alt, 'cover art for Thumb Beat')
        assert.match(info.src, /^\/api\/admin\/sales\/s_[0-9a-f]{24}\/files\/f_[0-9a-f]{24}\/preview$/)
        assert.equal(info.fit, 'cover')
        assert.equal(await pg.locator('.sale-thumb').count(), 1, 'only the artwork slot has a thumbnail')
        assert.ok(await pg.getByText('thumb.png', { exact: true }).isVisible(), 'filename still shown')
        assert.equal(await pg.getByRole('link', { name: /view .* full size/ }).count(), 0, 'no view / download treatment for the cover')
        assert.ok(await pg.getByText('cover art', { exact: true }).first().isVisible(), 'the slot is labelled cover art')
        assert.ok(await pg.getByRole('button', { name: 'remove thumb.png' }).isVisible())
        if (shotDir) await pg.screenshot({ path: join(shotDir, `admin-artwork-${label}.png`), fullPage: true })

        // broken image: the tile stays, empty; no <img> left to show a broken icon
        await openSale(broken.sale)
        await pg.waitForSelector('.sale-thumb[data-state="error"]')
        assert.equal(await pg.locator('.sale-thumb img').count(), 0)
        const box = await pg.locator('.sale-thumb').boundingBox()
        assert.deepEqual([box.width, box.height], [48, 48], 'same size: nothing moves')
        assert.ok(await pg.getByText('bad.png', { exact: true }).isVisible())

        // new sale: picking artwork shows it at once from the local file (blob: url), before any upload
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.getByRole('button', { name: 'new sale' }).click()
        await pg.locator('[data-slot="artwork"] input[type=file]').first().setInputFiles({ name: 'local.png', mimeType: 'image/png', buffer: art })
        await pg.waitForSelector('.sale-thumb[data-state="ok"]')
        assert.match(await pg.locator('.sale-thumb img').getAttribute('src'), /^blob:/)
        if (shotDir) await pg.screenshot({ path: join(shotDir, `admin-new-artwork-${label}.png`), fullPage: false })
        // clearing it revokes the url and the thumbnail goes away
        await pg.getByRole('button', { name: 'remove local.png' }).click()
        assert.equal(await pg.locator('.sale-thumb').count(), 0)

        // the customer's side: cover beside the title on the download page, and in the receipt email
        if (!paidCover) {
          paidCover = (await newSale({ customer_name: 'Cover Fan', customer_email: 'coverfan@example.com', beat_title: 'Cover Beat' })).data
          await upload(paidCover.sale.id, 'cover.png', art, { item_id: paidCover.items[0].id, slot: 'artwork' })
          await upload(paidCover.sale.id, 'Cover Beat.mp3', mp3(), { item_id: paidCover.items[0].id, slot: 'mp3' })
          await upload(paidCover.sale.id, 'Cover Beat stems.zip', zip(3000), { item_id: paidCover.items[0].id, slot: 'stems' })
          assert.equal((await api(`/api/admin/sales/${paidCover.sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })).status, 200)
        }
        const mail = emailsTo('coverfan@example.com')[0]
        await pg.goto(linkFrom(mail))
        const img = pg.locator('.cover img')
        await img.waitFor()
        await pg.waitForFunction(() => document.querySelector('.cover img')?.complete)
        const cv = await img.evaluate((el) => ({ natural: el.naturalWidth, w: el.getBoundingClientRect().width, alt: el.alt }))
        assert.ok(cv.natural > 0, 'cover decoded on the page')
        assert.equal(cv.w, label === 'phone' ? 72 : 88)
        assert.equal(cv.alt, 'cover art for Cover Beat')
        assert.equal(await pg.locator('a[download]:not(.lic-dl a)', { hasText: 'download' }).count(), 2, 'mp3 + stems only; the cover is not a download')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `download-cover-${label}.png`), fullPage: true })
        await pg.setContent(mail.body.html, { waitUntil: 'load' })
        const em = await pg.locator('img[alt="cover art: Cover Beat"]').evaluate((el) => el.naturalWidth)
        assert.ok(em > 0, 'cover decoded in the email')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `email-cover-${label}.png`), fullPage: true })
        // images blocked: alt text, the fixed 104px tile, and the title as real text keep the row readable
        await pg.route('**/*.png', (r) => r.abort())
        await pg.route('**/cover/**', (r) => r.abort())
        await pg.setContent(mail.body.html, { waitUntil: 'load' })
        const blocked = await pg.locator('img[alt="cover art: Cover Beat"]').evaluate((el) => { const r = el.getBoundingClientRect(); return [r.width, r.height, el.naturalWidth] })
        assert.deepEqual(blocked, [104, 104, 0])
        assert.ok(await pg.getByText('Cover Beat', { exact: true }).first().isVisible())
        if (shotDir) await pg.screenshot({ path: join(shotDir, `email-cover-blocked-${label}.png`), fullPage: true })
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
  })

  test('custom terms: add, edit, clear on an open sale; escaped everywhere; empty = the standard license; locked once delivered', async () => {
    const c = await newSale({ customer_name: 'Split Person', customer_email: 'terms@example.com', beat_title: 'Split Beat' })
    const sale = c.data.sale
    const item = c.data.items[0].id
    const standard = c.data.items[0].license_terms
    assert.equal(c.data.items[0].custom_terms, '')
    // add: control characters dropped, \r\n normalised, html kept as text
    const evil = 'Split: 50/50.\r\n<script>alert("x")</script> & <b>bold</b>\u0000\u0007 end  '
    const add = await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { [item]: evil } } })
    assert.equal(add.status, 200)
    const stored = 'Split: 50/50.\n<script>alert("x")</script> & <b>bold</b> end'
    assert.equal(add.data.items[0].custom_terms, stored)
    assert.equal(add.data.items[0].license_terms, standard, 'the standard license copy is untouched')
    assert.ok(add.data.events.some((e) => e.type === 'custom_terms' && /added/.test(e.detail)))
    // edit
    const edit = await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { [item]: 'Split: 60/40.\n<i>x</i>' } } })
    assert.equal(edit.data.items[0].custom_terms, 'Split: 60/40.\n<i>x</i>')
    // validation
    assert.equal((await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { i_nope: 'x' } } })).status, 422)
    assert.equal((await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { [item]: 'x'.repeat(20001) } } })).status, 422)
    assert.equal((await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: 'nope' } })).status, 422)

    // delivered with custom terms: escaped on the page and in the email, plain in .txt, present in .pdf
    await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { [item]: evil } } })
    assert.equal((await api(`/api/admin/sales/${sale.id}/record-payment`, { method: 'POST', body: { method: 'free', no_files: true } })).status, 200)
    const [m] = emailsTo('terms@example.com')
    const link = linkFrom(m)
    const page = await fetchText(link)
    const escaped = 'Split: 50/50.\n&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;b&gt;bold&lt;/b&gt; end'
    assert.ok(page.text.includes(escaped), 'page escapes custom terms')
    assert.ok(!page.text.includes('<script>alert'), 'no raw html on the page')
    assert.ok(page.text.includes('these add to the terms above. where they differ, these apply.'))
    assert.ok(!/50\/50|60\/40/.test(m.body.html + m.body.text), 'custom terms stay off the email')
    assert.ok(!m.body.html.includes('<script>alert') && !m.body.html.includes('<b>bold'))
    const txt = await fetchText(`${link}/license.txt`)
    assert.ok(txt.text.includes(`CUSTOM TERMS\n(These add to the license above. Where they differ, these apply.)\n\n${stored}`), txt.text)
    assert.ok(!txt.text.includes('&lt;'), 'no html entities in the .txt')
    const pdf = Buffer.from(await (await fetch(`${link}/license.pdf`)).arrayBuffer()).toString('latin1')
    assert.ok(pdf.includes('(CUSTOM TERMS)') && pdf.includes('Split: 50/50.'))
    // locked after delivery
    const late = await api(`/api/admin/sales/${sale.id}`, { method: 'PATCH', body: { custom_terms: { [item]: '' } } })
    assert.equal(late.status, 409)
    assert.match(late.data.error, /locked once the license is delivered/)

    // cleared before delivery: exactly the standard license, no custom section anywhere
    const p2 = (await newSale({ customer_name: 'Clear Terms', customer_email: 'clear@example.com', beat_title: 'Clear Beat', custom_terms: 'temporary' })).data
    assert.equal(p2.items[0].custom_terms, 'temporary')
    const cleared = await api(`/api/admin/sales/${p2.sale.id}`, { method: 'PATCH', body: { custom_terms: { [p2.items[0].id]: '   \n ' } } })
    assert.equal(cleared.data.items[0].custom_terms, '')
    assert.ok(cleared.data.events.some((e) => e.type === 'custom_terms' && /cleared/.test(e.detail)))
    await api(`/api/admin/sales/${p2.sale.id}/record-payment`, { method: 'POST', body: { method: 'free', no_files: true } })
    const m2 = emailsTo('clear@example.com')[0]
    const l2 = linkFrom(m2)
    const p2page = (await fetchText(l2)).text
    const p2txt = (await fetchText(`${l2}/license.txt`)).text
    const p2pdf = Buffer.from(await (await fetch(`${l2}/license.pdf`)).arrayBuffer()).toString('latin1')
    for (const [where, x] of [['page', p2page], ['email', m2.body.html], ['email text', m2.body.text], ['txt', p2txt], ['pdf', p2pdf]]) {
      // the standard license body itself mentions "the custom terms below", so look for the section, not the phrase
      assert.ok(!/these add to the license above/i.test(x), where)
      assert.ok(!/CUSTOM TERMS|>custom terms</.test(x), where)
    }

    // a custom / sync license can't lose its terms; unknown / stale edits are refused
    const cu = (await newSale({ customer_name: 'Cust', customer_email: 'cust@example.com', beat_title: 'Cu', license_type: 'custom', custom_terms: 'the deal' })).data
    const empty = await api(`/api/admin/sales/${cu.sale.id}`, { method: 'PATCH', body: { custom_terms: { [cu.items[0].id]: '' } } })
    assert.equal(empty.status, 422)
    // multi-beat: each beat keeps its own terms
    const mb = await api('/api/admin/sales', {
      method: 'POST',
      body: { customer_name: 'Two Terms', customer_email: 'two@example.com', amount: '0', payment_method: 'free', notes: '', items: [{ beat_title: 'One', license_type: 'lease' }, { beat_title: 'Two', license_type: 'lease' }] },
    })
    const [a, b] = mb.data.items
    const both = await api(`/api/admin/sales/${mb.data.sale.id}`, { method: 'PATCH', body: { custom_terms: { [b.id]: 'only beat two' } } })
    assert.deepEqual(both.data.items.map((x) => x.custom_terms), ['', 'only beat two'])
    assert.equal(a.custom_terms, '')
  })

  test('older sale (no beat rows): custom terms edit the sale itself', async () => {
    const s = (await newSale({ customer_name: 'Old Terms', customer_email: 'oldterms@example.com', beat_title: 'Old' })).data.sale
    d1(`DELETE FROM sale_items WHERE sale_id = '${s.id}'`)
    const r = await api(`/api/admin/sales/${s.id}`, { method: 'PATCH', body: { custom_terms: { main: 'legacy deal' } } })
    assert.equal(r.status, 200)
    assert.equal(r.data.items[0].id, 'main')
    assert.equal(r.data.items[0].custom_terms, 'legacy deal')
  })

  test('beat cards minimize and expand (real browser): accessible toggle, input kept, remembered for the session', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const s = (await newSale({ customer_name: 'Toggle Person', customer_email: 'toggle@example.com', beat_title: 'Toggle Beat', custom_terms: 'keep me' })).data
    const browser = await chromium.launch()
    try {
      const shotDir = process.env.SALES_SHOTS
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        await ctx.addCookies([{ name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: site.base }])
        const pg = await ctx.newPage()

        // new sale form: type, minimize, expand: everything typed is still there
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.getByRole('button', { name: 'new sale' }).click()
        const sec = pg.locator('#admin-sales')
        await sec.getByLabel('title', { exact: true }).fill('Half Typed')
        const min = pg.getByRole('button', { name: 'minimize beat 01' })
        assert.equal(await min.getAttribute('aria-expanded'), 'true')
        const panel = await min.getAttribute('aria-controls')
        await min.focus()
        await pg.keyboard.press('Enter') // keyboard works
        const exp = pg.getByRole('button', { name: 'expand beat 01' })
        assert.equal(await exp.getAttribute('aria-expanded'), 'false')
        assert.equal(await exp.getAttribute('aria-controls'), panel)
        assert.ok(await pg.locator(`[id="${panel}"]`).isHidden())
        assert.ok(await pg.getByText('Half Typed · lease').isVisible(), 'minimized summary')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `toggle-new-min-${label}.png`) })
        await exp.click()
        assert.equal(await sec.getByLabel('title', { exact: true }).inputValue(), 'Half Typed')

        // sale view: minimize, reload: still minimized this session; expand shows files + custom terms intact
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.getByRole('button', { name: new RegExp(`open ${s.sale.order}, `) }).click()
        await pg.getByRole('button', { name: 'add custom terms' }).or(pg.getByRole('button', { name: 'edit custom terms' })).click()
        await pg.getByLabel('custom terms for Toggle Beat').fill('keep me, edited')
        if (shotDir) await pg.screenshot({ path: join(shotDir, `toggle-sale-open-${label}.png`), fullPage: true })
        await pg.getByRole('button', { name: 'minimize beat' }).click()
        assert.ok(await pg.getByText(/Toggle Beat · lease · custom terms/).isVisible())
        if (shotDir) await pg.screenshot({ path: join(shotDir, `toggle-sale-min-${label}.png`), fullPage: true })
        await pg.getByRole('button', { name: 'expand beat' }).click()
        assert.equal(await pg.getByLabel('custom terms for Toggle Beat').inputValue(), 'keep me, edited', 'unsaved edit survives minimize')
        await pg.getByRole('button', { name: 'minimize beat' }).click()
        await pg.reload() // the url keeps the open sale (#sales/<id>): a reload lands back on it
        await pg.getByRole('button', { name: 'expand beat' }).waitFor()
        await pg.getByRole('button', { name: 'expand beat' }).click()
        await pg.getByRole('button', { name: 'edit custom terms' }).click()
        await pg.getByLabel('custom terms for Toggle Beat').fill('saved from the browser')
        await pg.getByRole('button', { name: 'save terms' }).click()
        await pg.getByText('saved from the browser').waitFor()
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
    const d = (await api(`/api/admin/sales/${s.sale.id}`)).data
    assert.equal(d.items[0].custom_terms, 'saved from the browser')
  })

  test('admin UI marks no slot as required', async () => {
    const src = readFileSync(join(ROOT, 'src', 'admin', 'Sales.tsx'), 'utf8')
    assert.ok(!/optional:\s*true/.test(src), 'no slot is singled out as the optional one')
    assert.ok(src.includes(`{!name && <span className="t-small text-dim">{slot === 'artwork' ? 'display only' : 'optional'}</span>}`), 'every empty file slot reads "optional", the cover "display only"')
    assert.ok(!src.includes('add files to every beat first'))
    assert.ok(!/disabled=\{!!busy \|\| !(allReady|ready)\}/.test(src), 'send buttons are not blocked on files')
  })

  test('a second exclusive is caught across beats of multi-beat sales', async () => {
    const one = await api('/api/admin/sales', {
      method: 'POST',
      body: { customer_name: 'Multi Ex', customer_email: 'mx@example.com', items: [{ beat_title: 'Plain', license_type: 'lease' }, { beat_title: 'Crown', beat_ref: 'CR-1', license_type: 'exclusive' }], amount: '900', payment_method: 'venmo' },
    })
    assert.equal(one.status, 200)
    assert.ok(one.data.warnings.some((w) => /"Crown"/.test(w) && /beatstars/i.test(w)))
    for (const it of one.data.items) await upload(one.data.sale.id, `${it.beat_title}.mp3`, mp3(), { item_id: it.id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${one.data.sale.id}/record-payment`, { method: 'POST', body: {} })).status, 200)
    const two = await newSale({ customer_name: 'Late Ex', customer_email: 'lx@example.com', beat_title: 'Crown again', beat_ref: 'CR-1', license_type: 'exclusive', amount: '900', payment_method: 'zelle' })
    assert.ok(two.data.warnings.some((w) => /already has an exclusive/.test(w) && w.includes(one.data.sale.order)))
  })

  test('subject: always "Your files are ready", never a beat or the order number; every beat listed', async () => {
    const c = await api('/api/admin/sales', {
      method: 'POST',
      body: { customer_name: 'Three Beats', customer_email: 'three@example.com', items: ['Alpha', 'Bravo', 'Charlie'].map((t) => ({ beat_title: t, license_type: 'lease' })), amount: '0', payment_method: 'free' },
    })
    assert.equal(c.status, 200)
    for (const it of c.data.items) await upload(c.data.sale.id, `${it.beat_title}.mp3`, mp3(), { item_id: it.id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${c.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'free' } })).status, 200)
    const [m] = emailsTo('three@example.com')
    assert.equal(m.body.subject, 'Your files are ready')
    assert.ok(!m.body.subject.includes(c.data.sale.order) && !/K-|KS-/.test(m.body.subject))
    assert.ok(!m.body.html.includes(c.data.sale.order) && !/receipt ·/i.test(m.body.html))
    assert.ok(m.body.text.includes('YOUR ORDER\nAlpha\nMP3\n\nBravo\nMP3\n\nCharlie\nMP3\n'), 'every beat, in order')
  })

  test('license documents: logo on page 1, details table (Licensor "Koast", fee rules), real download buttons', async (t) => {
    const shotDir = process.env.SALES_SHOTS
    const pdfOf = async (url) => Buffer.from(await (await fetch(url)).arrayBuffer()).toString('latin1')
    const txtOf = async (url) => (await fetch(url)).text()
    const rows = (txt) => txt.split('\n')
    const pageOne = (raw) => {
      const kids = raw.match(/\/Kids \[([^\]]+)\]/)[1].match(/(\d+) 0 R/g).map((r) => Number(r.split(' ')[0]))
      const obj = (id) => raw.slice(raw.indexOf(`\n${id} 0 obj`) + 1).split('endobj')[0]
      const page = obj(kids[0])
      const content = obj(Number(page.match(/\/Contents (\d+) 0 R/)[1]))
      return { page, content, kids, obj }
    }

    // priced: $75 by Zelle on an unedited template
    const priced = (await newSale({ customer_name: 'Priced Buyer', customer_email: 'priced@example.com', beat_title: 'Gold Coast', license_type: 'unlimited', amount: '75', payment_method: 'zelle' })).data
    await upload(priced.sale.id, 'gold.mp3', mp3(), { item_id: priced.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${priced.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle' } })).status, 200)
    const pm = emailsTo('priced@example.com')[0]
    const purl = linkFrom(pm)
    const ptxt = await txtOf(`${purl}/license.txt`)
    const order = priced.sale.order
    assert.ok(ptxt.startsWith(`koast\n${'='.repeat(72)}\nUNLIMITED LICENSE (NON-EXCLUSIVE, WITH STEMS)\n`))
    for (const line of [`Order: ${order}`, 'Licensor: Koast', 'Licensee: Priced Buyer (priced@example.com)', 'Beat: Gold Coast', 'License: Unlimited', 'Fee: $75.00']) assert.ok(rows(ptxt).includes(line), line)
    assert.deepEqual(rows(ptxt).filter((l) => /^Licensor:/.test(l)), ['Licensor: Koast'], 'licensor is exactly "Koast"')
    assert.ok(priced.sale.license_terms.includes('Licensor: Koast.') && !ptxt.includes('koast.studio)'), 'the default template names the licensor "Koast."')
    assert.ok(rows(ptxt).every((l) => l.length <= 72 || !l.includes(' ')), 'wrapped at 72')
    assert.ok(!/&(amp|lt|gt|quot|#\d+);/.test(ptxt), 'no HTML entities')
    assert.ok(ptxt.indexOf('Order') < ptxt.indexOf('-'.repeat(72)) && ptxt.indexOf('-'.repeat(72)) < ptxt.indexOf('Koast grants'), 'details above the license copy')

    const praw = await pdfOf(`${purl}/license.pdf`)
    // the logo: one image XObject, drawn only on page 1, text stays real text
    assert.equal((praw.match(/\/Subtype \/Image/g) ?? []).length, 1)
    assert.match(praw, /\/Type \/XObject \/Subtype \/Image \/Width 480 \/Height 151 \/ColorSpace \/DeviceGray \/BitsPerComponent 8 \/Filter \/FlateDecode/)
    const one = pageOne(praw)
    assert.match(one.page, /\/XObject << \/Im1 \d+ 0 R >>/)
    assert.match(one.content, /cm \/Im1 Do Q/)
    assert.ok(one.content.indexOf('/Im1 Do') < one.content.indexOf('(UNLIMITED LICENSE '), 'logo above the heading')
    for (const k of one.kids.slice(1)) assert.ok(!one.obj(k).includes('/Im1'), 'logo on page 1 only')
    for (const s of ['(ORDER)', `(${order})`, '(LICENSOR)', '(Koast)', '(LICENSEE)', '(FEE)', '($75.00)', '(Gold Coast)']) assert.ok(one.content.includes(s) || praw.includes(s), s)
    assert.ok(one.content.includes('(LICENSOR)') && one.content.includes('(Koast)'), 'licensor row on page 1')

    // $0 + Other "Forearm Tattoo": the label is the fee
    const tat = (await newSale({ customer_name: 'Ink Two', customer_email: 'ink2@example.com', beat_title: 'Needle', license_type: 'unlimited', amount: '0', payment_method: 'other', payment_label: 'Forearm Tattoo' })).data
    await upload(tat.sale.id, 'n.mp3', mp3(), { item_id: tat.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${tat.sale.id}/record-payment`, { method: 'POST', body: { method: 'other', payment_label: 'Forearm Tattoo' } })).status, 200)
    const turl = linkFrom(emailsTo('ink2@example.com')[0])
    const ttxt = await txtOf(`${turl}/license.txt`)
    assert.ok(rows(ttxt).includes('Fee: Forearm Tattoo') && !/\$0|free/i.test(ttxt.split('-'.repeat(72))[0]))
    const traw = await pdfOf(`${turl}/license.pdf`)
    assert.ok(traw.includes('(FEE)') && traw.includes('(Forearm Tattoo)') && !traw.includes('($0.00)'))

    // blank amount: no fee row at all
    const blank = (await newSale({ customer_name: 'No Amount', customer_email: 'noamt2@example.com', beat_title: 'Open', license_type: 'unlimited', amount: '', payment_method: 'apple_pay' })).data
    await upload(blank.sale.id, 'o.mp3', mp3(), { item_id: blank.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${blank.sale.id}/record-payment`, { method: 'POST', body: { method: 'apple_pay' } })).status, 200)
    const burl = linkFrom(emailsTo('noamt2@example.com')[0])
    const btxt = await txtOf(`${burl}/license.txt`)
    assert.ok(!rows(btxt).some((l) => /^Fee\b/.test(l)), btxt)
    assert.ok(!/\$0|free/i.test(btxt.split('-'.repeat(72))[0]), btxt)
    assert.ok(!/\$0/.test(btxt), btxt)
    assert.ok(rows(btxt).includes('Licensor: Koast'))
    const braw = await pdfOf(`${burl}/license.pdf`)
    assert.ok(!braw.includes('(FEE)') && braw.includes('(Koast)'))

    // download page: real buttons, pdf first, pointing at this sale's files
    const ppage = (await fetchText(purl)).text
    const token = purl.split('/d/')[1]
    const btn = (ext) => `<a class="btn" href="/d/${token}/${ext}" download aria-label="${ext}: Gold Coast">${ext}</a>`
    assert.ok(ppage.includes(btn('pdf')), 'pdf button')
    assert.ok(ppage.includes(btn('txt')), 'txt button')
    assert.ok(ppage.indexOf(btn('pdf')) < ppage.indexOf(btn('txt')))
    // both buttons work behind the token, with the right content type, and match the named license files
    for (const [ext, type] of [['pdf', 'application/pdf'], ['txt', 'text/plain; charset=utf-8']]) {
      const [short, named] = await Promise.all([fetch(`${purl}/${ext}`), fetch(`${purl}/license.${ext}`)])
      assert.equal(short.status, 200, ext)
      assert.equal(short.headers.get('content-type'), type, ext)
      assert.equal(short.headers.get('content-disposition'), named.headers.get('content-disposition'), `${ext}: same file name`)
      assert.ok(Buffer.from(await short.arrayBuffer()).equals(Buffer.from(await named.arrayBuffer())), `${ext}: same bytes`)
      assert.equal((await fetch(`${purl}/${ext}`, { method: 'HEAD' })).status, 200, `${ext} HEAD`)
    }
    // one beat: there is no second license, and no padded first index; a bad token gets nothing
    for (const bad of ['pdf-2', 'txt-2', 'pdf-1', 'pdf-01', 'doc']) assert.equal((await fetch(`${purl}/${bad}`)).status, 404, bad)
    assert.equal((await fetch(`${site.base}/d/${'A'.repeat(token.length)}/pdf`)).status, 404, 'wrong token')
    // the email: no license pills, only the one button to the page that has them
    for (const ext of ['pdf', 'txt']) assert.ok(!pm.body.html.includes(`${purl}/${ext}`) && !pm.body.text.includes(`${purl}/${ext}`), ext)
    assert.equal(linkFrom(pm), purl)

    // license-only (no files): the buttons are the page's main actions; multi-beat gets license-2
    const lo = await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'Only License', customer_email: 'onlylic@example.com', items: [{ beat_title: 'First Light', license_type: 'unlimited' }, { beat_title: 'Second Wind', license_type: 'unlimited' }], amount: '40', payment_method: 'zelle' } })
    assert.equal(lo.status, 200)
    assert.equal((await api(`/api/admin/sales/${lo.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })).status, 200)
    const lurl = linkFrom(emailsTo('onlylic@example.com')[0])
    const ltok = lurl.split('/d/')[1]
    const lpage = (await fetchText(lurl)).text
    assert.ok(!lpage.includes('class="fname"'))
    for (const f of ['pdf', 'txt', 'pdf-2', 'txt-2']) assert.ok(lpage.includes(`<a class="btn" href="/d/${ltok}/${f}" download`), f)
    for (const f of ['pdf', 'txt-2', 'license.pdf', 'license-2.txt']) assert.equal((await fetch(`${lurl}/${f}`)).status, 200, f)
    assert.equal(await (await fetch(`${lurl}/txt-2`)).text(), await (await fetch(`${lurl}/license-2.txt`)).text(), 'txt-2 is the second license')
    assert.equal((await fetch(`${lurl}/pdf-3`)).status, 404, 'no third beat')
    const l2 = await txtOf(`${lurl}/license-2.txt`)
    assert.ok(rows(l2).includes('Beat 1 of 2: First Light · Unlimited') && rows(l2).includes('Beat 2 of 2: Second Wind · Unlimited (this license)'))
    assert.ok(rows(l2).includes('Fee: $40.00 order total'), 'multi-beat fee is the order total')
    const l2raw = await pdfOf(`${lurl}/license-2.pdf`)
    assert.ok(l2raw.includes('(BEAT 1 OF 2)') && l2raw.includes('(BEAT 2 OF 2)') && l2raw.includes('\\(this license\\)'))

    // real browser: buttons are tappable (>= 44px), focusable, and point at the files
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const browser = await chromium.launch()
    try {
      for (const [w, h, label, url] of [[1280, 900, 'desktop', purl], [390, 844, 'phone', purl], [390, 844, 'phone-license-only', lurl], [1280, 900, 'desktop-license-only', lurl]]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        const pg = await ctx.newPage()
        await pg.goto(url)
        const btns = pg.locator('.lic-dl a.btn')
        assert.ok((await btns.count()) >= 2)
        for (let i = 0; i < (await btns.count()); i++) {
          const box = await btns.nth(i).boundingBox()
          assert.ok(box.height >= 44, `${label} button ${i} is ${box.height}px tall`)
        }
        await btns.first().focus()
        assert.equal(await pg.evaluate(() => document.activeElement?.textContent), 'pdf')
        const ring = await btns.first().evaluate((el) => getComputedStyle(el).outlineStyle + ' ' + getComputedStyle(el).boxShadow)
        assert.ok(!/^none none$/.test(ring), `${label}: focus is visible (${ring})`)
        if (shotDir) {
          await pg.locator('.lic-dl').first().scrollIntoViewIfNeeded()
          await pg.screenshot({ path: join(shotDir, `license-buttons-${label}.png`), fullPage: true })
        }
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
    if (shotDir) {
      const { writeFileSync } = await import('node:fs')
      writeFileSync(join(shotDir, 'license-priced.pdf'), Buffer.from(praw, 'latin1'))
      writeFileSync(join(shotDir, 'license-multi-2.pdf'), Buffer.from(l2raw, 'latin1'))
      writeFileSync(join(shotDir, 'license-priced.txt'), ptxt)
      writeFileSync(join(shotDir, 'license-tattoo.txt'), ttxt)
      writeFileSync(join(shotDir, 'license-multi-2.txt'), l2)
    }
  })

  test('sales without files read as licenses, never "files"; in a mixed sale only the bare beat says "no files"', async () => {
    // all without files: one beat
    const one = (await newSale({ customer_name: 'Lic Only', customer_email: 'liconly@example.com', beat_title: 'Paper Plane', license_type: 'unlimited', amount: '30', payment_method: 'zelle' })).data
    assert.equal((await api(`/api/admin/sales/${one.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })).status, 200)
    const [m] = emailsTo('liconly@example.com')
    assert.equal(m.body.subject, 'Your files are ready')
    assert.ok(m.body.text.includes('thanks lic. everything for your order is on your download page.'), m.body.text.slice(0, 120))
    assert.ok(m.body.text.includes('YOUR ORDER\nPaper Plane\n$30.00\n'), 'the beat and its price, no tier')
    assert.ok(!/no files/.test(m.body.text + m.body.html), 'nothing says no files')
    const url = linkFrom(m)
    const page = (await fetchText(url)).text
    assert.ok(page.includes('<h1>your license.</h1>'))
    assert.ok(page.includes('<span class="item-title">Paper Plane</span> <span class="tier">· Unlimited</span>'))
    assert.ok(!/your files|no files/.test(page))
    assert.ok(!page.includes('class="fname"') && !/>download<\/a>/.test(page), 'no file rows or file buttons')
    assert.ok(page.includes('>pdf</a>') && page.includes('>txt</a>'), 'the pdf / txt buttons stay')

    // mixed: beat 1 has an mp3, beat 2 goes out without files; only beat 2 is marked
    const mixed = await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'Half Files', customer_email: 'halffiles@example.com', items: [{ beat_title: 'With File', license_type: 'unlimited' }, { beat_title: 'Just Paper', license_type: 'unlimited' }], amount: '50', payment_method: 'zelle' } })
    await upload(mixed.data.sale.id, 'with.mp3', mp3(), { item_id: mixed.data.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${mixed.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })).status, 200)
    const [mm] = emailsTo('halffiles@example.com')
    assert.equal(mm.body.subject, 'Your files are ready')
    assert.ok(mm.body.text.includes('YOUR ORDER\nWith File\nMP3\n\nJust Paper\nno files\n'))
    assert.ok(!mm.body.text.includes('With File\nno files'))
    const mpage = (await fetchText(linkFrom(mm))).text
    assert.ok(mpage.includes('<span class="item-title">With File</span> <span class="tier">· Unlimited</span>'))
    assert.ok(mpage.includes('<span class="item-title">Just Paper</span> <span class="tier">· Unlimited · no files</span>'))
    assert.ok(mpage.includes('<h1>your files.</h1>') && mpage.includes('class="fname"'))

    // screenshots (QC only): the license-only page and its email, desktop and phone
    const shotDir = process.env.SALES_SHOTS
    if (!shotDir) return
    const { chromium } = createRequire(import.meta.url)('playwright')
    const browser = await chromium.launch()
    try {
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 })
        const pg = await ctx.newPage()
        await pg.goto(url)
        await pg.screenshot({ path: join(shotDir, `license-only-page-${label}.png`), fullPage: true })
        await pg.goto(linkFrom(mm))
        await pg.screenshot({ path: join(shotDir, `mixed-page-${label}.png`), fullPage: true })
        await pg.setContent(m.body.html, { waitUntil: 'load' })
        await pg.screenshot({ path: join(shotDir, `license-only-email-${label}.png`), fullPage: true })
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
  })

  test('a draft sale\'s amount and method can be edited; the license fee follows; locked once a link or payment exists', async () => {
    const c = (await newSale({ customer_name: 'Edit Me', customer_email: 'editme@example.com', beat_title: 'Draft Beat', license_type: 'unlimited', amount: '50', payment_method: 'zelle' })).data
    const id = c.sale.id
    const edit = (body) => api(`/api/admin/sales/${id}`, { method: 'PATCH', body })
    const fee = (d) => d.items[0].license_terms.match(/Beat: "Draft Beat"\.( Fee: [^\n]*)?/)[0]
    assert.equal(fee(c), 'Beat: "Draft Beat". Fee: $50.00.')

    let r = await edit({ amount: '75' })
    assert.equal(r.status, 200)
    assert.equal(r.data.sale.paid_text, '$75.00 · Zelle')
    assert.equal(fee(r.data), 'Beat: "Draft Beat". Fee: $75.00.')
    assert.equal(r.data.sale.license_terms, r.data.items[0].license_terms, 'the sale row mirrors beat 1')
    assert.ok(r.data.events.some((e) => e.type === 'payment_edited' && e.detail === '$50.00 · Zelle -> $75.00 · Zelle'))

    r = await edit({ amount: '0', payment_method: 'other', payment_label: 'Forearm Tattoo' })
    assert.equal(r.status, 200)
    assert.equal(r.data.sale.paid_text, 'Forearm Tattoo')
    assert.equal(r.data.sale.payment_label, 'Forearm Tattoo')
    assert.equal(fee(r.data), 'Beat: "Draft Beat". Fee: Forearm Tattoo.')

    r = await edit({ amount: '', payment_method: 'venmo' })
    assert.equal(r.status, 200)
    assert.equal(r.data.sale.amount_omitted, true)
    assert.equal(r.data.sale.paid_text, null)
    assert.equal(r.data.sale.payment_label, '', 'the label goes with Other')
    assert.equal(fee(r.data), 'Beat: "Draft Beat".', 'no amount: the fee sentence is dropped, never $0')

    r = await edit({ amount: '40' })
    assert.equal(r.status, 200)
    assert.equal(r.data.sale.amount_omitted, false)
    assert.equal(fee(r.data), 'Beat: "Draft Beat". Fee: $40.00.', 'the fee sentence comes back')

    // same rules as a new sale; a bad edit changes nothing
    for (const [body, field] of [
      [{ payment_method: 'stripe', amount: '' }, 'amount'],
      [{ payment_method: 'stripe', amount: '0.25' }, 'amount'],
      [{ payment_method: 'free', amount: '10' }, 'amount'],
      [{ amount: '-5' }, 'amount'],
      [{ amount: 'lots' }, 'amount'],
      [{ payment_method: 'other', payment_label: '' }, 'payment_label'],
      [{ payment_method: 'cash' }, 'payment_method'],
    ]) {
      const bad = await edit(body)
      assert.equal(bad.status, 422, JSON.stringify(body))
      assert.ok(bad.data.fields[field], `${JSON.stringify(body)} -> ${field}`)
    }
    const still = (await api(`/api/admin/sales/${id}`)).data
    assert.equal(still.sale.paid_text, '$40.00 · Venmo')
    // an unchanged edit logs nothing
    const before = still.events.filter((e) => e.type === 'payment_edited').length
    await edit({ amount: '40.00', payment_method: 'venmo' })
    assert.equal((await api(`/api/admin/sales/${id}`)).data.events.filter((e) => e.type === 'payment_edited').length, before)

    // to stripe, then the link: the stripe price uses the edited amount, and the amount locks
    r = await edit({ amount: '60', payment_method: 'stripe' })
    assert.equal(r.data.sale.paid_text, '$60.00 · Stripe')
    const link = await api(`/api/admin/sales/${id}/stripe-link`, { method: 'POST', body: { no_files: true } })
    assert.equal(link.status, 200)
    assert.equal(mock.stripe.filter((x) => x.path === '/v1/prices' && x.params['metadata[sale_id]'] === id).at(-1).params.unit_amount, '6000')
    const locked = await edit({ amount: '70' })
    assert.equal(locked.status, 409)
    assert.match(locked.data.error, /stripe link is already out/)

    // a recorded (paid) sale is locked too, and its delivered license states the edited fee
    const p = (await newSale({ customer_name: 'Edit Paid', customer_email: 'editpaid@example.com', beat_title: 'Paid Beat', license_type: 'unlimited', amount: '20', payment_method: 'zelle' })).data
    await api(`/api/admin/sales/${p.sale.id}`, { method: 'PATCH', body: { amount: '35' } })
    assert.equal((await api(`/api/admin/sales/${p.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })).status, 200)
    assert.equal((await api(`/api/admin/sales/${p.sale.id}`, { method: 'PATCH', body: { amount: '1' } })).status, 409)
    const txt = await (await fetch(`${linkFrom(emailsTo('editpaid@example.com')[0])}/license.txt`)).text()
    assert.ok(txt.split('\n').includes('Fee: $35.00') && !txt.includes('$20.00'))
    assert.ok((await api(`/api/admin/sales/${p.sale.id}`)).data.sale.license_terms.includes('Fee: $35.00.'), 'the stored copy states the edited fee')

    // multi-beat: every beat's license states the new order total
    const multi = await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'Edit Multi', customer_email: 'editmulti@example.com', items: [{ beat_title: 'M1', license_type: 'unlimited' }, { beat_title: 'M2', license_type: 'unlimited' }], amount: '100', payment_method: 'zelle' } })
    const em = await api(`/api/admin/sales/${multi.data.sale.id}`, { method: 'PATCH', body: { amount: '90' } })
    assert.ok(em.data.items.every((it) => it.license_terms.includes('Fee: $90.00 order total.') && !it.license_terms.includes('$100.00')))
  })

  test('sales filters: draft / awaiting / paid / revoked / closed, with counts, combined with search', async () => {
    const tag = `flt${Date.now().toString(36)}`
    const mk = async (n, extra = {}) => (await newSale({ customer_name: `${tag} ${n}`, customer_email: `${tag}${n}@example.com`, beat_title: `${tag} beat`, license_type: 'unlimited', amount: '25', payment_method: 'zelle', ...extra })).data.sale.id
    const ids = {
      draft: await mk('draft'),
      awaiting: await mk('awaiting', { payment_method: 'stripe' }),
      paid: await mk('paid'),
      revoked: await mk('revoked'),
      closed: await mk('closed'),
    }
    assert.equal((await api(`/api/admin/sales/${ids.awaiting}/stripe-link`, { method: 'POST', body: { no_files: true } })).status, 200)
    for (const k of ['paid', 'revoked']) assert.equal((await api(`/api/admin/sales/${ids[k]}/record-payment`, { method: 'POST', body: { method: 'zelle', no_files: true } })).status, 200)
    assert.equal((await api(`/api/admin/sales/${ids.revoked}/revoke`, { method: 'POST', body: {} })).status, 200)
    assert.equal((await api(`/api/admin/sales/${ids.closed}/cancel`, { method: 'POST', body: {} })).status, 200)

    const rule = {
      draft: (s) => s.status === 'draft',
      awaiting: (s) => s.status === 'awaiting_payment',
      paid: (s) => s.status === 'paid' && s.access === 'open',
      revoked: (s) => s.status === 'paid' && s.access === 'revoked',
      closed: (s) => ['cancelled', 'refunded', 'disputed'].includes(s.status),
    }
    const all = (await api('/api/admin/sales')).data
    assert.equal(all.status, 'all')
    assert.ok(all.sales.length < 200, 'the whole list fits, so counts can be checked against it')
    assert.equal(all.counts.all, all.sales.length)
    for (const [f, ok] of Object.entries(rule)) {
      const r = await api(`/api/admin/sales?status=${f}`)
      assert.equal(r.status, 200)
      assert.equal(r.data.status, f)
      assert.ok(r.data.sales.length > 0, `${f} has rows`)
      assert.ok(r.data.sales.every(ok), `every ${f} row is ${f}`)
      assert.ok(r.data.sales.every((s) => s.filter === f))
      assert.deepEqual(r.data.sales.map((s) => s.id).sort(), all.sales.filter(ok).map((s) => s.id).sort(), `${f}: exactly the matching sales`)
      assert.equal(r.data.counts[f], r.data.sales.length, `${f} count`)
      assert.deepEqual(r.data.counts, all.counts, 'counts cover every filter, whatever is selected')
      for (const [g, id] of Object.entries(ids)) assert.equal(r.data.sales.some((s) => s.id === id), g === f, `${tag} ${g} in ${f}?`)
    }
    assert.equal(Object.keys(rule).reduce((n, f) => n + all.counts[f], 0), all.counts.all)
    // with a search: counts and rows are within the search
    const q = await api(`/api/admin/sales?q=${tag}&status=paid`)
    assert.deepEqual(q.data.sales.map((s) => s.id), [ids.paid])
    assert.deepEqual(q.data.counts, { all: 5, draft: 1, awaiting: 1, paid: 1, revoked: 1, closed: 1 })
    assert.equal((await api(`/api/admin/sales?q=${tag}&status=all`)).data.sales.length, 5)
    const bad = await api('/api/admin/sales?status=pending')
    assert.equal(bad.status, 400)
    assert.match(bad.data.error, /unknown filter/)
  })

  test('admin in a real browser: stripe default, autosave restore and clear, draft edit, filters, small square cover art', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const KEY = 'koast-sales-new:v1'
    const art = join(ROOT, 'public', 'assets', 'koast.studio-logo.png') // 1056 x 332: wide, so the square crop shows
    const name = cookie.slice(0, cookie.indexOf('='))
    const value = cookie.slice(cookie.indexOf('=') + 1)
    const shotDir = process.env.SALES_SHOTS
    const shot = async (pg, file, full = true) => shotDir && pg.screenshot({ path: join(shotDir, file), fullPage: full })
    const browser = await chromium.launch()
    try {
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const who = `auto${label}${Date.now().toString(36)}`
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        await ctx.addCookies([{ name, value, url: site.base }])
        const pg = await ctx.newPage()
        pg.on('dialog', (d) => d.accept())
        const sales = pg.locator('#admin-sales')
        const field = (l) => sales.getByLabel(l, { exact: true })
        const saved = () => pg.evaluate((k) => localStorage.getItem(k), KEY)
        const openNew = async () => {
          await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
          await sales.getByRole('button', { name: 'new sale' }).click()
          await field('name').waitFor()
        }

        // a fresh form: stripe is the method, nothing restored, nothing kept
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.evaluate((k) => localStorage.removeItem(k), KEY)
        await openNew()
        assert.equal(await field('method').inputValue(), 'stripe', 'stripe is the default method')
        assert.equal(await sales.locator('[data-autosave]').count(), 0)
        assert.equal(await saved(), null, 'an untouched form keeps nothing')

        // fill it in, with cover art: a small square thumbnail, cropped (object-fit: cover), not stretched
        await field('name').fill(`${who} Buyer`)
        await field('email').fill(`${who}@example.com`)
        await field('title').fill(`${who} beat`)
        await field('amount (usd)').fill('80')
        await sales.getByLabel('cover art file').setInputFiles(art)
        const thumb = sales.locator('.sale-slot[data-slot="artwork"] .sale-thumb')
        await thumb.locator('img').waitFor()
        await pg.waitForFunction(() => document.querySelector('.sale-slot[data-slot="artwork"] .sale-thumb')?.getAttribute('data-state') === 'ok')
        const box = await thumb.boundingBox()
        assert.equal(Math.round(box.width), 48)
        assert.equal(Math.round(box.height), 48)
        const img = await thumb.locator('img').evaluate((el) => ({ fit: getComputedStyle(el).objectFit, w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, nw: el.naturalWidth, nh: el.naturalHeight }))
        assert.equal(img.fit, 'cover')
        assert.equal(Math.round(img.w), 48)
        assert.equal(Math.round(img.h), 48)
        assert.ok(img.nw > img.nh * 2, 'a wide source, shown as a square crop')
        await sales.locator('[data-autosave="saved"]').waitFor()
        const kept = JSON.parse(await saved())
        assert.equal(kept.v, 1)
        assert.equal(kept.fields.customer_name, `${who} Buyer`)
        assert.deepEqual(kept.items[0].files, ['koast.studio-logo.png'], 'file names only, never file data')
        await shot(pg, `form-stripe-art-autosaved-${label}.png`)

        // reload: the form comes back, says so, and nothing was created
        await pg.reload() // the url keeps the open form (#sales/new): a reload lands back on it
        await sales.locator('[data-autosave="restored"]').waitFor()
        assert.equal(await field('name').inputValue(), `${who} Buyer`)
        assert.equal(await field('email').inputValue(), `${who}@example.com`)
        assert.equal(await field('title').inputValue(), `${who} beat`)
        assert.equal(await field('amount (usd)').inputValue(), '80')
        assert.equal(await field('method').inputValue(), 'stripe')
        assert.match(await sales.locator('[data-autosave="restored"]').innerText(), /files aren’t kept: add koast\.studio-logo\.png again/)
        assert.equal((await api(`/api/admin/sales?q=${who}`)).data.sales.length, 0, 'restoring never creates a sale')
        await shot(pg, `form-restored-${label}.png`)

        // navigating away inside the admin and back keeps it too (saved on the way out)
        await field('private').fill('left mid-typing')
        await sales.getByRole('button', { name: 'all sales' }).click()
        await sales.getByRole('button', { name: 'new sale' }).click()
        assert.equal(await field('private').inputValue(), 'left mid-typing')

        // create: the kept draft is cleared at once; a fresh form starts blank on stripe again
        await sales.getByLabel('cover art file').setInputFiles(art)
        await sales.getByRole('button', { name: 'save draft' }).click()
        await sales.locator('.sale-title').waitFor()
        assert.equal(await saved(), null, 'cleared after a successful create')
        assert.equal((await api(`/api/admin/sales?q=${who}`)).data.sales.length, 1, 'exactly one sale')
        // draft edit in the browser: amount + method
        assert.equal(await sales.locator('[data-payment="view"] span').first().innerText(), '$80.00 · stripe')
        await sales.getByRole('button', { name: 'edit amount / method' }).click()
        await sales.locator('[data-payment="edit"]').getByLabel('method', { exact: true }).selectOption('zelle')
        await sales.locator('[data-payment="edit"]').getByLabel('amount (usd)', { exact: true }).fill('65')
        assert.equal(await sales.getByRole('button', { name: /^stripe link/ }).count(), 0, 'no link at the old amount while editing')
        await shot(pg, `draft-edit-open-${label}.png`, false)
        await sales.getByRole('button', { name: 'save amount / method' }).click()
        await sales.locator('[data-payment="view"]').waitFor()
        assert.equal(await sales.locator('[data-payment="view"] span').first().innerText(), '$65.00 · zelle')
        assert.equal(await sales.locator('.sale-title + p').innerText(), '$65.00 · zelle')
        assert.ok(await sales.getByRole('button', { name: 'paid · send files' }).isVisible(), 'now a manual sale: record the payment')
        await shot(pg, `draft-edit-saved-${label}.png`, false)
        await openNew()
        assert.equal(await field('name').inputValue(), '')
        assert.equal(await field('method').inputValue(), 'stripe')
        assert.equal(await sales.locator('[data-autosave="restored"]').count(), 0)

        // discard: the form starts over and nothing is kept
        await field('name').fill('throw away')
        await sales.locator('[data-autosave="saved"]').waitFor()
        await sales.getByRole('button', { name: 'discard' }).click()
        assert.equal(await field('name').inputValue(), '')
        assert.equal(await saved(), null)

        // stale (a week old) or foreign data is dropped, not restored
        await pg.evaluate(([k, at]) => localStorage.setItem(k, JSON.stringify({ v: 1, at, fields: { customer_name: 'old', customer_email: '', amount: '', payment_method: 'zelle', payment_label: '', notes: '' }, items: [{ beat_title: 'old', beat_ref: '', license_type: 'lease', custom_terms: '', terms: false, files: [] }] })), [KEY, Date.now() - 8 * 24 * 3600 * 1000])
        await openNew()
        assert.equal(await field('name').inputValue(), '')
        assert.equal(await saved(), null, 'stale draft removed')
        await pg.evaluate((k) => localStorage.setItem(k, '{"v":9}'), KEY)
        await openNew()
        assert.equal(await field('method').inputValue(), 'stripe')
        assert.equal(await saved(), null, 'unknown shape removed')

        // the list: filters + small square cover art on rows
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        const chip = (n) => sales.getByRole('group', { name: 'filter sales by status' }).getByRole('button', { name: new RegExp(`^${n}\\b`) })
        await chip('drafts').click()
        await pg.waitForFunction(() => document.querySelector('[data-filter="draft"]')?.getAttribute('aria-pressed') === 'true' && !!document.querySelector('ul[aria-label="sales"]'))
        await sales.locator('ul[aria-label="sales"] li').first().waitFor()
        const statuses = await sales.locator('ul[aria-label="sales"] .sale-row .text-right .t-small').allInnerTexts()
        assert.ok(statuses.length > 0 && statuses.every((x) => x.startsWith('draft')), statuses.join(' | '))
        const row = sales.getByRole('button', { name: new RegExp(`, ${who} Buyer$`) })
        await row.locator('.sale-thumb[data-state="ok"] img').waitFor()
        const rt = await row.locator('.sale-thumb').evaluate((el) => {
          const i = el.querySelector('img')
          const r = el.getBoundingClientRect()
          return { w: r.width, h: r.height, fit: getComputedStyle(i).objectFit, alt: i.alt }
        })
        assert.deepEqual([Math.round(rt.w), Math.round(rt.h), rt.fit, rt.alt], [40, 40, 'cover', ''])
        const blank = await sales.locator('.sale-thumb[data-state="none"]').first().boundingBox()
        if (blank) assert.deepEqual([Math.round(blank.width), Math.round(blank.height)], [40, 40], 'rows without art keep the same square')
        await shot(pg, `list-filter-drafts-${label}.png`, false)
        await chip('paid').click()
        await pg.waitForFunction(() => document.querySelector('[data-filter="paid"]')?.getAttribute('aria-pressed') === 'true')
        await pg.waitForFunction(() => [...document.querySelectorAll('ul[aria-label="sales"] .sale-row .text-right .t-small')].every((e) => e.textContent.startsWith('paid')))
        await shot(pg, `list-filter-paid-${label}.png`, false)
        // kept for the session: back from a sale, or a reload, lands on the same filter
        await pg.reload()
        await pg.waitForFunction(() => document.querySelector('[data-filter="paid"]')?.getAttribute('aria-pressed') === 'true')
        await chip('all').click()
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
  })

  test('license version labels stay internal: never shown to the customer or in the admin, still stored', async (t) => {
    // a visible version label: "v2", "V2", "(v2)", "license v2", "v2 license", "version 2"
    const LABEL = /\b[vV]\d+\b|\bversion\s+\d+\b/i
    const visible = (html) => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<head[\s\S]*?<\/head>/gi, '').replace(/<[^>]+>/g, ' ')
    // the lease template was saved earlier in this run, so its version is above 1
    const c = (await newSale({ customer_name: 'Version Check', customer_email: 'vcheck@example.com', beat_title: 'Hidden Version', license_type: 'lease', amount: '40', payment_method: 'zelle' })).data
    const version = c.items[0].license_version
    assert.ok(version >= 2, `lease is v${version}`)
    // internal: the version is kept on the sale, its beat row and in the API data, exactly as before
    assert.equal(c.sale.license_version, version)
    assert.equal(d1json(`SELECT license_version FROM sales WHERE id = '${c.sale.id}'`)[0].license_version, version)
    assert.equal(d1json(`SELECT license_version FROM sale_items WHERE sale_id = '${c.sale.id}'`)[0].license_version, version)
    const tpl = (await api('/api/admin/sales/licenses')).data.templates.find((x) => x.type === 'lease')
    assert.equal(tpl.version, version, 'template version still tracked')

    // the admin timeline: new events name the license without a version; an older stored "(Lease v2)" is shown without it
    const created = c.events.find((e) => e.type === 'created')
    assert.ok(created.detail.includes('Hidden Version (Lease)') && !LABEL.test(created.detail), created.detail)
    d1(`INSERT INTO sale_events (sale_id, at, type, detail) VALUES ('${c.sale.id}', '2026-01-01T00:00:00Z', 'created', 'KST-100 · Old Beat (Lease v2), Other (Unlimited V10) · $50.00 · Zelle')`)
    const ev = (await api(`/api/admin/sales/${c.sale.id}`)).data.events.find((e) => e.detail.includes('Old Beat'))
    assert.equal(ev.detail, 'KST-100 · Old Beat (Lease), Other (Unlimited) · $50.00 · Zelle')
    assert.match(d1json(`SELECT detail FROM sale_events WHERE sale_id = '${c.sale.id}' AND detail LIKE '%Old Beat%'`)[0].detail, /\(Lease v2\)/, 'the stored row is untouched')

    // customer: email, download page, license .txt and .pdf
    await upload(c.sale.id, 'hv.mp3', mp3(), { item_id: c.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${c.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle' } })).status, 200)
    const [m] = emailsTo('vcheck@example.com')
    const url = linkFrom(m)
    const txt = await (await fetch(`${url}/license.txt`)).text()
    const raw = Buffer.from(await (await fetch(`${url}/license.pdf`)).arrayBuffer()).toString('latin1')
    const pdfText = [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((x) => x[1]).join('\n')
    const page = (await fetchText(url)).text
    assert.ok(txt.split('\n').includes('License: Lease'), 'the License row is the name alone')
    assert.ok(pdfText.includes('LICENSE') && pdfText.includes('Lease') && pdfText.length > 200, 'pdf text was read')
    for (const [where, text] of [['email text', m.body.text], ['email html', visible(m.body.html)], ['email subject', m.body.subject], ['license.txt', txt], ['license.pdf', pdfText], ['download page', visible(page)]])
      assert.ok(!LABEL.test(text), `${where}: ${text.match(LABEL)?.[0]}`)
    assert.ok(!/\(\s*\)|  +\S|· ·|·\s*$/m.test(txt.split('-'.repeat(72))[0].replace(/^(\S+(?: \S+)*) {2,}/gm, '$1 ')), 'no empty parentheses or dangling separators in the table')

    // admin, in a browser: the sale's beat card and the license templates show no version
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const browser = await chromium.launch()
    try {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      await ctx.addCookies([{ name: cookie.slice(0, cookie.indexOf('=')), value: cookie.slice(cookie.indexOf('=') + 1), url: site.base }])
      const pg = await ctx.newPage()
      await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
      await pg.getByRole('button', { name: new RegExp(`open ${c.sale.order}, `) }).click()
      await pg.locator('.sale-title').waitFor()
      await pg.locator('#admin-sales').getByText('KST-100 · Old Beat (Lease)').waitFor()
      const saleText = await pg.locator('#admin-sales').innerText()
      assert.ok(!LABEL.test(saleText), `sale view: ${saleText.match(LABEL)?.[0]}`)
      assert.ok(saleText.includes('lease\n') || /\blease\b/.test(saleText))
      await pg.locator('#admin-sales').getByRole('button', { name: 'licenses' }).click()
      await pg.locator('#admin-sales').getByText('placeholders:').waitFor()
      const asides = await pg.locator('#admin-sales .sale-block h3 + span').allInnerTexts()
      assert.ok(asides.length >= 5, asides.join(' | '))
      assert.ok(asides.every((a) => a === 'default' || /^[a-z]{3} \d/.test(a) || a === 'edited'), asides.join(' | '))
      const libText = await pg.locator('#admin-sales').innerText()
      assert.ok(!/\b[vV]\d+\b/.test(libText.replace(/\{\{[a-z]+\}\}/g, '')), `licenses tab: ${libText.match(/\b[vV]\d+\b/)?.[0]}`)
      await ctx.close()
    } finally {
      await browser.close()
    }
  })

  test('stripe button is never dead: a no-files sale (like KST-759) confirms in the page, makes the link, gets paid and delivers; a sale with files still delivers them (real browser)', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    // KST-759's shape: a stripe sale whose beat has no files. A second one with an mp3 + stems.
    const bare = (await newSale({ customer_name: 'Dead Button', customer_email: 'deadbutton@example.com', beat_title: 'No Files Beat', amount: '50', payment_method: 'stripe' })).data
    const full = (await newSale({ customer_name: 'Has Files', customer_email: 'hasfiles@example.com', beat_title: 'Files Beat', amount: '50', payment_method: 'stripe' })).data
    await upload(full.sale.id, 'Files Beat.mp3', mp3(), { item_id: full.items[0].id, slot: 'mp3' })
    await upload(full.sale.id, 'Files Beat stems.zip', zip(3000), { item_id: full.items[0].id, slot: 'stems' })

    const shotDir = process.env.SALES_SHOTS
    const browser = await chromium.launch()
    const linksBefore = mock.stripe.filter((r) => r.path === '/v1/payment_links').length
    try {
      const name = cookie.slice(0, cookie.indexOf('=')), value = cookie.slice(cookie.indexOf('=') + 1)
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shotDir ? 2 : 1 })
      await ctx.addCookies([{ name, value, url: site.base }])
      const pg = await ctx.newPage()
      // a browser that never shows native dialogs (in-app browsers, "block dialogs from this site"): confirm() is
      // false at once. Playwright does exactly that when nothing handles the dialog. The button must still work.
      const native = []
      pg.on('dialog', (d) => (native.push(d.message()), d.dismiss()))
      const open = async (sale) => {
        await pg.goto(`${site.base}/admin?v=${Date.now()}#sales`)
        await pg.getByRole('button', { name: new RegExp(`open ${sale.order}, `) }).click()
      }

      // (1) no files: the button asks in the page, cancel does nothing, confirm makes the link
      await open(bare.sale)
      const btn = pg.getByRole('button', { name: 'stripe link · $50.00' })
      await btn.click()
      const ask = pg.getByRole('alertdialog')
      await ask.waitFor({ timeout: 3000 })
      assert.match(await ask.innerText(), /no files uploaded: the customer gets the license only\. make the link anyway\?/)
      if (shotDir) await pg.screenshot({ path: join(shotDir, 'stripe-confirm-phone.png') })
      await ask.getByRole('button', { name: 'go back' }).click()
      assert.equal(await ask.count(), 0, 'go back closes it')
      assert.equal((await api(`/api/admin/sales/${bare.sale.id}`)).data.sale.status, 'draft', 'go back changes nothing')
      await btn.click()
      await pg.getByRole('alertdialog').getByRole('button', { name: 'make the link' }).click()
      await pg.getByText('waiting for payment').waitFor({ timeout: 5000 })
      assert.deepEqual(native, [], 'no native dialog was needed')
      const linked = (await api(`/api/admin/sales/${bare.sale.id}`)).data.sale
      assert.equal(linked.status, 'awaiting_payment')
      assert.match(linked.payment_url, /^https:\/\/buy\.stripe\.com\/test_\d+\?prefilled_email=deadbutton%40example\.com$/)
      const call = mock.stripe.filter((r) => r.path === '/v1/payment_links').at(-1)
      assert.equal(call.params['metadata[sale_id]'], bare.sale.id)
      assert.equal(call.params['metadata[app]'], 'koast')
      assert.equal(call.params['payment_intent_data[metadata][app]'], 'koast')
      if (shotDir) await pg.screenshot({ path: join(shotDir, 'stripe-linked-phone.png'), fullPage: true })

      // (3) with files: no question, straight to the link
      await open(full.sale)
      await pg.getByRole('button', { name: 'stripe link · $50.00' }).click()
      await pg.getByText('waiting for payment').waitFor({ timeout: 5000 })
      assert.equal(await pg.getByRole('alertdialog').count(), 0)
      assert.deepEqual(native, [])
      await ctx.close()
    } finally {
      await browser.close()
    }
    assert.equal(mock.stripe.filter((r) => r.path === '/v1/payment_links').length, linksBefore + 2, 'exactly one link per sale')

    // both get paid through the signed webhook, the same way stripe calls it
    const pay = async (sale, pi) => {
      const s = (await api(`/api/admin/sales/${sale.id}`)).data.sale
      const r = await webhook({ id: `evt_${randomBytes(6).toString('hex')}`, type: 'checkout.session.completed', data: { object: { id: `cs_${pi}`, object: 'checkout.session', payment_link: s.stripe_link_id, payment_status: 'paid', amount_total: 5000, currency: 'usd', payment_intent: pi, metadata: { sale_id: sale.id, order: sale.order, app: 'koast' } } } })
      assert.equal(r.status, 200)
      assert.deepEqual(r.data, { received: true })
      return (await api(`/api/admin/sales/${sale.id}`)).data.sale
    }

    // (2) the no-files sale: paid, one email that opens the page, the page shows the license and no file list
    const bp = await pay(bare.sale, 'pi_dead_button')
    assert.equal(bp.status, 'paid')
    const [bm] = emailsTo('deadbutton@example.com')
    assert.equal(emailsTo('deadbutton@example.com').length, 1)
    assert.equal(bm.body.subject, 'Your files are ready')
    assert.ok(!/no files/.test(bm.body.text) && bm.body.text.includes('everything for your order is on your download page.'))
    const bl = linkFrom(bm)
    const bpage = await fetchText(bl)
    assert.equal(bpage.status, 200)
    assert.ok(bpage.text.includes('<h1>your license.</h1>') && !bpage.text.includes('class="fname"'))
    for (const [ext, type] of [['pdf', 'application/pdf'], ['txt', 'text/plain; charset=utf-8']]) {
      const r = await fetch(`${bl}/${ext}`)
      assert.equal(r.status, 200, ext)
      assert.equal(r.headers.get('content-type'), type)
    }

    // (3) the sale with files: paid, the email and page carry both files and they download
    const fp = await pay(full.sale, 'pi_has_files')
    assert.equal(fp.status, 'paid')
    const [fm] = emailsTo('hasfiles@example.com')
    assert.equal(fm.body.subject, 'Your files are ready')
    const fpage = await fetchText(linkFrom(fm))
    assert.equal((fpage.text.match(/class="fname"/g) ?? []).length, 2)
    for (const f of (await api(`/api/admin/sales/${full.sale.id}`)).data.items[0].files.filter((x) => x.kind !== 'artwork')) {
      const r = await fetch(`${linkFrom(fm)}/${f.id}`)
      assert.equal(r.status, 200, f.filename)
      assert.equal(Buffer.from(await r.arrayBuffer()).length, f.size)
    }
  })

  test('older sales keep working: no beat rows, no slots, KS- order number', async () => {
    // a sale exactly as it was stored before migration 0005 (and before the K- prefix)
    const s = (await newSale({ customer_name: 'Old Timer', customer_email: 'old@example.com', beat_title: 'Vintage' })).data.sale
    const code = s.id.slice(2, 10).toUpperCase()
    d1(`DELETE FROM sale_items WHERE sale_id = '${s.id}'; UPDATE sales SET order_no = NULL, license_terms = 'LEASE LICENSE. Order KS-${code}, dated today.' WHERE id = '${s.id}'`)
    const old = (await api(`/api/admin/sales/${s.id}`)).data
    assert.equal(old.sale.order, `KS-${code}`)
    assert.equal(old.items.length, 1)
    assert.equal(old.items[0].id, 'main')
    assert.equal(old.items[0].beat_title, 'Vintage')
    // plain upload (no beat, no slot), exactly like the old admin did
    assert.equal((await upload(s.id, 'vintage.mp3', mp3())).status, 200)
    // and a slot upload on it lands on its one beat
    assert.equal((await upload(s.id, 'vintage.png', png(), { item_id: 'main', slot: 'artwork' })).status, 200)
    const files = (await api(`/api/admin/sales/${s.id}`)).data.items[0].files
    assert.deepEqual(files.map((f) => [f.filename, f.item_id, f.slot]), [['vintage.mp3', null, null], ['vintage.png', null, 'artwork']])
    const p = await api(`/api/admin/sales/${s.id}/record-payment`, { method: 'POST', body: { method: 'free' } })
    assert.equal(p.status, 200)
    const [m] = emailsTo('old@example.com')
    assert.equal(m.body.subject, 'Your files are ready')
    assert.ok(m.body.text.startsWith('ORDER CONFIRMED.\n') && !m.body.text.includes(`KS-${code}`) && m.body.text.includes('YOUR ORDER\nVintage\n'), 'no order line; the older order number stays on the page')
    const page = await fetchText(linkFrom(m))
    assert.equal(page.status, 200)
    for (const t of [`order KS-${code}`, 'vintage.mp3', '<span class="item-title">Vintage</span>', 'alt="cover art for Vintage"']) assert.ok(page.text.includes(t), t)
    assert.ok(!page.text.includes('vintage.png'), 'the older sale shows its artwork as the cover, not a file')
    const lic = await fetch(`${linkFrom(m)}/license.txt`)
    assert.match(lic.headers.get('content-disposition'), new RegExp(`koast-license-KS-${code}-vintage\\.txt`))
    assert.deepEqual((await api(`/api/admin/sales?q=KS-${code}`)).data.sales.map((x) => x.id), [s.id])
    // a K- sale (made after the K- prefix, before KST numbers) keeps its K- number and is still found by it
    const k = (await newSale({ customer_name: 'K Era', customer_email: 'kera@example.com', beat_title: 'Middle' })).data.sale
    const kc = k.id.slice(2, 10).toUpperCase()
    d1(`UPDATE sales SET order_no = NULL WHERE id = '${k.id}'`)
    assert.equal((await api(`/api/admin/sales/${k.id}`)).data.sale.order, `K-${kc}`)
    for (const q of [`K-${kc}`, kc.toLowerCase()]) assert.deepEqual((await api(`/api/admin/sales?q=${q}`)).data.sales.map((x) => x.id), [k.id], q)
  })

  test('value price: optional per beat, validated, editable until sent; a $0 receipt crosses it out with "$0 / trade", a paid one never; charge, page and license unchanged', async () => {
    // blank (and absent) saves, and stores nothing
    const blank = await newSale({ customer_name: 'Blank Value', customer_email: 'blankvalue@example.com', beat_title: 'No Value Beat', value_price: '' })
    assert.equal(blank.status, 200, JSON.stringify(blank.data))
    assert.equal(blank.data.items[0].value_cents, null)
    assert.equal(d1json(`SELECT value_cents FROM sale_items WHERE id = '${blank.data.items[0].id}'`)[0].value_cents, null)
    const absent = await newSale({ customer_name: 'Absent Value', customer_email: 'absentvalue@example.com', beat_title: 'Absent Beat' })
    assert.equal(absent.status, 200)
    assert.equal(absent.data.items[0].value_cents, null)
    // validation: non-negative money in the sale amount's format, per beat
    for (const bad of ['-5', 'abc', '12.345', '100000.01', true]) {
      const r = await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'V', customer_email: 'v@example.com', amount: '0', payment_method: 'free', items: [{ beat_title: 'A', license_type: 'lease' }, { beat_title: 'B', license_type: 'lease', value_price: bad }] } })
      assert.equal(r.status, 422, String(bad))
      assert.ok(r.data.fields['items.1.value_price'], JSON.stringify(r.data.fields))
      assert.ok(!r.data.fields['items.0.value_price'])
    }

    // a trade: two beats, one with a value price ("$1,250" style input), one without; $0 + Other label
    const c = await api('/api/admin/sales', {
      method: 'POST',
      body: { customer_name: 'Trade Partner', customer_email: 'tradevalue@example.com', amount: '0', payment_method: 'other', payment_label: 'Studio Time', items: [{ beat_title: 'Swap Beat', license_type: 'lease', value_price: '$1,250' }, { beat_title: 'Gift Beat', license_type: 'lease', value_price: '' }] },
    })
    assert.equal(c.status, 200, JSON.stringify(c.data))
    const [swap, gift] = c.data.items
    assert.equal(swap.value_cents, 125000)
    assert.equal(gift.value_cents, null)
    // the charge is the sale's own: unchanged by the value price
    assert.equal(c.data.sale.amount_cents, 0)
    assert.equal(c.data.sale.paid_text, 'Studio Time')
    // editable while draft: change, add, clear (blank), and bad input is refused
    const sid = c.data.sale.id
    assert.equal((await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { [swap.id]: '-1' } } })).status, 422)
    assert.equal((await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { i_nope: '5' } } })).status, 422)
    let e = await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { [gift.id]: '80' } } })
    assert.equal(e.status, 200)
    assert.deepEqual(e.data.items.map((i) => i.value_cents), [125000, 8000])
    e = await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { [gift.id]: '' } } })
    assert.deepEqual(e.data.items.map((i) => i.value_cents), [125000, null])
    e = await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { [swap.id]: '250' } } })
    assert.deepEqual(e.data.items.map((i) => i.value_cents), [25000, null])
    assert.ok(e.data.events.some((x) => x.type === 'value_price' && x.detail === 'Swap Beat: value price $250.00'))
    assert.ok(e.data.events.some((x) => x.type === 'value_price' && x.detail === 'Gift Beat: value price cleared'))
    assert.equal(e.data.sale.amount_cents, 0, 'still no charge')
    const termsBefore = e.data.items.map((i) => i.license_terms)

    // send it
    for (const it of c.data.items) await upload(sid, `${it.beat_title}.mp3`, mp3(), { item_id: it.id, slot: 'mp3' })
    const p = await api(`/api/admin/sales/${sid}/record-payment`, { method: 'POST', body: { method: 'other', payment_label: 'Studio Time' } })
    assert.equal(p.status, 200, JSON.stringify(p.data))
    assert.equal(p.data.sale.amount_cents, 0)
    assert.equal(p.data.sale.paid_text, 'Studio Time')
    assert.deepEqual(p.data.items.map((i) => i.license_terms), termsBefore, 'license copy untouched')
    // locked once the receipt is out
    assert.equal((await api(`/api/admin/sales/${sid}`, { method: 'PATCH', body: { value_price: { [swap.id]: '999' } } })).status, 409)

    const [m] = emailsTo('tradevalue@example.com')
    const { html, text } = m.body
    const url = linkFrom(m) // no license words, button = text link
    assert.ok(html.includes('<s style="text-decoration:line-through;">$250.00</s>&nbsp;&nbsp;$0 / trade</p>'), 'crossed-out value, then $0 / trade')
    assert.equal((html.match(/<s\b/g) ?? []).length, 1, 'only the beat with a value price')
    assert.ok(text.includes('YOUR ORDER\nSwap Beat\nMP3\n$250.00 value, $0 / trade\n\nGift Beat\nMP3\n\n'), text)
    assert.ok(text.includes('PAYMENT\npaid with: Studio Time\n\n'), 'payment rows are the sale\'s own')
    assert.ok(!/\$250/.test(html.slice(html.indexOf('>Payment</p>'))))
    // prior email rules still hold
    assert.ok(!html.includes(c.data.sale.order) && !text.includes(c.data.sale.order) && text.includes('thanks trade.') && !/#a9a397|#858075/.test(html) && !html.includes('btn-ring'))
    // the download page and license files never show it
    const page = (await fetchText(url)).text
    assert.ok(!page.includes('$250') && !page.includes('<s>') && !/\$0 \/ trade/.test(page), 'not on the download page')
    for (const f of ['txt', 'txt-2']) {
      const t = (await fetchText(`${url}/${f}`)).text
      assert.ok(t.includes('Studio Time') && !t.includes('250.00') && !t.includes('$0 / trade') && !/value price/i.test(t), f)
    }
    // stored as given, on the beat; the sale row unchanged
    assert.deepEqual(d1json(`SELECT value_cents FROM sale_items WHERE sale_id = '${sid}' ORDER BY position`).map((r) => r.value_cents), [25000, null])
    assert.equal(d1json(`SELECT amount_cents FROM sales WHERE id = '${sid}'`)[0].amount_cents, 0)

    // a paid sale (total > $0) with a value price: saved and kept, but the receipt never says "$0 / trade" or crosses
    // anything out; its price line and total are the sale's own
    const pd = await api('/api/admin/sales', { method: 'POST', body: { customer_name: 'Paid Value', customer_email: 'paidvalue@example.com', amount: '90', payment_method: 'venmo', items: [{ beat_title: 'Paid Beat', license_type: 'lease', value_price: '300' }] } })
    assert.equal(pd.status, 200, JSON.stringify(pd.data))
    assert.equal(pd.data.items[0].value_cents, 30000, 'saving it on a paid sale is not blocked')
    await upload(pd.data.sale.id, 'paid.mp3', mp3(), { item_id: pd.data.items[0].id, slot: 'mp3' })
    const pp = await api(`/api/admin/sales/${pd.data.sale.id}/record-payment`, { method: 'POST', body: { method: 'venmo' } })
    assert.equal(pp.status, 200, JSON.stringify(pp.data))
    assert.equal(pp.data.sale.amount_cents, 9000)
    const [pm] = emailsTo('paidvalue@example.com')
    linkFrom(pm)
    assert.ok(!/<s[\s>]/.test(pm.body.html) && !pm.body.html.includes('$300') && !pm.body.html.includes('trade'), 'no crossed-out value, no $0 / trade (html)')
    assert.ok(!pm.body.text.includes('$300') && !pm.body.text.includes('trade') && !pm.body.text.includes('value,'), 'none in the plain text')
    assert.ok(pm.body.text.includes('YOUR ORDER\nPaid Beat\nMP3\n$90.00\n') && pm.body.text.includes('PAYMENT\nsubtotal: $90.00\npaid with: Venmo\ntotal paid: $90.00\n'), 'its own price and total')
    assert.equal(d1json(`SELECT value_cents FROM sale_items WHERE sale_id = '${pd.data.sale.id}'`)[0].value_cents, 30000, 'the stored value is kept')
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

  test('download page: item then order, collapsed terms with pdf / txt, "license" at most twice, landing socials in the footer (real browser)', async (t) => {
    let chromium
    try {
      chromium = createRequire(import.meta.url)('playwright').chromium
    } catch {
      return t.skip('playwright not installed here')
    }
    const c = (await newSale({ customer_name: 'Collapse Buyer', customer_email: 'collapse@example.com', beat_title: 'Fold Beat', license_type: 'unlimited', amount: '45', payment_method: 'zelle', custom_terms: 'Credit "prod. koast" everywhere.' })).data
    await upload(c.sale.id, 'fold.mp3', mp3(), { item_id: c.items[0].id, slot: 'mp3' })
    assert.equal((await api(`/api/admin/sales/${c.sale.id}/record-payment`, { method: 'POST', body: { method: 'zelle' } })).status, 200)
    const url = linkFrom(emailsTo('collapse@example.com')[0])
    const browser = await chromium.launch()
    try {
      const shotDir = process.env.SALES_SHOTS
      // the landing page itself: its social links are the ones the footers must copy
      {
        const home = await browser.newPage()
        await home.goto(`${site.base}/`)
        await home.locator('.home-socials a').first().waitFor()
        const landing = await home.locator('.home-socials a').evaluateAll((as) => as.map((a) => ({ label: a.getAttribute('aria-label'), href: a.href })))
        assert.deepEqual(landing, LANDING_SOCIALS, 'the Home page renders these socials, in this order')
        await home.close()
      }
      for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'phone']]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: shotDir ? 2 : 1 })
        const pg = await ctx.newPage()
        await pg.goto(url)
        const lic = pg.locator('.license')
        assert.equal(await lic.locator('.lic-sum').innerText(), 'Unlimited · non-exclusive, with stems · custom terms')
        // no header above the item; the order sits on the very next line under it
        const order = await pg.locator('.order').evaluate((el) => [...el.children].map((c) => ({ cls: c.className, text: c.innerText.trim(), top: Math.round(c.getBoundingClientRect().top), bottom: Math.round(c.getBoundingClientRect().bottom) })))
        assert.deepEqual(order.map((o) => o.cls), ['item', 'meta-line', 'meta-line', 'meta-line'], label)
        assert.ok(order[0].text.startsWith('Fold Beat') && order[1].text === `order ${c.sale.order}`, `${label}: ${order[0].text} / ${order[1].text}`)
        assert.ok(order[1].top - order[0].bottom <= 12, `${label}: order line directly under the item (${order[1].top - order[0].bottom}px)`)
        assert.equal(await pg.locator('main > h1 + .order').count(), 1, 'the headline is the only thing above the item')
        assert.ok(!/receipt/i.test(await pg.locator('main').innerText()), 'no receipt header')
        // details: one field per row, stacked (label above value, one column), in order
        const facts = await lic.locator('.lic-facts > div').evaluateAll((rows) =>
          rows.map((r) => {
            const dt = r.querySelector('dt').getBoundingClientRect(), dd = r.querySelector('dd').getBoundingClientRect()
            return { k: r.querySelector('dt').textContent, x: Math.round(dt.left), dx: Math.round(dd.left), below: dd.top >= dt.bottom - 1, top: Math.round(r.getBoundingClientRect().top) }
          }),
        )
        assert.deepEqual(facts.map((f) => f.k), ['Licensor', 'Licensee'], `${label}: order, date, beat and fee are not repeated`)
        assert.ok(facts.every((f) => f.x === facts[0].x && f.dx === facts[0].x && f.below), `${label}: stacked, one column`)
        assert.ok(facts.every((f, i) => i === 0 || f.top > facts[i - 1].top), `${label}: one field per row`)
        // collapsed: the full text and custom terms are hidden, the downloads are visible
        const details = lic.locator('details.lic-full')
        assert.equal(await details.evaluate((d) => d.open), false, `${label}: collapsed by default`)
        assert.equal(await lic.locator('details .terms').first().isVisible(), false)
        assert.equal(await pg.getByText('Credit "prod. koast" everywhere.').isVisible(), false)
        for (const ext of ['pdf', 'txt']) {
          const a = pg.getByRole('link', { name: `${ext}: Fold Beat` })
          assert.ok(await a.isVisible(), `${label}: ${ext} download visible while collapsed`)
          assert.equal(await a.innerText(), ext)
          assert.ok((await a.getAttribute('href')).endsWith(`/${ext}`))
          const res = await pg.request.get(new URL(await a.getAttribute('href'), url).href)
          assert.equal(res.status(), 200, ext)
          assert.equal(res.headers()['content-type'], ext === 'pdf' ? 'application/pdf' : 'text/plain; charset=utf-8')
        }
        assert.ok(await pg.getByText('read the full terms').isVisible())
        // "license" at most twice on the page, as read: visible text plus accessible names, the terms themselves aside
        const words = await pg.evaluate(() => {
          const clone = document.body.cloneNode(true)
          clone.querySelectorAll('.terms, style, script').forEach((n) => n.remove())
          const names = [...document.querySelectorAll('[aria-label], [alt], [title]')].map((n) => [n.getAttribute('aria-label'), n.getAttribute('alt'), n.getAttribute('title')].join(' '))
          return [document.title, clone.textContent, ...names].join(' ')
        })
        const n = (words.match(/\blicenses?\b/gi) ?? []).length
        assert.ok(n <= 2, `${label}: "license" appears ${n} times`)
        // footer: the landing page's socials, same set, order and addresses
        const foot = await pg.locator('footer .socials a').evaluateAll((as) => as.map((a) => ({ label: a.getAttribute('aria-label'), href: a.href, svg: !!a.querySelector('svg'), w: a.getBoundingClientRect().width, h: a.getBoundingClientRect().height })))
        assert.deepEqual(foot.map(({ label, href }) => ({ label, href })), LANDING_SOCIALS, `${label}: footer socials`)
        assert.ok(foot.every((f) => f.svg && f.w >= 44 && f.h >= 44), `${label}: icon marks with tappable targets`)
        assert.deepEqual(await pg.locator('footer .socials li').evaluateAll((ls) => ls.map((l) => getComputedStyle(l).borderBottomWidth)), ['0px', '0px', '0px'], `${label}: no file-row rules under the icons`)
        if (shotDir) {
          await pg.screenshot({ path: join(shotDir, `download-license-collapsed-${label}.png`), fullPage: true })
          await pg.locator('footer').scrollIntoViewIfNeeded()
          await pg.screenshot({ path: join(shotDir, `download-footer-${label}.png`) })
        }
        // expand: the full license and the custom terms show; collapse again
        await pg.getByText('read the full terms').click()
        assert.equal(await details.evaluate((d) => d.open), true)
        assert.ok(await lic.locator('details .terms').first().isVisible())
        assert.ok((await lic.locator('details .terms').first().innerText()).startsWith('Koast grants Collapse Buyer'))
        assert.ok(await pg.getByText('Credit "prod. koast" everywhere.').isVisible())
        assert.ok(await pg.getByText('hide the full terms').isVisible())
        const visible = await pg.locator('body').innerText()
        assert.ok(!/\b[vV]\d+\b|\bversion\s+\d+\b/i.test(visible), `${label}: no version label`)
        if (shotDir) await pg.screenshot({ path: join(shotDir, `download-license-expanded-${label}.png`), fullPage: true })
        await pg.getByText('hide the full terms').click()
        assert.equal(await details.evaluate((d) => d.open), false)
        // no sideways scroll on the phone
        assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no horizontal overflow`)
        await ctx.close()
      }
    } finally {
      await browser.close()
    }
  })

  test('stripe product image: the beat\'s public catalog cover when it has one, never a private file', async () => {
    const { beats } = await (await fetch(`${site.base}/api/beats`)).json()
    const beat = beats.find((b) => /^https:\/\//.test(b.artwork) && beats.filter((x) => x.title.trim().toLowerCase() === b.title.trim().toLowerCase()).length === 1)
    assert.ok(beat, 'the catalog has a beat with public artwork')
    const make = async (fields) => {
      const c = await newSale({ customer_name: 'Image Buyer', customer_email: 'image@example.com', license_type: 'lease', amount: '30', payment_method: 'stripe', ...fields })
      assert.equal(c.status, 200)
      const before = mock.stripe.length
      assert.equal((await api(`/api/admin/sales/${c.data.sale.id}/stripe-link`, { method: 'POST', body: { no_files: true } })).status, 200)
      return mock.stripe.slice(before).find((x) => x.path === '/v1/products').params
    }
    // by BeatStars id
    const byRef = await make({ beat_title: 'Typed Differently', beat_ref: beat.id })
    assert.equal(byRef['images[0]'], beat.artwork)
    assert.ok(!('images[1]' in byRef))
    // by a title only one catalog beat has
    const byTitle = await make({ beat_title: beat.title.toUpperCase() })
    assert.equal(byTitle['images[0]'], beat.artwork)
    assert.ok(!/KST-/.test(byTitle.name))
    // not in the catalog: no image at all (its uploaded artwork stays private)
    const none = await make({ beat_title: 'Not A Catalog Beat 9137' })
    assert.ok(!Object.keys(none).some((k) => k.startsWith('images[')), 'no image')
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
