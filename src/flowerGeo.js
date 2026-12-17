import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rng } from './world.js'

// Procedural flower builder.
// Every vertex carries: color (linear), aKind (0 stem, 1 petal, 2 centre, 3 leaf),
// aUV (u along the part, v across it, -1..1) for veins in the shader, and aAO (baked occlusion).
// aH (normalised height, for sway) is added after merging.

const col = (h) => new THREE.Color(h)
const GOLD = 2.39996323 // golden angle: real flowers place petals this way

function finish(g, c0, c1, kind, along, uv, ao) {
  const pos = g.attributes.position
  const n = pos.count
  const colors = new Float32Array(n * 3)
  const kinds = new Float32Array(n).fill(kind)
  const uvs = new Float32Array(n * 2)
  const aos = new Float32Array(n).fill(1)
  const c = new THREE.Color()
  for (let i = 0; i < n; i++) {
    const t = along ? along[i] : 0
    c.copy(c0).lerp(c1, t)
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b
    if (uv) { uvs[i * 2] = uv[i * 2]; uvs[i * 2 + 1] = uv[i * 2 + 1] } else uvs[i * 2] = t
    if (ao) aos[i] = ao[i]
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1))
  g.setAttribute('aUV', new THREE.BufferAttribute(uvs, 2))
  g.setAttribute('aAO', new THREE.BufferAttribute(aos, 1))
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aKind', 'aUV', 'aAO'].includes(k)) g.deleteAttribute(k)
  if (!g.index) g.setIndex([...Array(n).keys()])
  return g
}

/**
 * One petal or leaf blade. Spine along +Y (bent by curl), width along X.
 * cup pulls the edges toward the flower's axis, roll turns the margins back near the tip
 * (the pointed look of an open rose), notch dents the tip, ruffle crinkles the edge.
 * shape: 0 round, 1 pointed, 2 strap, 3 spoon (narrow base, broad rounded tip), 4 tulip oval
 */
function petal({ len, wid, cup = 0.4, curl = 0, shape = 0, ruffle = 0, roll = 0, notch = 0, sl = 5, sw = 4, c0, c1, kind = 1, seed = 1, depth = 1, serrate = 0 }) {
  const R = rng(seed)
  const ph = R() * 10
  const verts = [], along = [], uv = [], ao = [], idx = []
  const spine = []
  let y = 0, z = 0, a = 0
  for (let i = 0; i <= sl; i++) {
    const u = i / sl
    spine.push([y, z, a])
    a = curl * u * 1.2
    y += (len / sl) * Math.cos(a)
    z += (len / sl) * Math.sin(a)
  }
  for (let i = 0; i <= sl; i++) {
    const u = i / sl
    let w
    if (shape === 0) w = Math.sqrt(Math.max(0, 1 - ((u - 0.58) / 0.6) ** 2)) * (u < 0.02 ? 0.3 : 1)
    else if (shape === 1) w = Math.pow(Math.sin(Math.PI * Math.min(u, 0.999) * 0.92 + 0.08), 0.9) * (1 - u * 0.35)
    else if (shape === 2) w = (0.6 + 0.4 * Math.sin(Math.PI * u * 0.8 + 0.3)) * (1 - u * 0.5)
    else if (shape === 3) w = 0.25 + 0.75 * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, u * 0.75 + 0.18))))
    else w = Math.pow(Math.sin(Math.PI * (0.06 + u * 0.9)), 0.7) * (1 - 0.25 * u * u)
    w *= wid
    if (shape === 1 && u === 1) w = 0.002
    if (serrate) w *= 1 + serrate * (((i % 2) * 2 - 1) * 0.5) * u * (1 - u) * 4
    const [sy, sz, sa] = spine[i]
    for (let j = 0; j <= sw; j++) {
      const v = (j / sw) * 2 - 1
      let x = v * w
      let dz = -cup * v * v * wid * (0.4 + u)
      dz += ruffle * Math.sin(v * 7 + ph + u * 5) * wid * u * (0.4 + 0.6 * Math.abs(v))
      dz += roll * Math.pow(Math.abs(v), 3) * u * u * wid * 1.2
      let yy = 0
      if (notch && i === sl) yy = -notch * len * (1 - Math.abs(v)) * 0.6
      verts.push(x, sy + yy - Math.sin(sa) * dz, sz + Math.cos(sa) * dz)
      along.push(u)
      uv.push(u, v)
      // the base of a petal sits in shadow; inner petals (low depth) sit deeper
      ao.push((0.35 + 0.65 * Math.pow(u, 0.7)) * (0.45 + 0.55 * depth))
    }
  }
  for (let i = 0; i < sl; i++)
    for (let j = 0; j < sw; j++) {
      const a0 = i * (sw + 1) + j, b0 = a0 + sw + 1
      idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return finish(g, c0, c1, kind, along, uv, ao)
}

