import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { Sky, Terrain, Water } from './Environment.jsx'
import { Grass } from './Grass.jsx'
import { Flowers } from './Flowers.jsx'
import { Fireflies } from './Fireflies.jsx'
import { Rig } from './Rig.jsx'
import { S, SPECIES, CHUNK, chunkInfo, chunkOf, phaseName } from './world.js'

const fmt = (h) => {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60)
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0')
}

// keeps the frame rate smooth on weaker GPUs by trading resolution
function AdaptiveDpr() {
  const setDpr = useThree((s) => s.setDpr)
  const acc = useRef({ t: 0, n: 0, dpr: Math.min(1.5, window.devicePixelRatio || 1) })
  useFrame((_, dt) => {
    const a = acc.current
    if (document.hidden || dt > 0.25) return
    a.t += dt; a.n++
    if (a.t < 1.5) return
    const fps = a.n / a.t
    a.t = 0; a.n = 0
    let d = a.dpr
    if (fps < 38 && d > 0.6) d = Math.max(0.6, d - 0.2)
    else if (fps > 57 && d < Math.min(1.5, window.devicePixelRatio || 1)) d = Math.min(1.5, d + 0.1)
    if (d !== a.dpr) { a.dpr = d; setDpr(d) }
  })
  return null
}

function Minimap() {
  const ref = useRef()
  useEffect(() => {
    let id
    const draw = () => {
      const c = ref.current
      if (!c) return
      const g = c.getContext('2d')
      const W = c.width, sc = W / 150 // px per world unit
      g.clearRect(0, 0, W, W)
      g.fillStyle = '#1d3314'
      g.fillRect(0, 0, W, W)
      const [cx, cz] = chunkOf(S.cam.x, S.cam.z)
      const toPx = (x, z) => [W / 2 + (x - S.cam.x) * sc, W / 2 + (z - S.cam.z) * sc]
      for (let dz = -4; dz <= 4; dz++)
        for (let dx = -4; dx <= 4; dx++) {
          const ch = chunkInfo(cx + dx, cz + dz)
          if (ch.pond) {
            const [px, py] = toPx(ch.pond.x, ch.pond.z)
            g.fillStyle = '#2f6f9a'
            g.beginPath(); g.arc(px, py, ch.pond.r * 0.8 * sc, 0, 7); g.fill()
          }
          for (const d of ch.drifts) {
            const [px, py] = toPx(d.x, d.z)
            g.fillStyle = SPECIES[d.sp].day
            g.globalAlpha = S.found.has(d.sp) ? 0.95 : 0.55
            g.beginPath(); g.arc(px, py, Math.max(2.5, d.r * sc), 0, 7); g.fill()
          }
          g.globalAlpha = 1
        }
      // you
      g.save()
      g.translate(W / 2, W / 2)
      g.rotate(-S.cam.yaw)
      g.fillStyle = 'rgba(120,170,255,0.25)'
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 28 * (W / 150), -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); g.fill()
      g.fillStyle = '#fff'; g.strokeStyle = '#1a73e8'; g.lineWidth = 3
      g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill(); g.stroke()
      g.restore()
      id = setTimeout(() => requestAnimationFrame(draw), 120)
    }
    draw()
    return () => clearTimeout(id)
  }, [])
  return <canvas ref={ref} className="map" width="300" height="300" aria-label="Map of the garden around you" />
}

function Hold({ k, label, children }) {
  const set = (v) => (e) => { e.preventDefault(); S.input[k] = v; if (v) S.userMovedHook?.() }
  return (
    <button className="pad" aria-label={label} onPointerDown={set(1)} onPointerUp={set(0)} onPointerLeave={set(0)} onPointerCancel={set(0)}>
      {children}
    </button>
  )
}

