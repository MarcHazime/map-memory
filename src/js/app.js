import { searchLocation, getRandomLocation, fetchStreets } from './api.js'
import { DrawingCanvas } from './canvas.js'
import { computeScore, buildComparisonImage } from './scoring.js'

// ── État global ───────────────────────────────────────────────────────────
let state = {
  location:      null,  // { lat, lng, name }
  streets:       [],    // toutes les polylines OSM
  nearbyStreets: [],    // polylines dans les 100m — données en indice
  duration:      120,   // secondes
  timerLeft:     0,
  timerID:       null,
  drawing:       null   // DrawingCanvas
}

// ── Éléments DOM ─────────────────────────────────────────────────────────
const screens = {
  welcome:  document.getElementById('screen-welcome'),
  loading:  document.getElementById('screen-loading'),
  game:     document.getElementById('screen-game'),
  results:  document.getElementById('screen-results')
}

function showScreen(name) {
  for (const [k, el] of Object.entries(screens)) {
    el.classList.toggle('active', k === name)
  }
}

// ── Accueil ───────────────────────────────────────────────────────────────
const locationInput = document.getElementById('location-input')
const cityInput     = document.getElementById('city-input')
const errMsg        = document.getElementById('welcome-error')

document.getElementById('btn-play').addEventListener('click', async () => {
  const q = locationInput.value.trim()
  if (!q) { showError('Entrez une ville ou une adresse.'); return }
  await startGame(q, false)
})

document.getElementById('btn-random').addEventListener('click', async () => {
  const q = cityInput.value.trim()
  if (!q) { showError('Entrez le nom d\'une ville pour l\'adresse aléatoire.'); return }
  await startGame(q, true)
})

locationInput.addEventListener('keydown', e => { if (e.key === 'Enter') document.getElementById('btn-play').click() })
cityInput.addEventListener('keydown',     e => { if (e.key === 'Enter') document.getElementById('btn-random').click() })

function showError(msg) {
  errMsg.textContent = msg
  errMsg.classList.remove('hidden')
  setTimeout(() => errMsg.classList.add('hidden'), 4000)
}

// ── Démarrage ────────────────────────────────────────────────────────────
async function startGame(query, random) {
  errMsg.classList.add('hidden')
  state.duration = parseInt(document.getElementById('timer-select').value)

  showScreen('loading')
  setLoadingMsg('Recherche du lieu…')

  try {
    const loc = random ? await getRandomLocation(query) : await searchLocation(query)
    state.location = loc

    setLoadingMsg('Chargement des rues OSM…')
    state.streets = await fetchStreets(loc.lat, loc.lng)

    if (!state.streets.length) {
      throw new Error('Aucune rue trouvée à cet endroit. Essaie une ville plus grande.')
    }

    launchGame()
  } catch (err) {
    showScreen('welcome')
    showError(err.message || 'Erreur de chargement.')
  }
}

function setLoadingMsg(msg) {
  document.getElementById('loading-msg').textContent = msg
}

// ── Jeu ──────────────────────────────────────────────────────────────────
function launchGame() {
  document.getElementById('game-location').textContent = shortName(state.location.name)
  document.getElementById('results-location').textContent = shortName(state.location.name)

  // Afficher l'écran EN PREMIER — sinon le canvas est en display:none
  // et getBoundingClientRect() retourne 0×0, rendant tout invisible
  showScreen('game')

  // Attendre que le layout soit calculé avant d'initialiser le canvas
  requestAnimationFrame(() => {
    if (!state.drawing) {
      state.drawing = new DrawingCanvas(document.getElementById('game-canvas'))
    } else {
      state.drawing.reset()
    }

    state.nearbyStreets = streetsWithin(state.streets, 100)
    state.drawing.setNearbyStreets(state.nearbyStreets)

    startTimer()
  })
}

// Retourne les polylines dont au moins un segment passe à moins de radiusM mètres de l'origine
function streetsWithin(polylines, radiusM) {
  return polylines.filter(pl => {
    for (let i = 0; i < pl.pts.length - 1; i++) {
      if (segmentDistToOrigin(pl.pts[i], pl.pts[i + 1]) <= radiusM) return true
    }
    return false
  })
}