function place(g, tilt, az, y = 0, x = 0, z = 0) {
  g.rotateX(tilt)
  g.rotateY(az)
  g.translate(x, y, z)
  return g
}

function stem(h, r = 0.012, c = '#3d6b1f', bend = 0) {
  const g = new THREE.CylinderGeometry(r * 0.75, r, h, 5, 5, true)
  g.translate(0, h / 2, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h
    p.setX(i, p.getX(i) + Math.sin(t * Math.PI) * bend)
  }
  g.computeVertexNormals()
  const along = Array.from({ length: p.count }, (_, i) => p.getY(i) / h)
  const ao = along.map((t) => 0.55 + 0.45 * t)
  return finish(g, col('#2a4a14'), col(c), 0, along, null, ao)
}

// a leaf: kind 3 gets a midrib and side veins in the shader
function leaf(len, wid, y, az, tilt = 1.1, c0 = '#2d5a16', c1 = '#5f9a2c', seed = 3, opts = {}) {
  const g = petal({ len, wid, cup: 0.5, curl: 0.5, shape: 1, sl: 5, sw: 2, c0: col(c0), c1: col(c1), kind: 3, seed, ...opts })
  return place(g, tilt, az, y)
}

// compound leaf: a short stalk with paired leaflets and one at the tip (rose, peony, marigold)
function compound(y, az, { pairs = 2, len = 0.07, wid = 0.035, c0 = '#24481a', c1 = '#4e8a2c', seed = 1, serrate = 0.25, tilt = 1.0, gap = 0.05 }) {
  const parts = []
  const R = rng(seed)
  const rachis = stem(gap * (pairs + 0.6), 0.004, '#3c6a22')
  rachis.rotateX(tilt)
  rachis.rotateY(az)
  rachis.translate(0, y, 0)
  parts.push(rachis)
  const dir = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), tilt).applyAxisAngle(new THREE.Vector3(0, 1, 0), az)
  for (let i = 0; i <= pairs; i++) {
    const at = dir.clone().multiplyScalar(gap * (i + 0.6)).add(new THREE.Vector3(0, y, 0))
    const sides = i === pairs ? [0] : [-1, 1]
    for (const s of sides) {
      const k = i === pairs ? 1.15 : 0.85 + i * 0.1
      const g = petal({ len: len * k, wid: wid * k, cup: 0.35, curl: 0.25, shape: 1, sl: 4, sw: 2, c0: col(c0), c1: col(c1), kind: 3, seed: seed * 10 + i * 2 + (s > 0), serrate })
      g.rotateX(tilt + 0.35 + (R() - 0.5) * 0.2)
      g.rotateY(az + s * 1.1)
      g.translate(at.x, at.y, at.z)
      parts.push(g)
    }
  }
  return parts
}

function ball(r, y, c, kind = 2, ws = 8, c2) {
  const g = ws <= 5 ? new THREE.OctahedronGeometry(r, 0) : new THREE.SphereGeometry(r, ws, Math.max(4, ws / 2))
  if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]) }
  g.translate(0, y, 0)
  const p = g.attributes.position
  const along = Array.from({ length: p.count }, (_, i) => Math.min(1, Math.max(0, (p.getY(i) - y) / (2 * r) + 0.5)))
  return finish(g, col(c), col(c2 || c), kind, along)
}

// petals arranged in a phyllotactic spiral, inner -> outer; f(t) gives that petal's parameters
function spiral(n, y, seed, f) {
  const parts = []
  const R = rng(seed)
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 1 : i / (n - 1)
    const o = f(t, R)
    const p = petal({ ...o, seed: seed * 1000 + i, depth: t })
    parts.push(place(p, o.tilt + (R() - 0.5) * 0.06, i * GOLD + (R() - 0.5) * 0.1, y - t * (o.drop ?? 0.01)))
  }
  return parts
}

// ring of thin filaments with anthers on top
function stamens(n, r, h, y, c = '#f3c22a', seed = 1) {
  const parts = []
  const R = rng(seed)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + R() * 0.3
    const rr = r * (0.6 + R() * 0.4)
    const f = petal({ len: h * (0.8 + R() * 0.4), wid: 0.003, cup: 0, curl: 0.3, shape: 2, sl: 2, sw: 1, c0: col('#e8d9a0'), c1: col(c), kind: 2, seed: seed + i })
    place(f, 0.35 + R() * 0.4, a, y, Math.cos(a) * rr * 0.3, Math.sin(a) * rr * 0.3)
    parts.push(f)
  }
  return parts
}