export default function App() {
  const rig = useRef()
  const [mode, setMode] = useState('reel')
  const [moved, setMoved] = useState(false)
  const [found, setFound] = useState([])
  const [toast, setToast] = useState(null)
  const [clock, setClock] = useState({ tod: 16.9, phase: '' })
  const qTod = new URLSearchParams(location.search).get('tod')
  const [live, setLive] = useState(qTod === null)
  const [manual, setManual] = useState(qTod === null ? 12 : +qTod)
  const bar = useRef()
  const toastTimer = useRef()

  const show = (title, sub) => {
    setToast({ title, sub, id: Math.random() })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }
  const ui = useRef({})
  ui.current = {
    onMode: (m) => { setMode(m); if (m === 'reel') setMoved(false) },
    onMoved: () => setMoved(true),
    onReel: (p) => { if (bar.current) bar.current.style.transform = `scaleX(${p})` },
    onBiome: (name) => show(name, 'Keep walking: every part of the garden grows something different'),
    onFound: (sp) => {
      setFound([...S.found])
      show('You found ' + SPECIES[sp].name, S.found.size + ' of 9 flowers')
    },
  }
  S.userMovedHook = () => rig.current?.nudge?.()

  useEffect(() => {
    const id = setInterval(() => setClock({ tod: S.tod, phase: phaseName(S.tod) }), 500)
    return () => clearInterval(id)
  }, [])
  useEffect(() => { S.live = live }, [live])
  useEffect(() => { S.manualTod = manual }, [manual])

  return (
    <>
      <Canvas
        dpr={Math.min(1.5, window.devicePixelRatio || 1)}
        gl={{ antialias: false, powerPreference: 'high-performance', stencil: false }}
        camera={{ fov: 55, near: 0.1, far: 2000, position: [0, 110, 110] }}
        onCreated={(st) => { st.gl.toneMapping = THREE.NoToneMapping; if (import.meta.env.DEV) { window.__three = st; window.THREE = THREE; window.__S = S } }}
      >
        <Sky />
        <Terrain />
        <Water />
        <Grass />
        <Flowers />
        <Fireflies rig={rig} />
        <Rig ref={rig} ui={ui} />
        <AdaptiveDpr />
        {!location.search.includes('nofx') && <EffectComposer multisampling={0} disableNormalPass>
          {!location.search.includes('nobloom') && <Bloom mipmapBlur intensity={1.3} luminanceThreshold={1.15} luminanceSmoothing={0.2} radius={0.72} />}
          {!location.search.includes('notm') && <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />}
          <Vignette offset={0.25} darkness={0.55} />
        </EffectComposer>}
      </Canvas>

      <div className="ui">
        <header>
          <h1>Valley of flowers</h1>
          <p className="time">
            <span>{fmt(clock.tod)}</span> · {clock.phase}
            {mode === 'explore' && <span className="tag">{live ? 'your clock' : 'preview'}</span>}
          </p>
        </header>

        {mode === 'explore' && <Minimap />}

        {toast && (
          <div className="toast" key={toast.id} role="status">
            <strong>{toast.title}</strong>
            <span>{toast.sub}</span>
          </div>
        )}

        {mode === 'reel' && (
          <>
            <button className="btn skip" onClick={() => rig.current?.skip()}>Skip to the garden</button>
            <div className="progress"><i ref={bar} /></div>
          </>
        )}

        {mode === 'explore' && (
          <>
            {!moved && <p className="hint">Drag to look around · click the ground to walk there · W A S D or arrows</p>}
            <section className="found" aria-label="Flowers found">
              <p>Found {found.length} of 9</p>
              <ul>
                {SPECIES.map((sp, i) => (
                  <li key={sp.key} className={found.includes(i) ? 'on' : ''} style={{ '--c': sp.day, '--g': sp.night }}>
                    {sp.name}
                  </li>
                ))}
              </ul>
            </section>
            <div className="dock">
              <div className="pads">
                <Hold k="l" label="Turn left">◀</Hold>
                <Hold k="f" label="Walk forward">▲</Hold>
                <Hold k="b" label="Walk back">▼</Hold>
                <Hold k="r" label="Turn right">▶</Hold>
              </div>
              <div className="clock">
                <label>
                  <input type="checkbox" id="live" checked={live} onChange={(e) => setLive(e.target.checked)} /> Follow my clock
                </label>
                {!live && (
                  <input type="range" id="tod" min="0" max="23.9" step="0.1" value={manual} onChange={(e) => setManual(+e.target.value)} aria-label="Time of day" />
                )}
              </div>
              <button className="btn" onClick={() => rig.current?.replay()}>Replay the reel</button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
