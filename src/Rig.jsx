import * as THREE from 'three'
import { useEffect, useImperativeHandle, useMemo, useRef, forwardRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { U, applySky } from './shared.js'
import { S, SPECIES, chunkOf, chunkInfo, groundHeight, terrainHeight, localHours, smooth } from './world.js'

const REEL = 30
const EYE = 1.75

// Reel timeline: time of day across the 30 seconds (golden hour -> sunset -> blue night)
export function reelTod(t) {
  const k = [[0, 16.9], [8, 17.7], [14, 18.35], [19, 19.1], [24, 20.1], [30, 20.45]]
  for (let i = 1; i < k.length; i++) if (t <= k[i][0]) return k[i - 1][1] + ((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])) * (k[i][1] - k[i - 1][1])
  return k[k.length - 1][1]
}

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

export const Rig = forwardRef(function Rig({ ui }, ref) {
  const { camera, gl } = useThree()
  const st = useRef({ yaw: 0, pitch: 0, vel: new THREE.Vector2(), go: null, keys: new Set(), lastChunk: '', exploreT: 0, hover: null })
  const ring = useRef()
  const end = useMemo(() => {
    const pos = new THREE.Vector3(0, terrainHeight(0, 13) + EYE + 0.1, 13)
    const look = new THREE.Vector3(0, pos.y + 1.0, 4)
    return { pos, look }
  }, [])
  const rigApi = useRef({ end })
  useImperativeHandle(ref, () => rigApi.current)
  rigApi.current.end = end

  const tmp = useMemo(() => ({ look: new THREE.Vector3(), p: new THREE.Vector3(), o: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'), ray: new THREE.Raycaster(), v2: new THREE.Vector2() }), [])

  function reelCamera(t, out, look) {
    const s = ease(Math.min(t / 23, 1))
    const inv = 1 - s
    const th = Math.PI * 2.3 * Math.pow(inv, 1.15)
    const R = 13 + 70 * Math.pow(inv, 1.25)
    const x = Math.sin(th) * R, z = Math.cos(th) * R
    const gy = Math.max(terrainHeight(x, z), groundHeight(x, z))
    out.set(x, gy + EYE + 0.1 + 75 * Math.pow(inv, 2.1), z)
    const k = smooth(0.55, 1, s)
    look.set(0, terrainHeight(0, 0) + 0.5, 0).lerp(end.look, k)
    if (t > 23) {
      const w = Math.min((t - 23) / 3, 1)
      out.x += Math.sin(t * 0.35) * 0.25 * w
      out.y += Math.sin(t * 0.5) * 0.08 * w
    }
  }

  function groundHit(clientX, clientY) {
    const r = gl.domElement.getBoundingClientRect()
    tmp.v2.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    tmp.ray.setFromCamera(tmp.v2, camera)
    const o = tmp.ray.ray.origin, d = tmp.ray.ray.direction
    if (d.y > 0.05) return null
    for (let t = 0.6; t < 45; t += 0.2) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t
      if (y <= groundHeight(x, z)) return new THREE.Vector3(x, groundHeight(x, z), z)
    }
    return null
  }

  function enterExplore() {
    S.mode = 'explore'
    if (!S.live) S.tod = S.manualTod
    tmp.e.setFromQuaternion(camera.quaternion, 'YXZ')
    st.current.yaw = tmp.e.y
    st.current.pitch = tmp.e.x
    st.current.exploreT = 0
    ui.current.onMode('explore')
  }

  // input
  useEffect(() => {
    const el = gl.domElement
    const s = st.current
    let down = null
    const moved = () => { if (S.mode === 'explore' && !S.userMoved) { S.userMoved = true; ui.current.onMoved() } }
    const pd = (e) => { down = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, drag: false }; try { el.setPointerCapture(e.pointerId) } catch {} }
    const pm = (e) => {
      if (S.mode !== 'explore') return
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y
        if (!down.drag && Math.hypot(dx, dy) > 5) down.drag = true
        if (down.drag) {
          const k = e.pointerType === 'touch' ? 0.006 : 0.0042
          s.yaw += (e.clientX - down.lx) * k
          s.pitch = Math.max(-1.2, Math.min(1.1, s.pitch + (e.clientY - down.ly) * k * 0.85))
        }
        down.lx = e.clientX; down.ly = e.clientY
      } else if (e.pointerType === 'mouse') s.hover = groundHit(e.clientX, e.clientY)
    }
    const pu = (e) => {
      if (down && !down.drag && S.mode === 'explore') {
        const hit = groundHit(e.clientX, e.clientY)
        if (hit) { s.go = hit; moved() }
      }
      down = null
    }
    const leave = () => { s.hover = null }
    const wheel = (e) => {
      if (S.mode !== 'explore') return
      e.preventDefault()
      const f = new THREE.Vector3(-Math.sin(s.yaw), 0, -Math.cos(s.yaw))
      const step = -Math.sign(e.deltaY) * 2.2
      s.go = new THREE.Vector3(camera.position.x + f.x * step, 0, camera.position.z + f.z * step)
      moved()
    }
    const kd = (e) => {
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', 'q', 'e'].includes(k)) {
        s.keys.add(k)
        if (k !== 'shift') moved()
        if (k.startsWith('arrow')) e.preventDefault()
      }
    }
    const ku = (e) => s.keys.delete(e.key.toLowerCase())
    const blur = () => s.keys.clear()
    el.addEventListener('pointerdown', pd)
    el.addEventListener('pointermove', pm)
    el.addEventListener('pointerup', pu)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('wheel', wheel, { passive: false })
    addEventListener('keydown', kd)
    addEventListener('keyup', ku)
    addEventListener('blur', blur)
    rigApi.current.skip = () => {
      if (S.mode !== 'reel') return
      S.reelT = REEL
      S.skipped = true
    }
    rigApi.current.replay = () => {
      S.mode = 'reel'; S.reelT = 0; S.userMoved = false; S.skipped = false
      S.windowCenter = [0, 0]; S.replayId++
      s.go = null
      ui.current.onMode('reel')
    }
    rigApi.current.nudge = () => moved()
    return () => {
      el.removeEventListener('pointerdown', pd)
      el.removeEventListener('pointermove', pm)
      el.removeEventListener('pointerup', pu)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('wheel', wheel)
      removeEventListener('keydown', kd)
      removeEventListener('keyup', ku)
      removeEventListener('blur', blur)
    }
  }, [gl, camera])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const s = st.current
    U.uTime.value = state.clock.elapsedTime

    if (S.mode === 'reel') {
      S.reelT += dt
      const t = S.reelT
      S.tod = reelTod(t)
      S.grow = Math.min(t / 10, 1)
      reelCamera(Math.min(t, REEL), tmp.p, tmp.look)
      camera.position.copy(tmp.p)
      camera.lookAt(tmp.look)
      ui.current.onReel(Math.min(t / REEL, 1))
      if (t >= REEL) enterExplore()
    } else {
      s.exploreT += dt
      if (s.exploreT > 1.5) S.skipped = false
      S.grow = 1
      // time of day eases from the reel's night to the visitor's real clock
      const target = S.live ? localHours() : S.manualTod
      let diff = ((target - S.tod + 36) % 24) - 12
      const rate = Math.min(1, dt * 0.9)
      if (Math.abs(diff) < 0.001) S.tod = target
      else S.tod = (S.tod + diff * rate + 24) % 24
      // movement
      const k = s.keys
      const fwd = (k.has('w') || k.has('arrowup') || S.input.f ? 1 : 0) - (k.has('s') || k.has('arrowdown') || S.input.b ? 1 : 0)
      const str = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0)
      const turn = (k.has('arrowleft') || k.has('q') || S.input.l ? 1 : 0) - (k.has('arrowright') || k.has('e') || S.input.r ? 1 : 0)
      s.yaw += turn * dt * 1.6
      const speed = k.has('shift') ? 13 : 5.5
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw)
      let tvx = (fx * fwd + -fz * str) * speed, tvz = (fz * fwd + fx * str) * speed
      if (fwd || str) s.go = null
      if (s.go) {
        const dx = s.go.x - camera.position.x, dz = s.go.z - camera.position.z
        const d = Math.hypot(dx, dz)
        if (d < 0.15) s.go = null
        else { const sp = Math.min(8, d * 2.2); tvx = (dx / d) * sp; tvz = (dz / d) * sp }
      }
      s.vel.x += (tvx - s.vel.x) * Math.min(1, dt * 6)
      s.vel.y += (tvz - s.vel.y) * Math.min(1, dt * 6)
      camera.position.x += s.vel.x * dt
      camera.position.z += s.vel.y * dt
      const gy = groundHeight(camera.position.x, camera.position.z) + EYE + Math.sin(state.clock.elapsedTime * 7) * 0.015 * Math.min(1, s.vel.length() / 4)
      camera.position.y += (gy - camera.position.y) * Math.min(1, dt * 7)
      tmp.e.set(s.pitch, s.yaw, 0, 'YXZ')
      camera.quaternion.setFromEuler(tmp.e)

      // endless garden: recentre the live window on the visitor's chunk
      const [cx, cz] = chunkOf(camera.position.x, camera.position.z)
      if (S.windowCenter[0] !== cx || S.windowCenter[1] !== cz) S.windowCenter = [cx, cz]
      const ck = cx + ',' + cz
      if (ck !== s.lastChunk) {
        s.lastChunk = ck
        if (S.userMoved) ui.current.onBiome(chunkInfo(cx, cz).biome)
      }
      // discover species you walk up to
      if (S.userMoved)
        for (const d of S.drifts) {
          if (S.found.has(d.sp)) continue
          if (Math.hypot(d.x - camera.position.x, d.z - camera.position.z) < d.r + 3.5) {
            S.found.add(d.sp)
            ui.current.onFound(d.sp)
          }
        }
    }
    S.night = applySky(S.tod)
    U.uCamPos.value.copy(camera.position)
    const alt = Math.max(0, camera.position.y - groundHeight(camera.position.x, camera.position.z) - EYE)
    U.uFogNear.value += alt * 2.2
    U.uFogFar.value += alt * 4.0
    camera.getWorldDirection(tmp.o)
    if (S.mode === 'reel') {
      // keep the meadow under what the camera is looking at
      const k = Math.min(1, alt / 60)
      U.uGrassC.value.set(camera.position.x + (tmp.look.x - camera.position.x) * (0.2 + 0.6 * k), camera.position.z + (tmp.look.z - camera.position.z) * (0.2 + 0.6 * k))
    } else {
      tmp.o.y = 0; tmp.o.normalize()
      U.uGrassC.value.set(camera.position.x + tmp.o.x * 12, camera.position.z + tmp.o.z * 12)
    }
    U.uGrow.value = S.grow
    S.cam.x = camera.position.x; S.cam.z = camera.position.z
    tmp.e.setFromQuaternion(camera.quaternion, 'YXZ'); S.cam.yaw = tmp.e.y

    // street-view style ground cursor
    const r = ring.current
    if (r) {
      const h = S.mode === 'explore' ? s.hover || s.go : null
      r.visible = !!h
      if (h) {
        r.position.set(h.x, groundHeight(h.x, h.z) + 0.04, h.z)
        const pulse = 1 + Math.sin(state.clock.elapsedTime * 5) * 0.06
        r.scale.setScalar(pulse)
      }
    }
  })

  return (
    <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false} renderOrder={5}>
      <ringGeometry args={[0.32, 0.42, 40]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} toneMapped={false} />
    </mesh>
  )
})
