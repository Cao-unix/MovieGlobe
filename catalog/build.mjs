import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { gzipSync } from 'node:zlib'
import queries from './queries.mjs'
import { generate } from './catalog.mjs'

const cache = new URL('../.cache/catalog/', import.meta.url)
const output = new URL('../web/data/', import.meta.url)
const offline = process.argv.includes('--cached')
await mkdir(cache, { recursive: true })
await mkdir(output, { recursive: true })

async function load(key, query) {
  const file = new URL(key + '.json', cache)
  if (offline) return JSON.parse(await readFile(file, 'utf8')).results.bindings
  const url = new URL('https://query.wikidata.org/sparql')
  url.search = '?query=' + encodeURIComponent(query) + '&format=json'
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'MovieGlobe/1.0 (https://github.com/Cao-unix/MovieGlobe)',
      Accept: 'application/sparql-results+json'
    },
    signal: AbortSignal.timeout(100000)
  })
  if (!response.ok) {
    const delay = response.headers.get('retry-after')
    throw new Error(key + ' WDQS HTTP ' + response.status + (delay ? ' Retry-After ' + delay : ''))
  }
  const text = await response.text()
  const rows = JSON.parse(text).results.bindings
  if (!Array.isArray(rows) || !rows.length) throw Error('Missing bindings for ' + key)
  await writeFile(file, text)
  return rows
}

const rows = {}
for (const [key, query] of Object.entries(queries)) {
  rows[key] = await load(key, query)
  console.log(key, rows[key].length, 'bindings')
  if (!offline) await wait(3000)
}

const data = generate(rows)
if (data.locations.length < 10000 || data.fallback.length < 10000) throw Error('Unexpected snapshot size')
for (const [name, list] of Object.entries(data)) {
  const path = new URL(name + '.json', output)
  const previous = await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return '[]'
  })
  if (list.length < JSON.parse(previous).length * 0.9) throw Error('Large decline in ' + name)
  const text = '[\n' + list.map(row => JSON.stringify(row)).join(',\n') + '\n]\n'
  console.log(name, list.length, 'rows;', Buffer.byteLength(text), 'bytes;', gzipSync(text).byteLength, 'gzipped')
  await writeFile(new URL(name + '.tmp', output), text)
}
for (const name of Object.keys(data)) {
  await rename(new URL(name + '.tmp', output), new URL(name + '.json', output))
}