function segmentDistToOrigin(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  if (len2 === 0) return Math.hypot(a.x, a.y)
  const t = Math.max(0, Math.min(1, (-a.x * dx - a.y * dy) / len2))
  return Math.hypot(a.x + t * dx, a.y + t * dy)
}

function startTimer() {
  clearInterval(state.timerID)
  state.timerLeft = state.duration
  updateTimerDisplay()

  state.timerID = setInterval(() => {
    state.timerLeft--
    updateTimerDisplay()
    if (state.timerLeft <= 0) {
      clearInterval(state.timerID)
      endGame()
    }
  }, 1000)
}

function updateTimerDisplay() {
  const el  = document.getElementById('game-timer')
  const m   = Math.floor(state.timerLeft / 60)
  const s   = state.timerLeft % 60
  el.textContent = `${m}:${String(s).padStart(2, '0')}`
  el.className = 'timer'
  if (state.timerLeft <= 10) el.classList.add('danger')
  else if (state.timerLeft <= 30) el.classList.add('warning')
}

document.getElementById('btn-finish').addEventListener('click', () => {
  clearInterval(state.timerID)
  endGame()
})

// ── Outils ───────────────────────────────────────────────────────────────
document.getElementById('tool-pen').addEventListener('click', () => {
  state.drawing?.setTool('pen')
  document.getElementById('tool-pen').classList.add('active')
  document.getElementById('tool-eraser').classList.remove('active')
})

document.getElementById('tool-eraser').addEventListener('click', () => {
  state.drawing?.setTool('eraser')
  document.getElementById('tool-eraser').classList.add('active')
  document.getElementById('tool-pen').classList.remove('active')
})

document.getElementById('pen-width').addEventListener('input', e => {
  state.drawing?.setPenWidth(e.target.value)
})

document.getElementById('btn-undo').addEventListener('click', () => state.drawing?.undo())
document.getElementById('btn-clear').addEventListener('click', () => {
  if (confirm('Effacer tout le dessin ?')) state.drawing?.clear()
})

// ── Résultats ────────────────────────────────────────────────────────────
function endGame() {
  showScreen('results')
  const strokes = state.drawing?.getStrokes() || []
  const result  = computeScore(strokes, state.streets)

  // Score circle
  const arc   = document.getElementById('score-arc')
  const circ  = 2 * Math.PI * 50  // r=50
  setTimeout(() => {
    arc.style.strokeDashoffset = circ * (1 - result.score / 100)
    // Couleur selon score
    arc.style.stroke = result.score >= 60 ? '#3dd68c' : result.score >= 30 ? '#f5a623' : '#e05555'
  }, 100)

  document.getElementById('score-value').textContent  = `${result.score}%`
  document.getElementById('stat-recall').textContent    = `${result.recall}%`
  document.getElementById('stat-precision').textContent = `${result.precision}%`

  // Image de comparaison
  const resultCanvas = document.getElementById('results-canvas')
  buildComparisonImage(result.refData, result.userData, resultCanvas, state.streets, state.nearbyStreets)
  // Adapter la taille au conteneur
  resultCanvas.style.width  = '100%'
  resultCanvas.style.height = '100%'
  resultCanvas.style.objectFit = 'contain'
}

document.getElementById('btn-replay').addEventListener('click', () => {
  showScreen('game')
  requestAnimationFrame(() => {
    state.drawing?.reset()
    state.nearbyStreets = streetsWithin(state.streets, 100)
    state.drawing?.setNearbyStreets(state.nearbyStreets)
    startTimer()
  })
})

document.getElementById('btn-new').addEventListener('click', () => {
  clearInterval(state.timerID)
  showScreen('welcome')
})

// ── Utilitaires ───────────────────────────────────────────────────────────
function shortName(name) {
  // Garde uniquement les 2 premiers segments (ex: "Rue de la Paix, Bordeaux")
  return name.split(',').slice(0, 2).join(',')
}
