import * as THREE from 'three'
import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { U, GLSL_COMMON } from './shared.js'
import { rng } from './world.js'

// 200,000 blades in tufts, in a tile that wraps around the camera so the meadow never ends.
const BLADES = 200000
const TILE = 62

export function Grass() {
  const { geo, mat } = useMemo(() => {
    const base = new THREE.InstancedBufferGeometry()
    // tapered 3-segment blade, y in [0,1]
    const v = [-0.5, 0, 0.5, 0, -0.32, 0.55, 0.32, 0.55, 0, 1]
    const pos = new Float32Array(15)
    for (let i = 0; i < 5; i++) { pos[i * 3] = v[i * 2]; pos[i * 3 + 1] = v[i * 2 + 1]; pos[i * 3 + 2] = 0 }
    base.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    base.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
    const off = new Float32Array(BLADES * 2)
    const data = new Float32Array(BLADES * 4)
    const R = rng(4242)
    let i = 0
    while (i < BLADES) {
      const tx = R() * TILE, tz = R() * TILE
      const n = 8 + Math.floor(R() * 10)
      const tuftH = 0.22 + R() * 0.4
      for (let k = 0; k < n && i < BLADES; k++, i++) {
        const a = R() * Math.PI * 2, r = Math.pow(R(), 0.7) * 0.2
        off[i * 2] = tx + Math.cos(a) * r
        off[i * 2 + 1] = tz + Math.sin(a) * r
        // blades fan outward from the centre of their tuft, outer ones lean further
        data[i * 4] = a + (R() - 0.5) * 0.9 // facing
        data[i * 4 + 1] = tuftH * (0.55 + R() * 0.7) * (R() < 0.06 ? 1.6 : 1) // height, a few long stragglers
        data[i * 4 + 2] = 0.15 + (r / 0.22) * 0.7 + R() * 0.25 // outward lean
        data[i * 4 + 3] = R() // random
      }
    }
    base.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 2))
    base.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4))
    base.instanceCount = BLADES
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...U },
      side: THREE.DoubleSide,
      vertexShader: GLSL_COMMON + /* glsl */ `
        attribute vec2 aOff; attribute vec4 aData;
        varying vec3 vW; varying float vY; varying float vR; varying vec3 vN; varying float vX;
        const float TILE=${TILE.toFixed(1)};
        void main(){
          vec2 c=uGrassC;
          vec2 wxz=aOff+floor((c-aOff)/TILE+0.5)*TILE;
          float dist=length(wxz-c);
          float fade=1.0-smoothstep(TILE*0.32,TILE*0.5,dist);
          float grow=clamp(uGrow*1.7-aData.w*0.7,0.,1.); grow=grow*grow*(3.-2.*grow);
          vec2 tm=terrainAndMask(wxz);
          float h=aData.y*fade*grow*(1.0-tm.y);
          float ang=aData.x;
          vec2 dir=vec2(cos(ang),sin(ang));
          vec2 side=vec2(dir.y,-dir.x);
          float y=position.y;
          float w=0.03*(0.6+aData.w*0.8);
          // wind: slow gusts rolling across the meadow plus a little flutter
          float gust=vnoise(wxz*0.06+vec2(uTime*0.35,uTime*0.12));
          float wind=(gust*1.3-0.25)*0.55+sin(uTime*2.6+wxz.x*0.9+aData.w*6.)*0.08;
          vec2 bend=dir*(aData.z*0.55)+vec2(0.8,0.35)*wind;
          // a twist so blades don't all present the same face
          float tw=(aData.w-0.5)*1.2*y;
          vec2 wdir=normalize(side*cos(tw)+dir*sin(tw));
          vec3 p=vec3(wdir.x*position.x*w, y*h, wdir.y*position.x*w);
          p.xz+=bend*y*y*h;
          p.y-=dot(bend,bend)*y*y*h*0.3;
          vec3 wp=vec3(wxz.x,tm.x,wxz.y)+p;
          vW=wp; vY=y; vR=aData.w; vX=position.x*2.;
          // rounded normal: faces along the bend, curved across the width
          vec3 face=normalize(vec3(-wdir.y,0.,wdir.x));
          vN=normalize(face*0.7+vec3(bend.x,1.0,bend.y)*0.6*(0.3+y));
          gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
        }`,
      fragmentShader: GLSL_COMMON + /* glsl */ `
        varying vec3 vW; varying float vY; varying float vR; varying vec3 vN; varying float vX;
        void main(){
          vec3 v=normalize(uCamPos-vW);
          vec3 n=normalize(vN);
          if(dot(n,v)<0.) n=-n;
          vec3 wn=normalize(cross(n,vec3(0.,1.,0.))+1e-4);
          n=normalize(n+wn*vX*0.45);
          // colour: patches of lush and paler grass, a few dry straw blades, lighter tips
          float patchN=vnoise(vW.xz*0.09);
          vec3 lush=mix(vec3(0.07,0.20,0.03),vec3(0.14,0.30,0.05),vR);
          vec3 pale=vec3(0.30,0.36,0.10);
          vec3 tipC=mix(lush*1.6,pale,patchN*0.7);
          float dry=step(0.93,fract(vR*13.7));
          tipC=mix(tipC,vec3(0.55,0.45,0.22),dry);
          vec3 root=vec3(0.025,0.06,0.015);
          vec3 c=mix(root,tipC,smoothstep(0.,0.85,pow(max(vY,1e-4),0.7)));
          // the midrib catches light; tufts are darker inside
          c*=0.9+0.15*(1.-abs(vX));
          float ao=0.35+0.65*smoothstep(0.,0.7,vY);
          float ndl=dot(n,uSunDir);
          vec3 amb=mix(uAmbBot,uAmbTop,n.y*0.5+0.5)*ao;
          vec3 col=c*(amb+uSunColor*max(ndl,0.)*(0.5+0.5*ao));
          // light glowing through blades when the sun is behind them
          float back=pow(max(dot(-v,uSunDir),0.),3.)*smoothstep(0.2,1.,vY);
          col+=c*vec3(0.9,1.0,0.5)*uSunColor*back*0.9;
          // soft waxy sheen
          vec3 hv=normalize(uSunDir+v);
          col+=uSunColor*pow(max(dot(n,hv),0.),24.)*0.12*vY*(1.-dry);
          gl_FragColor=vec4(fogIt(col,vW,1.),1.);
          #include <colorspace_fragment>
        }`,
    })
    return { geo: base, mat }
  }, [])
  return <mesh geometry={geo} material={mat} frustumCulled={false} />
}
