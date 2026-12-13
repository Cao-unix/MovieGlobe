import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { coordinates, generate } from './catalog.mjs'

const field = value => ({ type: 'literal', value })
const ref = id => field('http://www.wikidata.org/entity/Q' + id)
const film = id => ({ film: ref(id), labelZh: field('影片' + id), year: field('2020') })
const place = (id, text) => ({ location: ref(id), locationLabel: field(text) })
const record = (film, location, id) => ({
  film: ref(film), location: ref(location), coord: field('Point(121.46917 31.2325)'), douban: field(id)
})

test('P625 conversion reverses WKT longitude and latitude, respects bounds and globe', () => {
  assert.deepEqual(coordinates('Point(-82.42 40.7039)'), [40.7039, -82.42])
  assert.deepEqual(coordinates('Point(1.3E-4 51.4767)'), [51.4767, 0.00013])
  for (const value of ['Point(181 0)', 'Point(0 91)', 'Point(0 0)', 'Point(1 .)', '<other-globe> Point(1 2)', undefined]) {
    assert.equal(coordinates(value), null)
  }
})

test('One location per movie, specific sites first, no ambiguous IDs or continents', () => {
  const fixture = {
    all: [record(1, 16, '111'), record(1, 8686, '111'), record(3, 8686, '444'), record(2, 8686, '444'),
      record(4, 8686), record(5, 15, '555'), record(6, 8686), record(7, 22)],
    places: [place(8686, '上海市'), place(16, '加拿大'), place(15, '非洲'), place(22, 'Q22')],
    countries: [{ location: ref(16) }],
    titles: [film(1), film(2), film(3), film(4), film(5), { ...film(6), year: undefined }, film(7)]
  }
  const result = generate(fixture)
  assert.deepEqual(result.locations, [['111', '影片1', 2020, 31.2325, 121.46917, '上海市', 'Q1', '']])
  assert.deepEqual(result.fallback, [['', '影片4', 2020, 31.2325, 121.46917, '上海市', 'Q4', '']])
  fixture.all.reverse()
  assert.deepEqual(generate(fixture), result)
})

test('Shipped indexes have distinct IDs, valid points, source references and known geographic anchors', () => {
  const read = name => JSON.parse(readFileSync(new URL('../web/data/' + name + '.json', import.meta.url)))
  const locations = read('locations')
  const fallback = read('fallback')
  assert.ok(locations.length >= 10000 && fallback.length >= 10000)
  const byId = new Map(locations.map(row => [row[0], row]))
  assert.equal(byId.size, locations.length)
  assert.ok(locations.every(row => /^[1-9]\d+$/.test(row[0])))
  const known = new Set(locations.map(row => row[6]))
  assert.ok(fallback.every(row => !row[0] && Number.isInteger(row[2]) && !known.has(row[6])))
  for (const row of locations.concat(fallback)) {
    const [, title, year, lat, lng, name, source, original] = row
    assert.equal(row.length, 8)
    assert.ok(title && name && typeof original === 'string')
    assert.ok(![title, name, original].some(value => /\/\.well-known\/genid\//.test(value)))
    assert.ok(year === null || Number.isInteger(year) && year > 1870 && year < 2100)
    assert.ok(Number.isFinite(lat) && Math.abs(lat) <= 90)
    assert.ok(Number.isFinite(lng) && Math.abs(lng) <= 180)
    assert.ok(lat !== 0 || lng !== 0)
    assert.match(source, /^Q[1-9]\d+$/)
  }
  const east = byId.get('1291543')
  const west = byId.get('1292052')
  assert.ok(east[3] > 30 && east[3] < 32 && east[4] > 120 && east[4] < 123)
  assert.ok(west[3] > 37 && west[3] < 43 && west[4] < -78 && west[4] > -86)
})
