import * as THREE from 'three'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { U } from './shared.js'
import { S, rng, terrainHeight } from './world.js'

const N_TEXT = 900
const N_HEART = 180
const N_FREE = 260
const N = N_TEXT + N_HEART + N_FREE
const N_FLOAT = 20

// sample "for you" from a script font drawn on a canvas
async function sampleText() {
  try {
    await Promise.race([document.fonts.load('700 120px "Dancing Script"'), new Promise((r) => setTimeout(r, 2500))])
  } catch {}
  const W = 1000, H = 340
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.font = '700 220px "Dancing Script", "Segoe Script", "Brush Script MT", cursive'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText('for you', W / 2, H / 2 + 10)
  const d = g.getImageData(0, 0, W, H).data
  const pts = []
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (d[(y * W + x) * 4 + 3] > 140) pts.push([(x - W / 2) / (W / 2), -(y - H / 2) / (W / 2)])
  const R = rng(77)
  for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]] }
  const out = []
  for (let i = 0; i < N_TEXT; i++) {
    const p = pts.length ? pts[i % pts.length] : [0, 0]
    out.push(i < pts.length ? p : [p[0] + (R() - 0.5) * 0.01, p[1] + (R() - 0.5) * 0.01])
  }
  return out
}

function heartPts(n, cx, cy, s) {
  const out = []
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2
    const x = 16 * Math.sin(t) ** 3
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
    out.push([cx + (x / 17) * s, cy + (y / 17) * s])
  }
  return out
}

