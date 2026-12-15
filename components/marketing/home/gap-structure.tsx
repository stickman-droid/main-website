"use client"

import * as React from "react"
import { useTrackVisualEngagement } from "@/analytics/hooks"

// "The Gap" interactive structure: particles run through a 3D maze; hover (desktop),
// tap (touch) or Enter/Space (keyboard) morphs the maze into a few clean paths.
// Ported from gap-structure-onhover.html (vanilla canvas, no libraries).

type V3 = [number, number, number]
type RGB = [number, number, number]
type Poly = { pts: V3[]; cum: number[]; len: number }
type Maze = {
  C: number
  R: number
  L: number
  pos: V3[]
  adj: number[][]
  edges: [number, number][]
  e0: number
  exits: number[]
  isExit: Set<number>
  next: Int32Array
}
type Seg = { a: V3; b: V3; fa: V3; fb: V3; d: number }
type Geo = {
  IN: V3
  mOut: V3[]
  fOut: V3[]
  xs: number
  span: number
  segs: Seg[]
  paths: Poly[]
}
type Particle = {
  k: 0 | 1
  tr: V3[]
  pos?: V3
  gone?: boolean
  // maze particle
  a?: V3
  b?: V3
  len?: number
  t?: number
  c?: number
  prev?: number
  lost?: number
  // flow particle
  P?: Poly
  d?: number
  j?: number
}
type Burst = { x: V3; c: "path" | "lose"; t: number; k: 0 | 1 }
type Fit = { u: number; v: number; x: number; y: number }

const CFG = {
  finishPoints: 3, // exits in the maze AND end nodes of the simple paths
  morphMs: 1200, // morph duration on hover / tap
  spin: 0.12, // rotation around the x-axis, radians per second; 0 = off
  maze: { cols: 9, colsNarrow: 6, rows: 5, layers: 3, seed: 37, guideBias: 0.7, lostChance: 0.025, spawnPerSec: 8, speed: 2.6 },
  flow: { spawnPerSec: 8, speed: 3.4 },
}

const COL: Record<"line" | "path" | "lose" | "dot" | "muted" | "panel" | "ink", RGB> = {
  line: [141, 148, 161],
  path: [18, 64, 224],
  lose: [229, 72, 77],
  dot: [14, 15, 18],
  muted: [91, 96, 107],
  panel: [244, 245, 248],
  ink: [14, 15, 18],
}

// How much wider than tall the maze may be scaled, and the margin inside the panel (share of its size)
const STRETCH = { narrow: 1.8, wide: 2.4 }
const PAD = { narrow: { x: 0.09, y: 0.08 }, wide: { x: 0.06, y: 0.05 } }

const LABEL_COMPLEX = "Particles entering a 3D maze; a few reach its exits, most hit dead ends or get lost."
const LABEL_SIMPLE = "The maze has become a few simple 3D paths; every particle flows to one of several finish points."

