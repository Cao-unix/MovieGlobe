import { Converter } from 'opencc-js'

const simplify = Converter({ from: 't', to: 'cn' })
const qid = field => field?.value?.match(/\/entity\/(Q[1-9]\d*)$/)?.[1]
const validId = str => /^[1-9]\d{0,13}$/.test(str)
const label = field => field?.type === 'literal' ? field.value.replace(/\s+/gu, ' ').trim() : ''
const named = value => value && !/^Q\d+$/i.test(value)
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0
const tooBroad = new Set(['Q2', 'Q15', 'Q18', 'Q46', 'Q48', 'Q49', 'Q51', 'Q538', 'Q55643'])

// Wikidata's Earth WKT coordinates come in longitude, latitude order.
// Explicit non-Earth systems, unknown locations and the 0,0 sentinel are skipped.
export function coordinates(value) {
  const match = value?.match(/^Point\(([-+\d.eE]+) ([-+\d.eE]+)\)$/)
  if (!match) return null
  const lng = Number(match[1])
  const lat = Number(match[2])
  if (!(Math.abs(lng) <= 180 && Math.abs(lat) <= 90) || (lat === 0 && lng === 0)) return null
  return [Number(lat.toFixed(5)), Number(lng.toFixed(5))]
}

function readTitles(rows) {
  const byFilm = new Map()
  for (const row of rows) {
    const film = qid(row.film)
    const original = label(row.title)
    const title = [label(row.labelZh), label(row.labelEn), original].find(named)
    if (!film || !title) continue
    const year = Number(row.year?.value)
    const alt = [original, label(row.labelEn)].find(value => named(value) && value !== title) || ''
    const previous = byFilm.get(film)
    if (!previous || (alt && (!previous.alt || alt < previous.alt))) {
      byFilm.set(film, { title: row.labelZh ? simplify(title) : title, alt, year: year >= 1870 && year < 2100 ? year : null })
    }
  }
  return byFilm
}

// A real P915 statement remains mandatory at every level. Prefer identifiable
// sites over area centroids, then prefer places shared by fewer works.
function scope(q, name, countries) {
  if (countries.has(q) && !['Q8646', 'Q14773', 'Q334', 'Q235'].includes(q)) return 3
  if (/(?:州|省|自治区|大区|地区|州份|郡)$/.test(name) && !/^(?:广州|苏州|杭州|福州|泉州|兰州|温州|郑州|扬州)$/.test(name)) return 2
  if (/(?:制片厂|摄影棚|大厦|公园|影视城|车站|大学|博物馆|街道|机场|球场|教堂|图书馆|Studios?|Airport|Station|Street|Park|Museum)$/i.test(name)) return 0
  return 1
}

export function generate({ all, places, titles, countries }) {
  const names = new Map()
  for (const row of places) {
    const place = qid(row.location)
    const display = label(row.locationLabel)
    if (place && !tooBroad.has(place) && named(display)) names.set(place, simplify(display))
  }
  const countrySet = new Set(countries.map(row => qid(row.location)))
  const byFilm = readTitles(titles)
  const candidates = new Map()
  const frequency = new Map()
  for (const row of all) {
    const film = qid(row.film)
    const location = qid(row.location)
    const name = names.get(location)
    const pos = coordinates(row.coord?.value)
    if (!film || !name || !pos || !byFilm.has(film)) continue
    const id = validId(row.douban?.value) ? row.douban.value : ''
    if (!candidates.has(film)) candidates.set(film, { ids: new Set(), sites: [] })
    const candidate = candidates.get(film)
    if (id) candidate.ids.add(id)
    candidate.sites.push({ location, name, pos, scope: scope(location, name, countrySet) })
    frequency.set(location, (frequency.get(location) || 0) + 1)
  }

  const primary = new Map()
  const fallback = []
  const ambiguous = new Set()
  for (const [film, { ids, sites }] of candidates) {
    const { title, year, alt } = byFilm.get(film)
    sites.sort((a, b) => a.scope - b.scope || frequency.get(a.location) - frequency.get(b.location)
      || compare(a.location, b.location) || a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1])
    const { pos, name } = sites[0]
    const data = [title, year, ...pos, name, film, alt]
    if (!ids.size && year) fallback.push(['', ...data])
    for (const id of ids) {
      if (primary.has(id)) ambiguous.add(id)
      primary.set(id, [id, ...data])
    }
  }
  for (const id of ambiguous) primary.delete(id)
  return {
    locations: [...primary.values()].sort((a, b) => Number(a[0]) - Number(b[0])),
    fallback: fallback.sort((a, b) => compare(a[6], b[6]))
  }
}
