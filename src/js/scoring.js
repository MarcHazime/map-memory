// Algorithme de scoring par comparaison pixel (IoU)

const SCORE_W    = 1200
const SCORE_H    = 800
// Échelle adaptée au rayon de 500m : ~80% de la largeur = 960px pour 1000m → 0.96 px/m
const SCORE_SCALE       = 0.9
const STREET_DRAW_WIDTH = 10   // px — tolérance autour des rues réelles

const HIGHWAY_WIDTH = {
  motorway: 18, trunk: 16, primary: 14, primary_link: 12,
  secondary: 12, secondary_link: 10, tertiary: 10, tertiary_link: 8,
  residential: 8, unclassified: 8, living_street: 6,
  pedestrian: 6, service: 5
}

// Taille de police par type de route
const HIGHWAY_FONT = {
  motorway: 13, trunk: 13, primary: 12, secondary: 11,
  tertiary: 10, residential: 9, unclassified: 9,
  living_street: 9, pedestrian: 9, service: 8
}

export function computeScore(userStrokes, referencePolylines) {
  const ref  = renderReference(referencePolylines)
  const user = renderUser(userStrokes)
  return analyze(ref, user)
}

function makeCanvas() {
  const c = document.createElement('canvas')
  c.width  = SCORE_W
  c.height = SCORE_H
  return c
}

function wToS(wx, wy) {
  return {
    x: SCORE_W / 2 + wx * SCORE_SCALE,
    y: SCORE_H / 2 + wy * SCORE_SCALE
  }
}

function renderReference(polylines) {
  const c   = makeCanvas()
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, SCORE_W, SCORE_H)
  ctx.strokeStyle = '#fff'
  ctx.lineCap     = 'round'
  ctx.lineJoin    = 'round'

  for (const pl of polylines) {
    const w = (HIGHWAY_WIDTH[pl.highway] || 8) * SCORE_SCALE + STREET_DRAW_WIDTH
    ctx.lineWidth = w
    ctx.beginPath()
    const p0 = wToS(pl.pts[0].x, pl.pts[0].y)
    ctx.moveTo(p0.x, p0.y)
    for (let i = 1; i < pl.pts.length; i++) {
      const p = wToS(pl.pts[i].x, pl.pts[i].y)
      ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
  }
  return ctx.getImageData(0, 0, SCORE_W, SCORE_H)
}

function renderUser(strokes) {
  const c   = makeCanvas()
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, SCORE_W, SCORE_H)
  ctx.strokeStyle = '#fff'
  ctx.lineCap     = 'round'
  ctx.lineJoin    = 'round'

  for (const s of strokes) {
    if (s.pts.length < 2) continue
    ctx.lineWidth = s.width * SCORE_SCALE + 4
    ctx.beginPath()
    const p0 = wToS(s.pts[0].x, s.pts[0].y)
    ctx.moveTo(p0.x, p0.y)
    for (let i = 1; i < s.pts.length - 1; i++) {
      const a = wToS(s.pts[i].x, s.pts[i].y)
      const b = wToS(s.pts[i + 1].x, s.pts[i + 1].y)
      ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
    }
    const last = wToS(s.pts[s.pts.length - 1].x, s.pts[s.pts.length - 1].y)
    ctx.lineTo(last.x, last.y)
    ctx.stroke()
  }
  return ctx.getImageData(0, 0, SCORE_W, SCORE_H)
}

function analyze(refData, userData) {
  const r = refData.data
  const u = userData.data
  let TP = 0, FP = 0, FN = 0

  for (let i = 0; i < r.length; i += 4) {
    const inRef  = r[i] > 128
    const inUser = u[i] > 128
    if (inRef  && inUser)  TP++
    if (!inRef && inUser)  FP++
    if (inRef  && !inUser) FN++
  }

  const precision = TP + FP > 0 ? TP / (TP + FP) : 0
  const recall    = TP + FN > 0 ? TP / (TP + FN) : 0
  const iou       = TP + FP + FN > 0 ? TP / (TP + FP + FN) : 0

  return {
    score:     Math.round(iou       * 100),
    precision: Math.round(precision * 100),
    recall:    Math.round(recall    * 100),
    refData, userData
  }
}

