// Local development only. Serve the public web tree and adapt the same worker as production.
import { createServer } from 'node:http'
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import worker from './server/worker.mjs'

const port = Number(process.env.PORT ?? 4190)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT must be between 1 and 65535')
const local = new URL('http://127.0.0.1:' + port)
const root = await realpath(new URL('./web/', import.meta.url))
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
}))

async function serve(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  function reject(status) {
    req.resume()
    res.writeHead(status).end()
  }

  const { host, origin } = req.headersDistinct
  if (host?.length !== 1 || host[0] !== local.host) return reject(403)
  if (origin && (origin.length !== 1 || origin[0] !== local.origin)) return reject(403)
  const pathname = req.url.split('?', 1)[0]
  if (pathname === '/page') {
    if (req.method !== 'POST') return reject(405)
    if (!origin || req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return reject(403)
    if (Number(req.headers['content-length']) > 256) return reject(413)
    const chunks = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > 256) return reject(413)
      chunks.push(chunk)
    }

    // Adapt only a verified local request. Never propagate cookies or caller-supplied proxy headers.
    const response = await worker.fetch(new Request(new URL('/page', local), {
      method: 'POST',
      headers: {
        'Origin': 'https://cao-unix.github.io',
        'Content-Type': req.headers['content-type'] || '',
        'CF-Connecting-IP': req.socket.remoteAddress
      },
      body: Buffer.concat(chunks)
    }))
    res.writeHead(response.status, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(Buffer.from(await response.arrayBuffer()))
    return
  }

  if (!['GET', 'HEAD'].includes(req.method)) return reject(405)
  const path = pathname === '/' ? '/index.html' : pathname
  // Public assets have simple names only. Reject dotfiles, encoded separators and drive paths.
  const type = types.get(extname(path))
  if (!type || !/^\/(?:[a-z0-9_-][a-z0-9._-]*\/)*[a-z0-9_-][a-z0-9._-]*$/i.test(path)) return reject(404)
  const file = await realpath(join(root, path))
  if (!file.startsWith(root + sep)) return reject(404)
  const info = await stat(file)
  if (!info.isFile()) return reject(404)
  const data = req.method === 'HEAD' ? undefined : await readFile(file)
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data?.length ?? info.size })
  res.end(data)
}

createServer((req, res) => {
  serve(req, res).catch(error => {
    if (!res.headersSent) res.writeHead(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500)
    res.end()
  })
}).listen(port, '127.0.0.1', () => console.log('MovieGlobe ' + local.href))
