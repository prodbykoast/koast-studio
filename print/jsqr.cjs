// node jsqr.cjs a.png [b.png ...] -> one decoded string (or empty line) per file. Second, independent QR decoder for qc.py.
const fs = require('fs')
const { PNG } = require('pngjs')
const jsQR = require('jsqr')
for (const f of process.argv.slice(2)) {
  const png = PNG.sync.read(fs.readFileSync(f))
  const r = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'attemptBoth' })
  console.log(JSON.stringify(r ? r.data : null))
}