export function Fireflies({ rig }) {
  const pts = useRef(), hearts = useRef()
  const { camera, size, gl } = useThree()
  const data = useMemo(() => {
    const R = rng(1234)
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N)
    const col = new Float32Array(N * 3)
    const anchor = new Float32Array(N * 3)
    const delay = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      seed[i] = R()
      anchor[i * 3] = (R() - 0.5) * 60
      anchor[i * 3 + 1] = 0.4 + R() * 2.6
      anchor[i * 3 + 2] = (R() - 0.5) * 60
      delay[i] = R() * 2.2
      const heart = i >= N_TEXT && i < N_TEXT + N_HEART
      const c = new THREE.Color(heart ? '#ff6aa8' : '#d8ff7a')
      if (!heart) c.lerp(new THREE.Color('#ffe58a'), R() * 0.6)
      col.set([c.r, c.g, c.b], i * 3)
    }
    return { pos, seed, col, anchor, delay, targets: null, textLocal: null }
  }, [])

  useEffect(() => {
    let live = true
    sampleText().then((t) => {
      if (!live) return
      const hearts = [...heartPts(N_HEART / 2, 1.02, 0.3, 0.16), ...heartPts(N_HEART / 2, -1.0, -0.12, 0.11)]
      data.textLocal = [...t, ...hearts]
    })
    return () => { live = false }
  }, [data])

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(data.pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aSeed', new THREE.BufferAttribute(data.seed, 1))
    g.setAttribute('aCol', new THREE.BufferAttribute(data.col, 3))
    g.setAttribute('aForm', new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage))
    return g
  }, [data])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uNight: U.uNight, uPR: { value: 1 }, uScale: { value: 1 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime, uNight, uPR, uScale; attribute float aSeed; attribute vec3 aCol; attribute float aForm;
          varying vec3 vC; varying float vA;
          void main(){ vec4 mv=modelViewMatrix*vec4(position,1.);
            float blink=0.55+0.45*sin(uTime*(2.+aSeed*3.)+aSeed*60.);
            blink=mix(max(blink,0.)*smoothstep(-0.2,0.4,sin(uTime*0.7+aSeed*20.)), 0.85+0.15*blink, aForm);
            float vis=max(smoothstep(0.25,0.8,uNight),aForm);
            vA=blink*vis; vC=aCol;
            gl_PointSize=uScale*uPR*(0.1+0.07*aForm)*(300./-mv.z);
            gl_Position=projectionMatrix*mv; }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC; varying float vA;
          void main(){ float d=length(gl_PointCoord-0.5);
            float a=smoothstep(0.5,0.0,d); float core=smoothstep(0.18,0.0,d);
            vec3 c=vC*(a*1.4+core*3.5)*vA; if(vA<0.01) discard;
            gl_FragColor=vec4(c,a*vA);
            #include <colorspace_fragment>
          }`,
      }),
    []
  )

  // floating little glowing hearts
  const hData = useMemo(() => {
    const R = rng(99)
    const pos = new Float32Array(N_FLOAT * 3)
    const seed = new Float32Array(N_FLOAT)
    for (let i = 0; i < N_FLOAT; i++) seed[i] = R()
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    return { pos, seed, g }
  }, [])
  const hMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime: U.uTime, uPR: { value: 1 }, uAlpha: { value: 0 } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uTime, uPR; attribute float aSeed; varying float vS;
          void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vS=aSeed;
            gl_PointSize=uPR*(0.16+0.16*aSeed)*(300./-mv.z); gl_Position=projectionMatrix*mv; }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uAlpha; varying float vS;
          void main(){ vec2 p=(gl_PointCoord-0.5)*vec2(2.6,-2.6); p.y+=0.25;
            float x=p.x, y=p.y; float q=x*x+y*y-1.; float f=q*q*q-x*x*y*y*y;
            float inside=smoothstep(0.03,-0.03,f);
            float halo=exp(-max(f,0.)*6.)*0.5;
            float tw=0.75+0.25*sin(uTime*3.+vS*40.);
            vec3 c=vec3(1.0,0.35,0.6)*(inside*2.4+halo)*tw*uAlpha;
            gl_FragColor=vec4(c,(inside+halo)*uAlpha);
            #include <colorspace_fragment>
          }`,
      }),
    []
  )

  const form = useRef({ clock: 0, center: new THREE.Vector3() })
  const tv = useMemo(() => ({ r: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3() }), [])

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    mat.uniforms.uPR.value = hMat.uniforms.uPR.value = gl.getPixelRatio()
    mat.uniforms.uScale.value = size.height / 900
    const F = form.current
    // formation: starts late in the reel, holds until the visitor walks away
    const wantForm = (S.mode === 'reel' && S.reelT > 21.5) || (S.mode === 'explore' && !S.userMoved)
    if (wantForm && !data.targets && data.textLocal && rig.current?.end) {
      // lay the words out in the air in front of the final camera
      const end = rig.current.end
      tv.f.copy(end.look).sub(end.pos).setY(0).normalize()
      tv.r.set(-tv.f.z, 0, tv.f.x)
      tv.u.set(0, 1, 0)
      const dist = 9
      const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist * camera.aspect
      const sx = Math.min(4.6, halfW * 0.78)
      const center = end.pos.clone().addScaledVector(tv.f, dist).addScaledVector(tv.u, 1.3)
      F.center.copy(center)
      data.targets = new Float32Array(N * 3)
      data.textLocal.forEach(([x, y], i) => {
        const p = center.clone().addScaledVector(tv.r, x * sx).addScaledVector(tv.u, y * sx).addScaledVector(tv.f, (Math.sin(i) * 0.15))
        data.targets.set([p.x, p.y, p.z], i * 3)
      })
      data.nTarget = data.textLocal.length
    }
    if (S.mode === 'reel' && S.reelT < 21) { data.targets = null; F.clock = 0 }
    if (wantForm && data.targets) F.clock = Math.min(F.clock + dt * (S.skipped ? 20 : 1), 5)
    else F.clock = Math.max(F.clock - dt * 1.6, 0)
    if (F.clock === 0 && !wantForm) data.targets = null

    const cx = camera.position.x, cz = camera.position.z
    const aForm = geo.attributes.aForm.array
    for (let i = 0; i < N; i++) {
      const s = data.seed[i]
      let ax = data.anchor[i * 3], az = data.anchor[i * 3 + 2]
      // wrap anchors around the camera so fireflies always surround you
      ax = cx + (((ax - cx + 30) % 60) + 60) % 60 - 30
      az = cz + (((az - cz + 30) % 60) + 60) % 60 - 30
      const wx = ax + Math.sin(t * (0.3 + s * 0.4) + s * 50) * 1.8
      const wz = az + Math.cos(t * (0.25 + s * 0.35) + s * 31) * 1.8
      const wy = terrainHeight(wx, wz) + data.anchor[i * 3 + 1] + Math.sin(t * (0.6 + s) + s * 9) * 0.35
      let x = wx, y = wy, z = wz, f = 0
      if (data.targets && i < data.nTarget) {
        f = Math.min(Math.max((F.clock - data.delay[i]) / 2.4, 0), 1)
        f = f * f * (3 - 2 * f)
        const tx = data.targets[i * 3] + Math.sin(t * 1.3 + s * 20) * 0.025
        const ty = data.targets[i * 3 + 1] + Math.cos(t * 1.1 + s * 17) * 0.025
        const tz = data.targets[i * 3 + 2]
        x = wx + (tx - wx) * f
        y = wy + (ty - wy) * f + Math.sin(Math.PI * f) * 2.2
        z = wz + (tz - wz) * f
      }
      aForm[i] = f
      data.pos[i * 3] = x; data.pos[i * 3 + 1] = y; data.pos[i * 3 + 2] = z
    }
    geo.attributes.position.needsUpdate = true
    geo.attributes.aForm.needsUpdate = true

    // floating hearts drift up around the words
    const ha = Math.min(Math.max((F.clock - 2.6) / 1.5, 0), 1)
    hMat.uniforms.uAlpha.value = ha
    if (ha > 0) {
      for (let i = 0; i < N_FLOAT; i++) {
        const s = hData.seed[i]
        const life = (t * (0.08 + s * 0.06) + s) % 1
        const ang = s * 40
        hData.pos[i * 3] = F.center.x + Math.cos(ang) * (2 + s * 5) + Math.sin(t * 0.8 + s * 9) * 0.3
        hData.pos[i * 3 + 1] = F.center.y - 2.4 + life * 6
        hData.pos[i * 3 + 2] = F.center.z + Math.sin(ang) * (1 + s * 3)
      }
      hData.g.attributes.position.needsUpdate = true
    }
  })

  return (
    <>
      <points ref={pts} geometry={geo} material={mat} frustumCulled={false} />
      <points ref={hearts} geometry={hData.g} material={hMat} frustumCulled={false} />
    </>
  )
}
