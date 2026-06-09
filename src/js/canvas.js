// Gestion du canvas de dessin avec pan/zoom

export class DrawingCanvas {
  constructor(canvasEl) {
    this.el      = canvasEl
    this.ctx     = canvasEl.getContext('2d')
    this.strokes = []          // [{pts:[{x,y}], width, tool}] en coordonnées monde
    this.current = null        // trait en cours

    // Transformation vue : monde → écran
    // screenX = cx + offsetX + wx * scale
    // screenY = cy + offsetY + wy * scale  (Y monde = sud)
    this.scale   = 0.4         // px/mètre — zoom initial ~2.5km sur 1000px
    this.offsetX = 0
    this.offsetY = 0

    this.tool        = 'pen'
    this.penWidth    = 2         // largeur en px écran
    this.isPanning   = false
    this.spaceHeld   = false
    this.lastPan     = null
    this.nearbyStreets = []      // polylines dans les 100m — indice visuel
    this.originPoint   = true    // afficher le marqueur du point de départ

    this._resize()
    this._bind()
  }

  // ── Coordonnées ────────────────────────────────────────────────
  cx() { return this.el.width  / 2 }
  cy() { return this.el.height / 2 }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.cx() - this.offsetX) / this.scale,
      y: (sy - this.cy() - this.offsetY) / this.scale
    }
  }

  worldToScreen(wx, wy) {
    return {
      x: this.cx() + this.offsetX + wx * this.scale,
      y: this.cy() + this.offsetY + wy * this.scale
    }
  }

  // ── Resize ────────────────────────────────────────────────────
  _resize() {
    const rect = this.el.parentElement.getBoundingClientRect()
    this.el.width  = rect.width
    this.el.height = rect.height
    this.redraw()
  }

  // ── Dessin ────────────────────────────────────────────────────
  redraw() {
    const { ctx } = this
    ctx.clearRect(0, 0, this.el.width, this.el.height)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, this.el.width, this.el.height)

    this._drawNearby(ctx)
    this._drawOrigin(ctx)
    for (const s of this.strokes) this._drawStroke(ctx, s)
    if (this.current) this._drawStroke(ctx, this.current)
  }

  // Rues dans les 100m — tracées en gris clair comme indice
  _drawNearby(ctx) {
    if (!this.nearbyStreets.length) return
    ctx.save()
    ctx.strokeStyle = '#c0c8d8'
    ctx.lineWidth   = 3
    ctx.lineCap     = 'round'
    ctx.lineJoin    = 'round'

    for (const pl of this.nearbyStreets) {
      ctx.beginPath()
      const p0 = this.worldToScreen(pl.pts[0].x, pl.pts[0].y)
      ctx.moveTo(p0.x, p0.y)
      for (let i = 1; i < pl.pts.length; i++) {
        const p = this.worldToScreen(pl.pts[i].x, pl.pts[i].y)
        ctx.lineTo(p.x, p.y)
      }
      ctx.stroke()
    }
    ctx.restore()
  }

  // Marqueur du point de départ (croix + cercle)
  _drawOrigin(ctx) {
    if (!this.originPoint) return
    const { x, y } = this.worldToScreen(0, 0)
    const r = 8

    ctx.save()
    // Cercle plein rouge
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle   = '#e05555'
    ctx.fill()
    ctx.strokeStyle = '#fff'
    ctx.lineWidth   = 2
    ctx.stroke()

    // Croix blanche
    ctx.strokeStyle = '#fff'
    ctx.lineWidth   = 2
    ctx.beginPath()
    ctx.moveTo(x - r * 0.5, y)
    ctx.lineTo(x + r * 0.5, y)
    ctx.moveTo(x, y - r * 0.5)
    ctx.lineTo(x, y + r * 0.5)
    ctx.stroke()
    ctx.restore()
  }

  _drawStroke(ctx, stroke) {
    if (stroke.pts.length < 2) return
    ctx.save()
    ctx.lineCap    = 'round'
    ctx.lineJoin   = 'round'
    ctx.lineWidth  = stroke.width
    ctx.strokeStyle = stroke.tool === 'eraser' ? '#ffffff' : '#000000'

    if (stroke.tool === 'eraser') {
      ctx.globalCompositeOperation = 'source-over'
    }

    ctx.beginPath()
    const p0 = this.worldToScreen(stroke.pts[0].x, stroke.pts[0].y)
    ctx.moveTo(p0.x, p0.y)

    for (let i = 1; i < stroke.pts.length - 1; i++) {
      const a = this.worldToScreen(stroke.pts[i].x, stroke.pts[i].y)
      const b = this.worldToScreen(stroke.pts[i + 1].x, stroke.pts[i + 1].y)
      ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2)
    }
    const last = this.worldToScreen(stroke.pts[stroke.pts.length - 1].x, stroke.pts[stroke.pts.length - 1].y)
    ctx.lineTo(last.x, last.y)
    ctx.stroke()
    ctx.restore()
  }

  // ── Événements ────────────────────────────────────────────────
  _bind() {
    const el = this.el

    el.addEventListener('mousedown', e => {
      if (e.button === 1 || e.button === 2 || this.spaceHeld) {
        this.isPanning = true
        this.lastPan   = { x: e.clientX, y: e.clientY }
        el.style.cursor = 'grabbing'
        return
      }
      if (e.button === 0) {
        const w = this.screenToWorld(e.offsetX, e.offsetY)
        this.current = {
          pts:   [w],
          width: this.tool === 'eraser' ? this.penWidth * 4 : this.penWidth,
          tool:  this.tool
        }
      }
    })

    el.addEventListener('mousemove', e => {
      if (this.isPanning && this.lastPan) {
        this.offsetX += e.clientX - this.lastPan.x
        this.offsetY += e.clientY - this.lastPan.y
        this.lastPan  = { x: e.clientX, y: e.clientY }
        this.redraw()
        return
      }
      if (this.current) {
        const w = this.screenToWorld(e.offsetX, e.offsetY)
        const last = this.current.pts[this.current.pts.length - 1]
        const dist = Math.hypot(w.x - last.x, w.y - last.y)
        // N'ajouter un point que si distance minimale (évite les points dupliqués)
        if (dist > 1 / this.scale) {
          this.current.pts.push(w)
          this.redraw()
        }
      }
    })

    el.addEventListener('mouseup', e => {
      if (this.isPanning) {
        this.isPanning  = false
        this.lastPan    = null
        el.style.cursor = this.spaceHeld ? 'grab' : (this.tool === 'pen' ? 'crosshair' : 'cell')
        return
      }
      if (this.current && this.current.pts.length >= 2) {
        this.strokes.push(this.current)
      }
      this.current = null
    })

    el.addEventListener('mouseleave', () => {
      if (this.current && this.current.pts.length >= 2) {
        this.strokes.push(this.current)
      }
      this.current    = null
      this.isPanning  = false
    })

    el.addEventListener('wheel', e => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const mx = e.offsetX, my = e.offsetY
      // Zoom centré sur le curseur
      const wx = (mx - this.cx() - this.offsetX) / this.scale
      const wy = (my - this.cy() - this.offsetY) / this.scale
      this.scale  = Math.min(Math.max(this.scale * factor, 0.02), 5)
      this.offsetX = mx - this.cx() - wx * this.scale
      this.offsetY = my - this.cy() - wy * this.scale
      this.redraw()
    }, { passive: false })

    el.addEventListener('contextmenu', e => e.preventDefault())

    window.addEventListener('keydown', e => {
      if (e.code === 'Space' && !e.repeat) {
        this.spaceHeld  = true
        el.style.cursor = 'grab'
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') this.undo()
    })

    window.addEventListener('keyup', e => {
      if (e.code === 'Space') {
        this.spaceHeld  = false
        el.style.cursor = this.tool === 'pen' ? 'crosshair' : 'cell'
      }
    })

    window.addEventListener('resize', () => this._resize())
  }

  // ── API publique ──────────────────────────────────────────────
  setTool(t) {
    this.tool = t
    this.el.style.cursor = t === 'pen' ? 'crosshair' : 'cell'
  }

  setPenWidth(w) { this.penWidth = parseInt(w) }

  undo() {
    this.strokes.pop()
    this.redraw()
  }

  clear() {
    this.strokes = []
    this.current = null
    this.redraw()
  }

  reset() {
    this.strokes       = []
    this.current       = null
    this.nearbyStreets = []
    this.scale         = 0.4
    this.offsetX       = 0
    this.offsetY       = 0
    this._resize()
  }

  setNearbyStreets(polylines) {
    this.nearbyStreets = polylines
    this.redraw()
  }

  // Retourne tous les traits en coordonnées monde
  getStrokes() { return this.strokes }
}
