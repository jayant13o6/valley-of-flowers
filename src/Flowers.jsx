import * as THREE from 'three'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { U, GLSL_COMMON } from './shared.js'
import { S, SPECIES, LOTUS, RAD, CHUNK, MAX_PONDS, chunkInfo, terrainHeight } from './world.js'
import { buildFlower } from './flowerGeo.js'

const CAP = 25 * 38

// petal look per species: reference colour, two colour variants found in real gardens,
// vein count and strength, velvet sheen, gloss
const LOOK = {
  rose: { main: '#d4142f', alt: ['#f27aa0', '#f6e6d4'], veins: 9, vein: 0.12, sheen: 0.45, spec: 0.15 },
  peony: { main: '#fbd3e0', alt: ['#ff8a8a', '#fff4f0'], veins: 14, vein: 0.1, sheen: 0.2, spec: 0.1 },
  tulip: { main: '#ff4a1c', alt: ['#ffc21a', '#ff6fae'], veins: 12, vein: 0.08, sheen: 0.1, spec: 0.5 },
  ranunculus: { main: '#ffc4a6', alt: ['#ff8fb8', '#fff0d6'], veins: 8, vein: 0.1, sheen: 0.15, spec: 0.25 },
  marigold: { main: '#ffb000', alt: ['#ffd21a', '#e85400'], veins: 10, vein: 0.18, sheen: 0.25, spec: 0.1 },
  lotus: { main: '#ff5c9e', alt: ['#fff6fa', '#ff7fb6'], veins: 16, vein: 0.18, sheen: 0.1, spec: 0.2 },
  lavender: { main: '#a08ae6', alt: ['#b9a3ef', '#8f7ad8'], veins: 2, vein: 0.05, sheen: 0.3, spec: 0.05 },
  mogra: { main: '#ffffff', alt: ['#ffffff', '#fffbee'], veins: 7, vein: 0.07, sheen: 0.1, spec: 0.45 },
  chrysanthemum: { main: '#f5a3d4', alt: ['#ffd24a', '#f4f0ff'], veins: 3, vein: 0.12, sheen: 0.2, spec: 0.15 },
}

