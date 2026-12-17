import * as THREE from 'three'
import { MAX_PONDS, sunElev, smooth } from './world.js'

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uAmbTop: { value: new THREE.Color() },
  uAmbBot: { value: new THREE.Color() },
  uFogColor: { value: new THREE.Color() },
  uFogNear: { value: 25 },
  uFogFar: { value: 120 },
  uNight: { value: 0 },
  uGrow: { value: 1 },
  uCamPos: { value: new THREE.Vector3() },
  uGrassC: { value: new THREE.Vector2() },
  uPonds: { value: Array.from({ length: MAX_PONDS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uPondCount: { value: 0 },
}
// sky-only
export const SKY = {
  uZen: { value: new THREE.Color() },
  uHor: { value: new THREE.Color() },
  uSunReal: { value: new THREE.Vector3() },
  uMoonDir: { value: new THREE.Vector3() },
  uGlow: { value: new THREE.Color() },
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uAmbTop; uniform vec3 uAmbBot;
uniform vec3 uFogColor; uniform float uFogNear; uniform float uFogFar; uniform float uNight; uniform float uGrow;
uniform vec3 uCamPos; uniform vec2 uGrassC; uniform vec4 uPonds[${MAX_PONDS}]; uniform int uPondCount;
float baseHeight(vec2 p){ float x=p.x, z=p.y; float h=0.;
  h+=2.2*sin(x*0.031+0.7)*cos(z*0.027-0.4);
  h+=1.1*sin(x*0.067+z*0.043+1.9);
  h+=0.45*sin(x*0.13-z*0.11+0.3)*cos(z*0.15+x*0.05);
  h+=9.0*(1.0-exp(-(x*x+z*z)/3600.0));
  return h; }
float terrainHeight(vec2 p){ float h=baseHeight(p);
  for(int i=0;i<${MAX_PONDS};i++){ if(i>=uPondCount) break; vec4 pd=uPonds[i];
    float d=length(p-pd.xy); if(d<pd.z){ float k=1.0-smoothstep(pd.z*0.55,pd.z,d); h=mix(h,pd.w-0.6,k);} }
  return h; }
float pondMask(vec2 p){ float m=0.;
  for(int i=0;i<${MAX_PONDS};i++){ if(i>=uPondCount) break; vec4 pd=uPonds[i];
    m=max(m,1.0-smoothstep(pd.z*0.6,pd.z*0.85,length(p-pd.xy))); }
  return m; }
// height + water mask in one pass (used by grass)
vec2 terrainAndMask(vec2 p){ float h=baseHeight(p); float m=0.;
  for(int i=0;i<${MAX_PONDS};i++){ if(i>=uPondCount) break; vec4 pd=uPonds[i];
    float d=length(p-pd.xy); if(d<pd.z){ float k=1.0-smoothstep(pd.z*0.55,pd.z,d); h=mix(h,pd.w-0.6,k);
      m=max(m,1.0-smoothstep(pd.z*0.6,pd.z*0.85,d)); } }
  return vec2(h,m); }
float hash21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
vec3 lightIt(vec3 n){ float sd=max(dot(n,uSunDir),0.); vec3 amb=mix(uAmbBot,uAmbTop,n.y*0.5+0.5); return amb+uSunColor*sd; }
vec3 fogIt(vec3 c, vec3 wp, float amt){ float d=distance(wp,uCamPos); return mix(c,uFogColor,smoothstep(uFogNear,uFogFar,d)*amt); }
`

const C = (h) => new THREE.Color(h)
const KEYS = [
  { e: -0.3, zen: C('#030716'), hor: C('#13275e'), amb: C('#4a64b8'), glow: C('#000000') },
  { e: -0.13, zen: C('#081238'), hor: C('#2a3f82'), amb: C('#5068b0'), glow: C('#20205a') },
  { e: -0.05, zen: C('#1c2560'), hor: C('#b4566c'), amb: C('#5a4c84'), glow: C('#ff4a50') },
  { e: 0.03, zen: C('#33498f'), hor: C('#ff8a48'), amb: C('#a8748a'), glow: C('#ff6a30') },
  { e: 0.15, zen: C('#4876c0'), hor: C('#ffce8a'), amb: C('#c8a88a'), glow: C('#ffb460') },
  { e: 0.45, zen: C('#3a7fd9'), hor: C('#bcdff5'), amb: C('#a6c6e6'), glow: C('#fff0d0') },
]
const tmp = new THREE.Color()
function pal(e, key, out) {
  if (e <= KEYS[0].e) return out.copy(KEYS[0][key])
  for (let i = 1; i < KEYS.length; i++) {
    if (e <= KEYS[i].e) {
      const t = (e - KEYS[i - 1].e) / (KEYS[i].e - KEYS[i - 1].e)
      return out.copy(KEYS[i - 1][key]).lerp(KEYS[i][key], t)
    }
  }
  return out.copy(KEYS[KEYS.length - 1][key])
}

const sunCol = C('#ffe2b0'), moonCol = C('#7f9cff')
export function sunDir(tod, v) {
  const th = ((tod - 6) / 12) * Math.PI
  return v.set(0.35, Math.sin(th) * 0.9, -Math.cos(th)).normalize()
}
export function moonDir(tod, v) {
  let h = tod < 12 ? tod + 24 : tod
  const th = ((h - 18.6) / 12) * Math.PI
  return v.set(0.62, Math.sin(th) * 0.8, -Math.cos(th)).normalize()
}

const sd = new THREE.Vector3(), md = new THREE.Vector3()
export function applySky(tod) {
  const e = sunElev(tod)
  sunDir(tod, sd)
  moonDir(tod, md)
  const night = smooth(0.0, -0.17, e) // careful: smooth handles reversed edges
  pal(e, 'zen', SKY.uZen.value)
  pal(e, 'hor', SKY.uHor.value)
  pal(e, 'glow', SKY.uGlow.value)
  pal(e, 'amb', tmp)
  const sunI = smooth(-0.05, 0.12, e) * 1.25
  const moonUp = smooth(-0.05, 0.15, md.y)
  const moonI = night * 0.9 * moonUp
  U.uSunColor.value.copy(sunCol).lerp(SKY.uGlow.value, 0.55 * (1 - smooth(0.1, 0.4, e))).multiplyScalar(sunI)
  U.uSunColor.value.add(tmp.clone().copy(moonCol).multiplyScalar(moonI))
  U.uSunDir.value.copy(sd).multiplyScalar(sunI + 0.001).addScaledVector(md, moonI).normalize()
  U.uAmbTop.value.copy(tmp).multiplyScalar(0.55 + 0.1 * night)
  U.uAmbBot.value.copy(tmp).multiplyScalar(0.25)
  U.uFogColor.value.copy(SKY.uHor.value).lerp(SKY.uZen.value, 0.25)
  U.uFogNear.value = 28 - 12 * night
  U.uFogFar.value = 125 - 40 * night
  U.uNight.value = night
  SKY.uSunReal.value.copy(sd)
  SKY.uMoonDir.value.copy(md)
  return night
}