function rng(seed: number) {
  let s = (Math.abs(seed | 0) % 2147483646) + 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

function buildMaze(C: number, R: number, L: number, seed: number, nx: number): Maze {
  const r = rng(seed)
  const N = C * R * L
  const id = (i: number, j: number, k: number) => i + C * (j + R * k)
  const pos: V3[] = []
  const adj: number[][] = []
  for (let k = 0; k < L; k++)
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        pos[id(i, j, k)] = [i - (C - 1) / 2, j - (R - 1) / 2, k - (L - 1) / 2]
        adj[id(i, j, k)] = []
      }
  nx = Math.max(1, Math.min(R, nx | 0))
  const exits: number[] = []
  for (let e = 0; e < nx; e++) exits.push(id(C - 1, nx === 1 ? R >> 1 : Math.round((e * (R - 1)) / (nx - 1)), L >> 1))
  const e0 = id(0, R >> 1, L >> 1)
  const seen = new Uint8Array(N)
  const stack = [e0]
  const edges: [number, number][] = []
  seen[e0] = 1
  const D: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  while (stack.length) {
    const si = r() < 0.5 ? stack.length - 1 : (r() * stack.length) | 0
    const c = stack[si]
    const i = c % C
    const j = ((c / C) | 0) % R
    const k = (c / (C * R)) | 0
    const nb: number[] = []
    for (const [a, b, d] of D) {
      const x = i + a, y = j + b, z = k + d
      if (x >= 0 && x < C && y >= 0 && y < R && z >= 0 && z < L && !seen[id(x, y, z)]) nb.push(id(x, y, z))
    }
    if (!nb.length) {
      stack.splice(si, 1)
      continue
    }
    const n = nb[(r() * nb.length) | 0]
    seen[n] = 1
    adj[c].push(n)
    adj[n].push(c)
    edges.push([c, n])
    stack.push(n)
  }
  const next = new Int32Array(N).fill(-1)
  const q = [...exits]
  const vis = new Uint8Array(N)
  exits.forEach((e) => (vis[e] = 1))
  while (q.length) {
    const c = q.shift()!
    for (const n of adj[c])
      if (!vis[n]) {
        vis[n] = 1
        next[n] = c
        q.push(n)
      }
  }
  return { C, R, L, pos, adj, edges, e0, exits, isExit: new Set(exits), next }
}

function choose(M: Maze, c: number, prev: number, bias: number, r: () => number) {
  const o = M.adj[c].filter((n) => n !== prev)
  if (!o.length) return -1
  const g = M.next[c]
  if (g >= 0 && o.includes(g) && r() < bias) return g
  return o[(r() * o.length) | 0]
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const L3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const ease = (t: number) => t * t * (3 - 2 * t)
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const rgb = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]

function poly(pts: V3[]): Poly {
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]))
  return { pts, cum, len: cum[cum.length - 1] }
}

function at(P: Poly, d: number): V3 {
  d = clamp(d, 0, P.len)
  let i = 1
  while (i < P.cum.length - 1 && P.cum[i] < d) i++
  return L3(P.pts[i - 1], P.pts[i], (d - P.cum[i - 1]) / (P.cum[i] - P.cum[i - 1] || 1))
}