function makeMaterial(sp) {
  const lk = LOOK[sp.key]
  return new THREE.ShaderMaterial({
    uniforms: {
      ...U,
      uGlowCol: { value: new THREE.Color(sp.night) },
      uMain: { value: new THREE.Color(lk.main) },
      uAltA: { value: new THREE.Color(lk.alt[0]) },
      uAltB: { value: new THREE.Color(lk.alt[1]) },
      uLook: { value: new THREE.Vector4(lk.veins, lk.vein, lk.sheen, lk.spec) },
    },
    side: THREE.DoubleSide,
    vertexColors: true,
    vertexShader: GLSL_COMMON + /* glsl */ `
      attribute float aKind; attribute float aH; attribute vec4 aInst; attribute vec2 aUV; attribute float aAO;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vKind; varying vec4 vI; varying float vH; varying vec2 vUV; varying float vAO;
      void main(){
        float born=smoothstep(aInst.w,aInst.w+1.4,uTime);
        vec3 p=position*born;
        float gust=0.6+0.4*sin(uTime*0.45+aInst.x*3.);
        float sw=(sin(uTime*1.3+aInst.x*40.)*0.06+sin(uTime*2.3+aInst.x*13.)*0.025)*gust;
        p.x+=sw*aH*aH; p.z+=sw*0.6*aH*aH;
        vec4 wp=modelMatrix*instanceMatrix*vec4(p,1.);
        vN=mat3(modelMatrix)*mat3(instanceMatrix)*normal;
        vW=wp.xyz; vCol=color*aInst.y; vKind=aKind; vI=aInst; vH=aH; vUV=aUV; vAO=aAO;
        gl_Position=projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: GLSL_COMMON + /* glsl */ `
      uniform vec3 uGlowCol, uMain, uAltA, uAltB; uniform vec4 uLook;
      varying vec3 vCol; varying vec3 vN; varying vec3 vW; varying float vKind; varying vec4 vI; varying float vH; varying vec2 vUV; varying float vAO;
      float luma(vec3 c){ return dot(c,vec3(0.2126,0.7152,0.0722)); }
      void main(){
        vec3 n=dot(vN,vN)>1e-8?normalize(vN):vec3(0.,1.,0.); if(!gl_FrontFacing) n=-n;
        vec3 v=normalize(uCamPos-vW);
        vec3 L=uSunDir;
        float u=vUV.x, w=vUV.y;
        bool isPetal=vKind>0.5&&vKind<1.5;
        bool isLeaf=vKind>2.5;
        vec3 base=vCol;
        float ao=vAO;
        float thin=0.25, spec=0.08, sheen=0., vein=0.;
        if(isPetal){
          // colour variants: some plants in every bed bloom in a different colour
          float pick=fract(vI.x*7.31);
          vec3 alt=pick<0.22?uAltA:(pick<0.4?uAltB:vec3(-1.));
          if(alt.x>=0.){ float k=clamp(luma(base)/max(luma(uMain),0.02),0.25,1.5); base=mix(base,alt*k,0.92); }
          // veins running from the base to the tip, fading toward the edge
          float vv=abs(sin(w*uLook.x*1.5708+sin(u*5.+vI.x*9.)*0.35));
          vein=1.-smoothstep(0.,0.22,vv);
          base*=1.-uLook.y*vein*(0.35+0.65*(1.-u));
          // lighter, thinner margins; tiny tissue mottling
          base*=1.+0.14*smoothstep(0.65,1.,abs(w))*u;
          base*=0.92+0.12*vnoise(vec2(u*14.,w*22.)+vI.x*40.);
          thin=0.85; spec=uLook.w; sheen=uLook.z;
        } else if(isLeaf){
          // midrib and side veins
          float mid=1.-smoothstep(0.,0.1,abs(w));
          float side=1.-smoothstep(0.,0.12,abs(fract(u*6.-abs(w)*1.3)-0.5));
          base*=1.+0.45*mid+0.12*side*(1.-mid);
          base*=0.9+0.15*vnoise(vec2(u*9.,w*9.)+vI.x*20.);
          thin=0.55; spec=0.35;
        } else if(vKind>1.5){
          base*=0.85+0.3*vnoise(vW.xz*400.+vW.y*300.);
          spec=0.2;
        }
        float ndl=dot(n,L);
        vec3 amb=mix(uAmbBot,uAmbTop,n.y*0.5+0.5)*ao;
        vec3 diff=uSunColor*max(ndl,0.)*(0.45+0.55*ao);
        // light passing through thin tissue, strongest when you look toward the sun
        float back=max(-ndl,0.)*(0.35+0.65*pow(max(dot(-v,L),0.),2.));
        vec3 trans=uSunColor*back*thin*(0.5+0.5*ao);
        vec3 lit=base*(amb+diff)+base*base*trans*1.6;
        vec3 h=normalize(L+v);
        lit+=uSunColor*pow(max(dot(n,h),0.),isLeaf?28.:16.)*spec*ao*0.6;
        // velvet: soft sheen at grazing angles (rose petals)
        float fres=pow(1.-abs(dot(n,v)),3.);
        lit+=base*sheen*fres*(uAmbTop+uSunColor*0.5)*0.9;

        // night twin: a wave sweeps out from the centre, each flower turns into its glowing self
        float d=vI.z;
        float nf=smoothstep(d,d+0.22,uNight);
        float pulse=0.78+0.22*sin(uTime*1.8+vI.x*30.);
        float rim=pow(1.-abs(dot(n,v)),2.);
        vec3 glow;
        if(vKind>1.5&&vKind<2.5) glow=mix(uGlowCol,vec3(1.),0.65)*3.2;
        else if(isPetal) glow=uGlowCol*(1.1+1.6*rim)*(0.55+0.45*u+0.3*vH)*(0.75+0.25*(1.-vein));
        else glow=mix(vec3(0.05,0.35,0.3),uGlowCol,0.25)*0.35*vH;
        float flash=smoothstep(0.,0.5,nf)*(1.-smoothstep(0.5,1.,nf))*1.5;
        vec3 night=glow*pulse+lit*0.25+uGlowCol*flash;
        vec3 col=mix(lit,night,nf);
        float fogAmt=mix(1.,0.55,nf*step(0.5,vKind)*step(vKind,2.5));
        gl_FragColor=vec4(max(fogIt(col,vW,fogAmt),0.),1.);
        #include <colorspace_fragment>
      }`,
  })
}

export function Flowers() {
  const meshes = useRef([])
  const items = useMemo(
    () =>
      SPECIES.map((sp) => {
        const geo = buildFlower(sp.key)
        const inst = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)
        inst.setUsage(THREE.DynamicDrawUsage)
        geo.setAttribute('aInst', inst)
        return { geo, mat: makeMaterial(sp) }
      }),
    []
  )
  const state = useRef({ key: '', births: new Map() })
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  const q = useMemo(() => new THREE.Quaternion(), [])
  const e = useMemo(() => new THREE.Euler(), [])
  const v = useMemo(() => new THREE.Vector3(), [])
  const sc = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ clock }) => {
    const [wx, wz] = S.windowCenter
    const key = wx + ',' + wz + ',' + S.replayId
    if (key === state.current.key) return
    const first = !state.current.key.endsWith(',' + S.replayId)
    state.current.key = key
    const now = clock.elapsedTime
    const births = first ? new Map() : state.current.births
    const nb = new Map()
    // collect chunks + ponds
    const chunks = []
    for (let dz = -RAD; dz <= RAD; dz++) for (let dx = -RAD; dx <= RAD; dx++) chunks.push(chunkInfo(wx + dx, wz + dz))
    S.ponds = chunks.filter((c) => c.pond).map((c) => c.pond).slice(0, MAX_PONDS)
    S.ponds.forEach((p, i) => U.uPonds.value[i].set(p.x, p.z, p.r, p.level))
    U.uPondCount.value = S.ponds.length
    S.drifts = chunks.flatMap((c) => c.drifts)
    S.chunks = chunks
    const cxw = wx * CHUNK, czw = wz * CHUNK
    const counts = new Array(9).fill(0)
    for (const c of chunks) {
      const k = c.cx + ',' + c.cz
      const birth = births.has(k) ? births.get(k) : first ? now + 1.5 + Math.hypot(c.cx - wx, c.cz - wz) * 1.1 : now
      nb.set(k, birth)
      for (const f of c.flowers) {
        const i = counts[f.sp]++
        const mesh = meshes.current[f.sp]
        let y
        if (f.sp === LOTUS && c.pond) {
          // float lotus on the water
          const a = Math.atan2(f.z - c.pond.z, f.x - c.pond.x)
          const r = Math.min(Math.hypot(f.x - c.pond.x, f.z - c.pond.z), 2.5)
          f.x = c.pond.x + Math.cos(a) * r; f.z = c.pond.z + Math.sin(a) * r
          y = c.pond.level + 0.01
        } else y = terrainHeight(f.x, f.z) - 0.02
        e.set(f.tilt, f.rot, f.tilt * 0.6)
        q.setFromEuler(e)
        const s = f.scale * (f.sp === LOTUS ? 1.6 : 1.55)
        m4.compose(v.set(f.x, y, f.z), q, sc.set(s, s, s))
        mesh.setMatrixAt(i, m4)
        const dist = Math.hypot(f.x - cxw, f.z - czw)
        const delay = 0.04 + 0.5 * Math.min(dist / 45, 1) + f.seed * 0.12
        items[f.sp].geo.attributes.aInst.setXYZW(i, f.seed, f.bright, delay, birth)
      }
    }
    state.current.births = nb
    items.forEach((it, s) => {
      const mesh = meshes.current[s]
      mesh.count = counts[s]
      mesh.instanceMatrix.needsUpdate = true
      it.geo.attributes.aInst.needsUpdate = true
    })
  })

  return items.map((it, i) => (
    <instancedMesh key={i} ref={(m) => (meshes.current[i] = m)} args={[it.geo, it.mat, CAP]} frustumCulled={false} />
  ))
}
