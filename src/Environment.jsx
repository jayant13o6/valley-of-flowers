import * as THREE from 'three'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { U, SKY, GLSL_COMMON } from './shared.js'
import { S, MAX_PONDS } from './world.js'

/* ---------------- Sky dome: gradient, sun, moon, stars, clouds ---------------- */
export function Sky() {
  const ref = useRef()
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...U, ...SKY },
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main(){ vec4 wp=modelMatrix*vec4(position,1.); vDir=wp.xyz-cameraPosition;
            gl_Position=projectionMatrix*viewMatrix*wp; gl_Position.z=gl_Position.w; }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uZen, uHor, uSunReal, uMoonDir, uGlow; uniform float uNight, uTime;
          varying vec3 vDir;
          float h3(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
          float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            float a=h3(vec3(i,1.)), b=h3(vec3(i+vec2(1,0),1.)), c=h3(vec3(i+vec2(0,1),1.)), d=h3(vec3(i+vec2(1,1),1.));
            return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
          float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*n2(p); p*=2.03; a*=.5; } return s; }
          void main(){
            vec3 d=normalize(vDir);
            float y=max(d.y,0.);
            y=max(y,1e-4); vec3 col=mix(uHor,uZen,pow(y,0.45));
            // horizon glow toward the sun
            float sd=max(dot(d,uSunReal),0.);
            col+=uGlow*pow(sd,6.)*0.55*(1.-pow(y,0.6));
            col+=uGlow*pow(sd,64.)*0.6;
            // sun disc
            col+=vec3(1.0,0.85,0.6)*smoothstep(0.9993,0.9997,sd)*6.0*step(-0.02,uSunReal.y);
            // clouds
            vec2 cp=d.xz/(d.y+0.12)*1.6+vec2(uTime*0.004,0.);
            float cl=smoothstep(0.52,0.85,fbm(cp))*smoothstep(0.02,0.25,d.y);
            vec3 cc=mix(uHor*1.15+uGlow*0.25, uZen*0.6, uNight);
            col=mix(col,cc,cl*0.75);
            // stars
            vec3 sp=d*260.; vec3 cell=floor(sp); float hs=h3(cell);
            float tw=0.6+0.4*sin(uTime*2.5+hs*80.);
            float st=step(0.9955,hs)*smoothstep(0.6,0.05,length(fract(sp)-0.5))*tw;
            st+=step(0.9993,hs)*1.5;
            col+=vec3(0.85,0.9,1.0)*st*uNight*smoothstep(0.0,0.15,d.y)*(1.-cl)*2.2;
            // milky band
            float band=uNight<0.05?0.:exp(-pow(dot(d,normalize(vec3(0.6,0.2,0.75)))*5.,2.))*fbm(d.xy*6.+3.);
            col+=vec3(0.35,0.4,0.75)*band*0.25*uNight*smoothstep(0.0,0.3,d.y);
            // moon
            float md=dot(d,uMoonDir);
            float disc=smoothstep(0.99945,0.99965,md);
            vec2 mp=(d-uMoonDir*md).xy*60.;
            float crater=0.82+0.18*n2(mp*4.+2.);
            col=mix(col,vec3(1.0,0.97,0.9)*2.4*crater,disc*smoothstep(-0.03,0.05,uMoonDir.y));
            col+=vec3(0.55,0.65,1.0)*pow(max(md,0.),300.)*0.6*uNight;
            col+=vec3(0.45,0.55,1.0)*pow(max(md,0.),20.)*0.12*uNight;
            if(d.y<0.) col=mix(uHor,uHor*0.5,smoothstep(0.,-0.3,d.y));
            gl_FragColor=vec4(col,1.);
            #include <colorspace_fragment>
          }`,
      }),
    []
  )
  useFrame(({ camera }) => ref.current.position.copy(camera.position))
  return (
    <mesh ref={ref} material={mat} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[900, 48, 24]} />
    </mesh>
  )
}

/* ---------------- Terrain: endless shader-displaced ground ---------------- */
export function Terrain() {
  const ref = useRef()
  const SIZE = 560, SEG = 230
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...U },
        vertexShader: GLSL_COMMON + /* glsl */ `
          varying vec3 vW; varying vec3 vN;
          void main(){ vec4 wp=modelMatrix*vec4(position,1.);
            float h=terrainHeight(wp.xz); wp.y=h;
            float e=0.7; float hx=terrainHeight(wp.xz+vec2(e,0.)), hz=terrainHeight(wp.xz+vec2(0.,e));
            vN=normalize(vec3(h-hx,e,h-hz)); vW=wp.xyz;
            gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: GLSL_COMMON + /* glsl */ `
          varying vec3 vW; varying vec3 vN;
          void main(){
            // turf: large lush/pale patches, then fine matted grass, thatch and bits of soil
            float n=vnoise(vW.xz*0.09)*0.6+vnoise(vW.xz*0.6)*0.4;
            float fine=vnoise(vW.xz*7.)*0.5+vnoise(vW.xz*23.)*0.5;
            vec3 g1=vec3(0.05,0.13,0.025), g2=vec3(0.13,0.25,0.045);
            vec3 c=mix(g1,g2,n)*(0.75+0.45*fine);
            float thatch=smoothstep(0.62,0.85,vnoise(vW.xz*3.1+7.));
            c=mix(c,vec3(0.20,0.17,0.08),thatch*0.45);
            float soil=smoothstep(0.7,0.9,vnoise(vW.xz*1.3+3.))*0.5;
            c=mix(c,vec3(0.11,0.08,0.05),soil);
            float pm=pondMask(vW.xz);
            c=mix(c,vec3(0.09,0.07,0.04),smoothstep(0.0,0.6,pm));
            vec3 col=c*lightIt(normalize(vN));
            gl_FragColor=vec4(fogIt(col,vW,1.),1.);
            #include <colorspace_fragment>
          }`,
      }),
    []
  )
  useFrame(({ camera }) => {
    const cell = SIZE / SEG
    ref.current.position.set(Math.round(camera.position.x / cell) * cell, 0, Math.round(camera.position.z / cell) * cell)
  })
  return <mesh ref={ref} geometry={geo} material={mat} frustumCulled={false} />
}

