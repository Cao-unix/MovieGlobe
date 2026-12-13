// All queries use truthy claims, so deprecated Wikidata statements are excluded.
export default {
  "all": `SELECT ?film ?location ?coord ?douban WHERE { ?film wdt:P915 ?location . ?location wdt:P625 ?coord . OPTIONAL { ?film wdt:P4529 ?douban } }`,
  "titles": `SELECT ?film ?labelZh ?labelEn ?title ?year WHERE {
  { SELECT ?film (MIN(YEAR(?release)) AS ?year) WHERE { ?film wdt:P915 ?location . OPTIONAL { ?film wdt:P577 ?release } } GROUP BY ?film }
  OPTIONAL { ?film rdfs:label ?labelZh . FILTER (LANG(?labelZh) = "zh") }
  OPTIONAL { ?film rdfs:label ?labelEn . FILTER (LANG(?labelEn) = "en") }
  OPTIONAL { ?film wdt:P1476 ?title }
}`,
  "places": `SELECT ?location ?locationLabel WHERE {
  { SELECT DISTINCT ?location WHERE { ?film wdt:P915 ?location . } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "zh-cn,zh-hans,zh,en,ja,ko,fr,de,es,it,pt,nl,ru,pl,tr" . }
}`,
  "countries": `SELECT DISTINCT ?location WHERE { ?location wdt:P297 ?code . }`
}
