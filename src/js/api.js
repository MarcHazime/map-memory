const NOMINATIM = 'https://nominatim.openstreetmap.org'
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter'
]
const HEADERS = { 'User-Agent': 'MapMemory/1.0 (desktop game)' }

// fetch avec timeout (ms)
async function fetchWithTimeout(url, options = {}, ms = 12000) {
  const ctrl = new AbortController()
  const id   = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...options, signal: ctrl.signal })
  } finally {
    clearTimeout(id)
  }
}

export async function searchLocation(query) {
  const url = `${NOMINATIM}/search?q=${encodeURIComponent(query)}&format=json&limit=1&addressdetails=1`
  let res
  try {
    res = await fetchWithTimeout(url, { headers: HEADERS }, 10000)
  } catch (e) {
    throw new Error('Impossible de joindre le serveur de géocodage. Vérifie ta connexion.')
  }
  const data = await res.json()
  if (!data.length) throw new Error('Lieu introuvable. Essaie un nom de ville ou une adresse précise.')
  const r = data[0]
  return {
    lat: parseFloat(r.lat),
    lng: parseFloat(r.lon),
    name: r.display_name,
    bbox: r.boundingbox.map(parseFloat)
  }
}

export async function getRandomLocation(cityQuery) {
  const city = await searchLocation(cityQuery)
  const [minLat, maxLat, minLng, maxLng] = city.bbox

  const lat = minLat + Math.random() * (maxLat - minLat)
  const lng = minLng + Math.random() * (maxLng - minLng)

  try {
    const url = `${NOMINATIM}/reverse?lat=${lat}&lon=${lng}&format=json&zoom=16`
    const res  = await fetchWithTimeout(url, { headers: HEADERS }, 8000)
    const data = await res.json()
    if (data && data.lat) {
      return { lat: parseFloat(data.lat), lng: parseFloat(data.lon), name: data.display_name }
    }
  } catch { /* fallback ci-dessous */ }

  return { lat, lng, name: city.name }
}

export async function fetchStreets(lat, lng, radiusMeters = 500) {
  const R      = 111320
  const cosLat = Math.cos(lat * Math.PI / 180)
  const dLat   = radiusMeters / R
  const dLng   = radiusMeters / (R * cosLat)
  const bbox   = `${lat - dLat},${lng - dLng},${lat + dLat},${lng + dLng}`

  const query = `[out:json][timeout:30];(way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|living_street|pedestrian|service)$"](${bbox}););out body;>;out skel qt;`

  let lastError = null
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchWithTimeout(endpoint, {
        method:  'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body:    `data=${encodeURIComponent(query)}`
      }, 35000)

      const text = await res.text()

      let data
      try { data = JSON.parse(text) } catch {
        console.warn(`${endpoint} → non-JSON :`, text.slice(0, 150))
        lastError = new Error('Réponse invalide du serveur cartographique.')
        continue
      }

      if (data.elements?.length) return parseOSM(data, lat, lng)
      lastError = new Error('Aucune donnée retournée par le serveur.')
    } catch (err) {
      const msg = err.name === 'AbortError' ? `timeout sur ${endpoint}` : err.message
      console.warn(msg)
      lastError = new Error(err.name === 'AbortError'
        ? 'Le serveur cartographique met trop de temps à répondre.'
        : 'Erreur réseau — vérifie ta connexion.')
    }
  }
  throw lastError || new Error('Tous les serveurs cartographiques sont indisponibles.')
}

function parseOSM(data, cLat, cLng) {
  const cosLat = Math.cos(cLat * Math.PI / 180)
  const nodes  = {}
  for (const el of data.elements) {
    if (el.type === 'node') nodes[el.id] = el
  }

  const polylines = []
  for (const el of data.elements) {
    if (el.type !== 'way' || !el.nodes) continue
    const pts = []
    for (const id of el.nodes) {
      const n = nodes[id]
      if (!n) continue
      pts.push({
        x:  (n.lon - cLng) * cosLat * 111320,
        y: -(n.lat - cLat) * 111320
      })
    }
    if (pts.length >= 2) {
      polylines.push({ pts, highway: el.tags?.highway || 'residential', name: el.tags?.name || null })
    }
  }
  return polylines
}