function startGapStructure(stage: HTMLDivElement, cv: HTMLCanvasElement, onActivate: (via: string) => void) {
  const ctx = cv.getContext("2d")
  if (!ctx) return () => {}
  const reduce = matchMedia("(prefers-reduced-motion: reduce)")

  let roll = 0
  let M: Maze
  let G: Geo | null = null
  let W = 0, H = 0, dpr = 1, U = 40, V = 40, OX = 0, OY = 0, S = 1, DZ = 3
  let F: Fit[] = [{ u: 40, v: 40, x: 0, y: 0 }, { u: 40, v: 40, x: 0, y: 0 }]
  let m = 0, target = 0, time = 0, visible = true
  let parts: Particle[] = []
  let bursts: Burst[] = []
  const acc = [0, 0]
  const cam = { rx: 0.5, ry: -0.6 }

  function raw(p: V3, ry: number, rx: number, rl = roll): V3 {
    const cr = Math.cos(rl), sr = -Math.sin(rl)
    p = [p[0], p[1] * cr - p[2] * sr, p[1] * sr + p[2] * cr]
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx)
    const x1 = p[0] * cy - p[2] * sy, z1 = p[0] * sy + p[2] * cy, y1 = p[1] * cx - z1 * sx, z2 = p[1] * sx + z1 * cx, f = 9 / (9 + z2)
    return [x1 * f, y1 * f, z2]
  }

  function proj(p: V3): V3 {
    const r = raw(p, cam.ry, cam.rx)
    return [W / 2 + OX + r[0] * U, H / 2 + OY + r[1] * V, r[2]]
  }

  function build() {
    const mz = CFG.maze
    const C = Math.max(3, (stage.clientWidth < 480 ? Math.min(mz.colsNarrow, mz.cols) : mz.cols) | 0)
    M = buildMaze(C, Math.max(2, mz.rows | 0), Math.max(1, mz.layers | 0), mz.seed, CFG.finishPoints)
    const y0 = M.pos[M.e0][1], z0 = M.pos[M.e0][2], xs = -(C - 1) / 2 - 1.3, xe = -xs, span = xe - xs
    const IN: V3 = [xs, y0, z0]
    const mOut: V3[] = M.exits.map((e) => [xe, M.pos[e][1], M.pos[e][2]])
    const segM: [V3, V3][] = M.edges.map(([a, b]) => [M.pos[a], M.pos[b]])
    segM.push([IN, M.pos[M.e0]])
    M.exits.forEach((e, i) => segM.push([M.pos[e], mOut[i]]))
    const x1 = xs + span * 0.24, nB = M.exits.length, spread = Math.max(1, M.R - 1) * 0.48
    const branches: V3[][] = []
    for (let b = 0; b < nB; b++) {
      const o = nB === 1 ? 0 : (b / (nB - 1) - 0.5) * 2 * spread
      const zo = nB === 1 ? 0 : (b % 2 ? -1 : 1) * spread * 0.6
      const pts: V3[] = []
      for (let s = 0; s <= 28; s++) {
        const u = s / 28, k = ease(clamp(u / 0.55))
        pts.push([lerp(x1, xe, u), y0 + o * k, z0 + zo * k])
      }
      branches.push(pts)
    }
    const fOut = branches.map((b) => b[b.length - 1])
    const polys = [[IN, [x1, y0, z0] as V3], ...branches].map(poly)
    const total = polys.reduce((s, p) => s + p.len, 0), N = segM.length
    const counts = polys.map((p) => Math.max(1, Math.round((N * p.len) / total)))
    let diff = N - counts.reduce((a, b) => a + b, 0)
    while (diff) {
      const i = counts.indexOf(Math.max(...counts)), s = Math.sign(diff)
      if (s < 0 && counts[i] <= 1) break
      counts[i] += s
      diff -= s
    }
    const segF: [V3, V3][] = []
    polys.forEach((p, i) => {
      for (let s = 0; s < counts[i]; s++) segF.push([at(p, (p.len * s) / counts[i]), at(p, (p.len * (s + 1)) / counts[i])])
    })
    const ord = (A: [V3, V3][]) =>
      A.map((s): [V3, V3] => (s[0][0] <= s[1][0] ? s : [s[1], s[0]])).sort(
        (a, b) => a[0][0] + a[1][0] - (b[0][0] + b[1][0]) || a[0][1] + a[1][1] - (b[0][1] + b[1][1])
      )
    const A = ord(segM), B = ord(segF), n = Math.max(A.length, B.length)
    G = { IN, mOut, fOut, xs, span, segs: [], paths: branches.map((br) => poly([IN, ...br])) }
    for (let i = 0; i < n; i++) {
      const a = A[Math.floor((i * A.length) / n)], b = B[Math.floor((i * B.length) / n)]
      const mx = (a[0][0] + a[1][0] + b[0][0] + b[1][0]) / 4
      G.segs.push({ a: a[0], b: a[1], fa: b[0], fb: b[1], d: clamp((mx - xs) / span) * 0.45 })
    }
    const h: V3 = [(C - 1) / 2 + 0.5, (M.R - 1) / 2 + 0.5, (M.L - 1) / 2 + 0.5]
    DZ = Math.hypot(...h)
    parts = []
    bursts = []
    size()
  }

  function size() {
    dpr = Math.min(2, devicePixelRatio || 1)
    W = stage.clientWidth
    H = stage.clientHeight
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
    if (!G) return
    const geo = G
    // Fit the whole spin envelope (every roll angle, plus the camera's slow sway) inside the stage,
    // centred with a margin on every side so nothing ever touches the panel edge. The x scale is
    // stretched independently (capped) so the maze spans the width instead of floating in the middle.
    const band = W < 480 ? "narrow" : "wide"
    const padX = Math.max(20, W * PAD[band].x), padY = Math.max(16, H * PAD[band].y)
    const fit = (ry: number, rx: number, pick: boolean): Fit => {
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
      const add = (p: V3) => {
        for (const sway of [-0.1, 0, 0.1])
          for (let a = 0; a < 6.28; a += 0.13) {
            const r = raw(p, ry + sway, rx, CFG.spin ? a : 0)
            x0 = Math.min(x0, r[0]); x1 = Math.max(x1, r[0]); y0 = Math.min(y0, r[1]); y1 = Math.max(y1, r[1])
          }
      }
      for (const g of geo.segs) {
        add(pick ? g.fa : g.a)
        add(pick ? g.fb : g.b)
      }
      const v = (H - 2 * padY) / (y1 - y0)
      const u = Math.min((W - 2 * padX) / (x1 - x0), v * STRETCH[band])
      return { u, v: Math.min(v, u), x: (-(x0 + x1) / 2) * u, y: (-(y0 + y1) / 2) * Math.min(v, u) }
    }
    F = [fit(-0.62, 0.5, false), fit(-0.42, 0.34, true)]
  }

  function spawn(k: 0 | 1) {
    if (!G) return
    if (k === 0) {
      const b = M.pos[M.e0]
      parts.push({ k, a: G.IN, b, len: dist(G.IN, b), t: 0, c: M.e0, prev: -1, lost: 0, tr: [] })
    } else {
      parts.push({ k, P: G.paths[(Math.random() * G.paths.length) | 0], d: 0, j: (Math.random() - 0.5) * 0.22, tr: [] })
    }
  }

  function update(dt: number) {
    const geo = G!
    time += dt
    const step = reduce.matches ? 1 : (dt * 1000) / CFG.morphMs
    m = m < target ? Math.min(target, m + step) : Math.max(target, m - step)
    const em = ease(m), sp = reduce.matches ? 0.4 : 1, mz = CFG.maze
    if (!reduce.matches) roll = (roll + CFG.spin * dt) % (Math.PI * 2)
    cam.ry = lerp(-0.62, -0.42, em) + (reduce.matches ? 0 : 0.1 * Math.sin(time * 0.25))
    cam.rx = lerp(0.5, 0.34, em)
    U = lerp(F[0].u, F[1].u, em)
    V = lerp(F[0].v, F[1].v, em)
    OX = lerp(F[0].x, F[1].x, em)
    OY = lerp(F[0].y, F[1].y, em)
    S = clamp(V / 60, 0.7, 1.4)
    const vis = [1 - clamp(m / 0.35), clamp((m - 0.65) / 0.35)]
    acc[0] += dt * mz.spawnPerSec * vis[0]
    acc[1] += dt * CFG.flow.spawnPerSec * vis[1]
    for (const k of [0, 1] as const)
      while (acc[k] >= 1) {
        acc[k]--
        if (parts.length < 400) spawn(k)
      }
    for (const p of parts) {
      if (p.k === 0) {
        p.t! += (mz.speed * sp * dt) / p.len!
        if (p.lost) {
          p.lost += dt
          if (p.lost > 1.4) {
            p.gone = true
            continue
          }
        }
        if (p.t! >= 1) {
          p.t = 0
          if (p.c === -2) {
            if (!p.lost) bursts.push({ x: p.b!, c: "path", t: 0, k: 0 })
            p.gone = true
            continue
          }
          const ei = M.exits.indexOf(p.c!)
          if (ei >= 0) {
            p.a = M.pos[p.c!]
            p.b = geo.mOut[ei]
            p.c = -2
            p.len = dist(p.a, p.b)
          } else {
            const nx = choose(M, p.c!, p.prev!, mz.guideBias, Math.random)
            if (nx < 0) {
              if (!p.lost && vis[0] > 0.3) bursts.push({ x: p.b!, c: "lose", t: 0, k: 0 })
              p.gone = true
              continue
            }
            if (!p.lost && Math.random() < mz.lostChance) p.lost = 1e-3
            p.prev = p.c
            p.a = M.pos[p.c!]
            p.b = M.pos[nx]
            p.c = nx
            p.len = dist(p.a, p.b)
          }
        }
        p.pos = L3(p.a!, p.b!, p.t!)
      } else {
        p.d! += CFG.flow.speed * sp * dt
        if (p.d! >= p.P!.len) {
          bursts.push({ x: p.P!.pts[p.P!.pts.length - 1], c: "path", t: 0, k: 1 })
          p.gone = true
          continue
        }
        const q = at(p.P!, p.d!)
        q[1] += p.j! * Math.sin((Math.PI * p.d!) / p.P!.len)
        p.pos = q
      }
      p.tr.push(p.pos)
      if (p.tr.length > 22) p.tr.shift()
    }
    parts = parts.filter((p) => !p.gone)
    for (const b of bursts) b.t += dt
    bursts = bursts.filter((b) => b.t < 0.7)
    return vis
  }

  function draw(vis: number[]) {
    const geo = G!
    const c2 = ctx!
    const em = ease(m)
    c2.setTransform(dpr, 0, 0, dpr, 0, 0)
    c2.clearRect(0, 0, W, H)
    c2.lineCap = "round"
    c2.lineJoin = "round"
    for (const s of geo.segs) {
      const t = ease(clamp((m - s.d) / 0.55)), A = proj(L3(s.a, s.fa, t)), B = proj(L3(s.b, s.fb, t)), z = (A[2] + B[2]) / 2
      const da = clamp(1 - ((z + DZ) / (2 * DZ)) * 0.75, 0.25, 1)
      c2.globalAlpha = lerp(da, 1, t)
      c2.strokeStyle = rgb(mix(COL.line, COL.panel, (1 - da) * 0.55 * t))
      c2.lineWidth = lerp(2.2, 4, t) * S
      c2.beginPath()
      c2.moveTo(A[0], A[1])
      c2.lineTo(B[0], B[1])
      c2.stroke()
    }
    for (const p of parts) {
      const a = vis[p.k] * (p.lost ? 1 - p.lost / 1.4 : 1)
      if (a <= 0.01 || !p.pos) continue
      const c = p.k === 0 && p.lost ? COL.muted : COL.dot, pts = p.tr.map(proj)
      const tc = p.k === 0 && p.lost ? COL.muted : COL.path, n = pts.length
      for (let i = 1; i < n; i++) {
        const f = i / (n - 1)
        c2.globalAlpha = a * f * 0.85
        c2.strokeStyle = rgb(tc)
        c2.lineWidth = (1 + 2.4 * f) * S
        c2.beginPath()
        c2.moveTo(pts[i - 1][0], pts[i - 1][1])
        c2.lineTo(pts[i][0], pts[i][1])
        c2.stroke()
      }
      const h = pts[pts.length - 1]
      c2.globalAlpha = a
      c2.fillStyle = rgb(c)
      c2.beginPath()
      c2.arc(h[0], h[1], 2.7 * S, 0, 7)
      c2.fill()
    }
    for (const b of bursts) {
      const P = proj(b.x), k = b.t / 0.7, a = (1 - k) * 0.9 * vis[b.k]
      if (a < 0.02) continue
      c2.globalAlpha = a
      c2.strokeStyle = rgb(COL[b.c])
      c2.lineWidth = 1.6
      c2.beginPath()
      c2.arc(P[0], P[1], 4 + k * 14 * S, 0, 7)
      c2.stroke()
    }
    const I = proj(geo.IN)
    c2.globalAlpha = 1
    c2.fillStyle = rgb(COL.ink)
    c2.beginPath()
    c2.arc(I[0], I[1], 5.5 * S, 0, 7)
    c2.fill()
    geo.mOut.forEach((mo, i) => {
      const P = proj(L3(mo, geo.fOut[Math.min(i, geo.fOut.length - 1)], em))
      c2.globalAlpha = 0.1 + 0.12 * em
      c2.fillStyle = rgb(COL.path)
      c2.beginPath()
      c2.arc(P[0], P[1], (10 + 6 * em) * S, 0, 7)
      c2.fill()
      c2.globalAlpha = 1
      c2.fillStyle = rgb(mix(COL.ink, COL.path, 0.4 + 0.6 * em))
      c2.beginPath()
      c2.arc(P[0], P[1], 5 * S, 0, 7)
      c2.fill()
    })
  }

  let active = -1
  function ui() {
    const a = m >= 0.5 ? 1 : 0
    if (a === active) return
    active = a
    stage.setAttribute("aria-pressed", a ? "true" : "false")
    cv.setAttribute("aria-label", a ? LABEL_SIMPLE : LABEL_COMPLEX)
  }

  let last = 0
  let raf = 0
  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.05, (now - last) / 1000 || 0)
    last = now
    if (!visible || !W || !G) return
    draw(update(dt))
    ui()
  }

  // Hover (mouse/pen) simplifies while the pointer is over the stage; touch toggles on each tap;
  // keyboard: Enter/Space toggles, leaving focus resets.
  const set = (v: number, via?: string) => {
    if (v && !target && via) onActivate(via)
    target = v
  }
  const onEnter = (e: PointerEvent) => { if (e.pointerType !== "touch") set(1, "hover") }
  const onLeave = (e: PointerEvent) => { if (e.pointerType !== "touch") set(0) }
  const onUp = (e: PointerEvent) => { if (e.pointerType === "touch") set(target ? 0 : 1, "tap") }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      set(target ? 0 : 1, "keyboard")
    }
  }
  const onBlur = () => set(0)
  stage.addEventListener("pointerenter", onEnter)
  stage.addEventListener("pointerleave", onLeave)
  stage.addEventListener("pointerup", onUp)
  stage.addEventListener("keydown", onKey)
  stage.addEventListener("blur", onBlur)

  let lastNarrow: boolean | null = null
  const ro = new ResizeObserver(() => {
    const narrow = stage.clientWidth < 480
    if (narrow !== lastNarrow) {
      lastNarrow = narrow
      build()
    } else size()
  })
  const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting }, { rootMargin: "100px" })

  build()
  ro.observe(stage)
  io.observe(stage)
  raf = requestAnimationFrame(frame)

  return () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    stage.removeEventListener("pointerenter", onEnter)
    stage.removeEventListener("pointerleave", onLeave)
    stage.removeEventListener("pointerup", onUp)
    stage.removeEventListener("keydown", onKey)
    stage.removeEventListener("blur", onBlur)
  }
}

export function GapStructure() {
  const stageRef = React.useRef<HTMLDivElement>(null)
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const trackVisualEngagement = useTrackVisualEngagement({
    visualId: "gap_structure",
    sectionId: "home_gap",
  })

  React.useEffect(() => {
    if (!stageRef.current || !canvasRef.current) return
    return startGapStructure(stageRef.current, canvasRef.current, trackVisualEngagement)
  }, [trackVisualEngagement])

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      role="button"
      aria-pressed="false"
      aria-label="Simplify the structure (hover, tap or press Enter)"
      className="relative aspect-[4/3] w-full sm:aspect-[16/10] lg:aspect-auto lg:h-[309px] lg:w-[524px] cursor-pointer touch-manipulation select-none overflow-hidden bg-[#f4f5f8] outline-none [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-[#1240e0] focus-visible:ring-offset-2"
    >
      <canvas ref={canvasRef} role="img" aria-label={LABEL_COMPLEX} className="absolute inset-0 h-full w-full" />
    </div>
  )
}