// Image de comparaison colorée + noms de rues superposés
export function buildComparisonImage(refData, userData, canvas, polylines = [], nearbyStreets = []) {
  canvas.width  = SCORE_W
  canvas.height = SCORE_H
  const ctx = canvas.getContext('2d')

  // 1. Fond coloré pixel par pixel
  const out = ctx.createImageData(SCORE_W, SCORE_H)
  const r = refData.data, u = userData.data, d = out.data

  for (let i = 0; i < r.length; i += 4) {
    const inRef  = r[i] > 128
    const inUser = u[i] > 128

    if (inRef && inUser) {
      d[i] = 61;  d[i+1] = 214; d[i+2] = 140; d[i+3] = 255  // vert
    } else if (inRef && !inUser) {
      d[i] = 224; d[i+1] = 85;  d[i+2] = 85;  d[i+3] = 220  // rouge
    } else if (!inRef && inUser) {
      d[i] = 245; d[i+1] = 166; d[i+2] = 35;  d[i+3] = 200  // orange
    } else {
      d[i] = 20;  d[i+1] = 22;  d[i+2] = 30;  d[i+3] = 255  // fond sombre
    }
  }
  ctx.putImageData(out, 0, 0)

  // 2. Rues données en indice — dessinées en bleu-gris par-dessus
  if (nearbyStreets.length) drawGivenStreets(ctx, nearbyStreets)

  // 3. Noms de rues
  if (polylines.length) drawStreetNames(ctx, polylines)

  // 4. Marqueur point de départ
  drawOriginMarker(ctx)
}

function drawGivenStreets(ctx, polylines) {
  ctx.save()
  ctx.strokeStyle = '#7ab3e8'  // bleu clair — "donné"
  ctx.lineWidth   = 4
  ctx.lineCap     = 'round'
  ctx.lineJoin    = 'round'
  ctx.globalAlpha = 0.85

  for (const pl of polylines) {
    ctx.beginPath()
    const p0 = wToS(pl.pts[0].x, pl.pts[0].y)
    ctx.moveTo(p0.x, p0.y)
    for (let i = 1; i < pl.pts.length; i++) {
      const p = wToS(pl.pts[i].x, pl.pts[i].y)
      ctx.lineTo(p.x, p.y)
    }
    ctx.stroke()
  }
  ctx.restore()
}

function drawStreetNames(ctx, polylines) {
  // Éviter les doublons de noms très proches
  const placed = []

  for (const pl of polylines) {
    if (!pl.name || pl.pts.length < 2) continue

    // Point médian du polyline
    const mid = Math.floor(pl.pts.length / 2)
    const pa  = wToS(pl.pts[mid].x, pl.pts[mid].y)
    const pb  = wToS(pl.pts[mid + 1]?.x ?? pl.pts[mid - 1].x, pl.pts[mid + 1]?.y ?? pl.pts[mid - 1].y)

    // Angle du segment au milieu
    let angle = Math.atan2(pb.y - pa.y, pb.x - pa.x)
    // Toujours orienté de gauche à droite
    if (angle > Math.PI / 2 || angle < -Math.PI / 2) angle += Math.PI

    const fontSize = HIGHWAY_FONT[pl.highway] || 9

    // Éviter de placer deux fois le même nom trop proche
    const alreadyPlaced = placed.some(p =>
      p.name === pl.name && Math.hypot(p.x - pa.x, p.y - pa.y) < 80
    )
    if (alreadyPlaced) continue
    placed.push({ name: pl.name, x: pa.x, y: pa.y })

    ctx.save()
    ctx.translate(pa.x, pa.y)
    ctx.rotate(angle)
    ctx.font        = `${fontSize}px -apple-system, sans-serif`
    ctx.textAlign   = 'center'
    ctx.textBaseline = 'middle'

    // Halo noir pour lisibilité
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'
    ctx.lineWidth   = 3
    ctx.lineJoin    = 'round'
    ctx.strokeText(pl.name, 0, 0)

    ctx.fillStyle = '#ffffff'
    ctx.fillText(pl.name, 0, 0)
    ctx.restore()
  }
}

function drawOriginMarker(ctx) {
  const x = SCORE_W / 2, y = SCORE_H / 2, r = 9
  ctx.save()
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle   = '#e05555'
  ctx.fill()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth   = 2
  ctx.stroke()
  ctx.strokeStyle = '#fff'
  ctx.lineWidth   = 2
  ctx.beginPath()
  ctx.moveTo(x - r * 0.5, y); ctx.lineTo(x + r * 0.5, y)
  ctx.moveTo(x, y - r * 0.5); ctx.lineTo(x, y + r * 0.5)
  ctx.stroke()
  ctx.restore()
}