/* ---------------- Water discs for lotus ponds ---------------- */
export function Water() {
  const ref = useRef()
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { ...U, ...SKY },
        transparent: true,
        vertexShader: /* glsl */ `
          varying vec3 vW;
          void main(){ vec4 wp=modelMatrix*instanceMatrix*vec4(position,1.); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: GLSL_COMMON + /* glsl */ `
          uniform vec3 uZen, uHor, uSunReal, uMoonDir, uGlow; varying vec3 vW;
          void main(){
            vec3 v=normalize(uCamPos-vW);
            vec2 q=vW.xz*1.3;
            float rip=1.0-smoothstep(8.,45.,distance(uCamPos,vW));
            vec3 n=normalize(vec3(rip*(sin(q.x+uTime*1.1)*0.05+sin(q.y*1.7-uTime)*0.04), 1.0, rip*(cos(q.y+uTime*0.9)*0.05+sin(q.x*2.1+uTime*1.3)*0.03)));
            float fr=pow(1.-max(dot(v,n),0.),3.);
            vec3 r=reflect(-v,n);
            vec3 sky=mix(uHor,uZen,pow(max(r.y,0.),1.6));
            vec3 deep=vec3(0.015,0.05,0.05)*(uAmbTop+0.2);
            vec3 col=mix(deep,sky*0.85,0.25+0.7*fr);
            col+=uGlow*pow(max(dot(r,uSunReal),0.),200.)*3.0*(1.-uNight);
            col+=vec3(0.8,0.85,1.)*pow(max(dot(r,uMoonDir),0.),400.)*2.0*uNight;
            gl_FragColor=vec4(fogIt(col,vW,1.),0.93);
            #include <colorspace_fragment>
          }`,
      }),
    []
  )
  const geo = useMemo(() => {
    const g = new THREE.CircleGeometry(1, 48)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  const last = useRef('')
  const m4 = useMemo(() => new THREE.Matrix4(), [])
  useFrame(() => {
    const key = S.ponds.map((p) => p.x.toFixed(1) + p.z.toFixed(1)).join('|')
    if (key === last.current) return
    last.current = key
    const mesh = ref.current
    S.ponds.forEach((p, i) => {
      m4.makeScale(p.r * 0.9, 1, p.r * 0.9).setPosition(p.x, p.level, p.z)
      mesh.setMatrixAt(i, m4)
    })
    mesh.count = S.ponds.length
    mesh.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, mat, MAX_PONDS]} frustumCulled={false} />
}