const L = (a, b, p = 1) => (t) => a + (b - a) * Math.pow(t, p)

const BUILDERS = {
  rose() {
    const H = 0.78
    return [
      stem(H, 0.012, '#3f6e20', 0.02),
      ...compound(0.3, 0.4, { pairs: 2, len: 0.06, wid: 0.034, seed: 11, tilt: 1.05 }),
      ...compound(0.48, 2.9, { pairs: 1, len: 0.055, wid: 0.03, seed: 12, tilt: 1.0 }),
      ...compound(0.2, 4.6, { pairs: 2, len: 0.05, wid: 0.03, seed: 13, tilt: 1.15 }),
      ball(0.018, H - 0.012, '#3d6a22', 0, 8),
      // five reflexed sepals
      ...spiral(5, H - 0.01, 9, () => ({ len: 0.06, wid: 0.012, cup: 0.3, curl: 0.6, shape: 1, tilt: 2.0, kind: 0, c0: col('#2f5a18'), c1: col('#4c7d2a'), sl: 3, sw: 2 })).map((g) => { g.getAttribute('aKind').array.fill(0); return g }),
      // tight spiral bud in the middle opening to rolled-back outer petals
      ...spiral(30, H, 11, (t) => ({
        len: L(0.045, 0.12, 0.8)(t), wid: L(0.045, 0.11)(t), cup: L(1.0, 0.55)(t), curl: L(-1.1, 0.35, 1.2)(t),
        roll: L(0, 0.55, 2)(t), notch: 0.03, shape: 0, tilt: L(0.04, 1.3, 1.6)(t), sl: 6, sw: t > 0.5 ? 6 : 4,
        c0: col('#4a0310'), c1: col(t < 0.3 ? '#a80c24' : '#d4142f'),
      })),
    ]
  },
  peony() {
    const H = 0.7
    return [
      stem(H, 0.014, '#4a7a24', 0.03),
      ...compound(0.32, 0.5, { pairs: 1, len: 0.11, wid: 0.04, seed: 21, tilt: 1.1, serrate: 0, c0: '#2d5a1c', c1: '#5b8f36' }),
      ...compound(0.46, 3.4, { pairs: 1, len: 0.1, wid: 0.038, seed: 22, tilt: 1.0, serrate: 0, c0: '#2d5a1c', c1: '#5b8f36' }),
      ball(0.03, H + 0.03, '#f6d65a'),
      ...stamens(14, 0.05, 0.03, H + 0.03, '#ffd23a', 23),
      // crinkled inner "bomb" of narrow petals
      ...spiral(34, H + 0.025, 24, (t) => ({
        len: L(0.05, 0.1)(t), wid: L(0.035, 0.06)(t), cup: 0.9, curl: L(-0.9, -0.2)(t), ruffle: 0.6, notch: 0.15,
        shape: 3, tilt: L(0.1, 0.9)(t), sl: 4, sw: 3, c0: col('#e9779f'), c1: col('#fbd3e0'),
      })),
      // broad cupped guard petals
      ...spiral(10, H, 25, (t) => ({
        len: L(0.13, 0.16)(t), wid: L(0.11, 0.13)(t), cup: 0.75, curl: L(-0.3, 0.1)(t), ruffle: 0.25, notch: 0.12, roll: 0.2,
        shape: 0, tilt: L(0.9, 1.35)(t), sl: 6, sw: 6, c0: col('#e05b8c'), c1: col('#fde4ec'),
      })),
    ]
  },
  tulip() {
    const H = 0.6
    const parts = [
      stem(H, 0.013, '#5d8f3a', 0.04),
      // broad keeled glaucous leaves from the base
      leaf(0.36, 0.075, 0.02, 0.2, 0.32, '#3f6c3a', '#7fa77a', 5, { cup: 0.9 }),
      leaf(0.3, 0.065, 0.05, 3.3, 0.42, '#3f6c3a', '#7fa77a', 6, { cup: 0.9 }),
      ...stamens(6, 0.02, 0.05, H + 0.005, '#2a1a12', 33),
      ball(0.012, H + 0.045, '#c9d27a'),
    ]
    // two whorls of three: inner and outer, offset by 60 degrees
    for (let w = 0; w < 2; w++)
      for (let k = 0; k < 3; k++) {
        const p = petal({ len: 0.16 - w * 0.008, wid: 0.1, cup: 1.25, curl: -0.22, roll: w ? 0 : 0.25, shape: 0, sl: 6, sw: 6, c0: col('#7a0f08'), c1: col('#ff4a1c'), seed: 300 + w * 3 + k, depth: w ? 1 : 0.6 })
        parts.push(place(p, 0.16 + w * 0.06, (k / 3) * Math.PI * 2 + w * (Math.PI / 3), H))
      }
    return parts
  },
  ranunculus() {
    const H = 0.6
    return [
      stem(H, 0.01, '#4e7d27', 0.05),
      leaf(0.08, 0.05, 0.25, 1, 1.1, '#2d5a16', '#5f9a2c', 3, { serrate: 0.5 }), leaf(0.07, 0.045, 0.35, 4, 1.1, '#2d5a16', '#5f9a2c', 4, { serrate: 0.5 }),
      ball(0.014, H + 0.04, '#3f7a26'),
      // dozens of tissue-thin petals in near-perfect concentric cups
      ...spiral(72, H + 0.03, 41, (t) => ({
        len: L(0.028, 0.075, 0.9)(t), wid: L(0.032, 0.07)(t), cup: 1.15, curl: L(-1.3, -0.35)(t),
        shape: 0, tilt: L(0.1, 1.05, 1.2)(t), drop: 0.028, sl: 3, sw: 3, c0: col('#d8452e'), c1: col(t < 0.2 ? '#f0a07a' : '#ffc4a6'),
      })),
    ]
  },
  marigold() {
    const H = 0.5
    const parts = [stem(H, 0.012, '#3f6a1e', 0.03)]
    // feathery pinnate leaves
    for (const [y, az, s] of [[0.18, 0.7, 51], [0.27, 3.9, 52], [0.35, 2.2, 53]])
      parts.push(...compound(y, az, { pairs: 4, len: 0.035, wid: 0.01, gap: 0.022, seed: s, serrate: 0.6, tilt: 1.1, c0: '#244a16', c1: '#4c7f28' }))
    parts.push(
      // ruffled pom-pom of florets
      ...spiral(80, H + 0.02, 54, (t) => ({
        len: L(0.03, 0.07)(t), wid: L(0.025, 0.045)(t), cup: 0.5, curl: L(-0.5, 0.45)(t), ruffle: 0.5, notch: 0.15,
        shape: 3, tilt: L(0.1, 1.65, 0.9)(t), drop: 0.03, sl: 3, sw: 3, c0: col('#c24a00'), c1: col('#ffb000'),
      }))
    )
    return parts
  },
  lotus() {
    // round pad with an upturned rim and the classic notch
    const pad = new THREE.CircleGeometry(0.3, 22, 0.12, Math.PI * 2 - 0.24)
    pad.rotateX(-Math.PI / 2)
    const pp = pad.attributes.position
    const along = [], uv = []
    for (let i = 0; i < pp.count; i++) {
      const r = Math.hypot(pp.getX(i), pp.getZ(i)) / 0.3
      pp.setY(i, Math.pow(r, 4) * 0.025)
      along.push(r); uv.push(r, Math.atan2(pp.getZ(i), pp.getX(i)) / Math.PI)
    }
    pad.computeVertexNormals()
    finish(pad, col('#2b6a22'), col('#5aa03c'), 3, along, uv)
    pad.translate(0.08, 0, 0.06)
    return [
      pad,
      stem(0.06, 0.012, '#6a8a3a'),
      // flat-topped seed pod and a ring of stamens
      ball(0.04, 0.12, '#c8b02a', 2, 10, '#e8d24a'),
      ...stamens(22, 0.06, 0.05, 0.085, '#ffcf2e', 63),
      ...spiral(20, 0.07, 62, (t) => ({
        len: L(0.17, 0.25)(t), wid: L(0.065, 0.085)(t), cup: 0.8, curl: L(-0.25, 0.2)(t), shape: 1,
        tilt: L(0.25, 1.25, 1.1)(t), sl: 6, sw: 4, c0: col('#fff4f6'), c1: col('#ff5c9e'), drop: 0.02,
      })),
    ]
  },
  lavender() {
    const parts = []
    const R = rng(71)
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 + R()
      const lean = 0.03 + R() * 0.06
      const H = 0.6 + R() * 0.25
      const st = stem(H, 0.005, '#7d9a62', lean * 0.6)
      st.rotateY(a)
      parts.push(st)
      // whorls of buds, spaced out low on the spike and packed at the top
      const whorls = 7
      for (let wI = 0; wI < whorls; wI++) {
        const t = wI / (whorls - 1)
        const y = H * (0.6 + 0.4 * Math.pow(t, 0.7))
        const nb = 5
        for (let b = 0; b < nb; b++) {
          const ang = (b / nb) * Math.PI * 2 + wI * 0.6
          const bud = petal({ len: 0.028 * (1 - t * 0.35), wid: 0.011, cup: 0.6, curl: -0.3, shape: 1, sl: 2, sw: 2, c0: col('#4b3a8a'), c1: col(t < 0.5 ? '#7a5cc8' : '#a08ae6'), seed: 700 + s * 50 + wI * 7 + b })
          bud.rotateX(0.5)
          bud.rotateY(ang)
          bud.translate(Math.sin(Math.PI * (y / H)) * lean * 0.6, y, 0)
          bud.rotateY(a)
          parts.push(bud)
        }
      }
    }
    for (let i = 0; i < 7; i++) parts.push(leaf(0.13 + (i % 3) * 0.02, 0.012, 0.03 + i * 0.012, i * 0.9, 0.5 + (i % 2) * 0.3, '#5c7a54', '#9bb592', 720 + i))
    return parts
  },
  mogra() {
    const parts = []
    const R = rng(81)
    // glossy oval leaves
    for (let i = 0; i < 18; i++) {
      const g = petal({ len: 0.1, wid: 0.06, cup: 0.35, curl: 0.35, shape: 0, sl: 4, sw: 2, c0: col('#173f0e'), c1: col('#3a7a22'), kind: 3, seed: 800 + i })
      place(g, 0.6 + R() * 0.9, R() * 6.28, 0.12 + R() * 0.3, (R() - 0.5) * 0.2, (R() - 0.5) * 0.2)
      parts.push(g)
    }
    parts.push(stem(0.4, 0.012, '#4a6a2a', 0.02))
    // small double white jasmine flowers, waxy and layered
    for (let f = 0; f < 7; f++) {
      const fx = (R() - 0.5) * 0.26, fz = (R() - 0.5) * 0.26, fy = 0.38 + R() * 0.12
      const head = spiral(14, 0, 820 + f, (t) => ({
        len: L(0.026, 0.04)(t), wid: L(0.018, 0.022)(t), cup: 0.5, curl: L(-0.5, 0.15)(t), shape: 0,
        tilt: L(0.35, 1.35)(t), sl: 3, sw: 2, c0: col('#f2f0dc'), c1: col('#ffffff'),
      }))
      const rx = (R() - 0.5) * 0.7, rz = (R() - 0.5) * 0.7
      for (const g of head) {
        g.rotateX(rx); g.rotateZ(rz)
        g.translate(fx, fy, fz)
        parts.push(g)
      }
      if (f < 4) {
        const bud = ball(0.011, 0, '#fff8e0', 1, 4)
        bud.scale(0.8, 1.6, 0.8)
        bud.translate(fx * 1.2 + 0.03, fy + 0.035, fz * 1.2)
        parts.push(bud)
      }
    }
    return parts
  },
  chrysanthemum() {
    const H = 0.66
    return [
      stem(H, 0.011, '#3f6a24', 0.03),
      leaf(0.11, 0.06, 0.25, 0.6, 1.1, '#2a4f1c', '#55803a', 92, { serrate: 0.9, ruffle: 0.2 }),
      leaf(0.1, 0.055, 0.38, 3.2, 1.1, '#2a4f1c', '#55803a', 93, { serrate: 0.9, ruffle: 0.2 }),
      leaf(0.09, 0.05, 0.48, 5, 1.1, '#2a4f1c', '#55803a', 94, { serrate: 0.9, ruffle: 0.2 }),
      ball(0.02, H + 0.025, '#b88a20'),
      // incurved quill petals: a dense ball that opens outward
      ...spiral(96, H + 0.03, 91, (t) => ({
        len: L(0.045, 0.13)(t), wid: L(0.012, 0.017)(t), cup: 1.8, curl: L(-1.0, 0.2)(t),
        shape: 3, tilt: L(0.1, 1.6, 1.2)(t), drop: 0.035, sl: 4, sw: 2, c0: col('#6e1450'), c1: col('#f5a3d4'),
      })),
    ]
  },
}

export function buildFlower(key) {
  const g = mergeGeometries(BUILDERS[key](), false)
  g.computeBoundingBox()
  const top = Math.max(0.2, g.boundingBox.max.y)
  const p = g.attributes.position
  const h = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) h[i] = Math.max(0, p.getY(i)) / top
  g.setAttribute('aH', new THREE.BufferAttribute(h, 1))
  return g
}
