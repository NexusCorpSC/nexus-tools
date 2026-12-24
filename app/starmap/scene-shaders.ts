/** Les shaders de la Star Map (`scene.ts`) : ciel, planètes, anneaux. */

import { BIOME_GLSL } from "@/lib/star-map-biomes";

const NOISE = /* glsl */ `
float hash(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
`;

export const SKY_FRAGMENT =
  NOISE +
  /* glsl */ `
varying vec3 vDir; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC;
float stars(vec3 d, float scale, float thr){ vec3 c = floor(d*scale); float h = hash(c+11.0); if(h<thr) return 0.0;
  vec3 p = (c+0.5+0.35*(vec3(hash(c+1.0),hash(c+2.0),hash(c+3.0))-0.5))/scale; float dd = length(d-p)*scale; return smoothstep(0.5,0.0,dd)*(h-thr)/(1.0-thr); }
void main(){
  vec3 d = normalize(vDir);
  float band = exp(-pow(d.y*2.2 + 0.35*sin(d.x*2.0), 2.0));
  float n1 = fbm(d*2.2 + vec3(3.1,0.0,1.7));
  float n2 = fbm(d*4.5 + vec3(n1*1.6));
  float n3 = fbm(d*9.0 + n2);
  float neb = smoothstep(0.35, 0.95, n2) * (0.35 + 0.9*band);
  vec3 col = vec3(0.004,0.010,0.022);
  col += uA * neb * 0.55;
  col += uB * smoothstep(0.5, 1.0, n1*n2*1.9) * 0.55 * (0.4+band);
  col += uC * smoothstep(0.55, 0.9, n3) * neb * 0.7;
  float dust = smoothstep(0.45, 0.75, fbm(d*7.0+5.0));
  col *= 1.0 - 0.55*dust*band;
  col += vec3(0.75,0.85,1.0) * band * 0.035;
  float s = stars(d, 180.0, 0.985) + stars(d, 420.0, 0.992)*0.7 + stars(d, 900.0, 0.996)*0.5;
  col += vec3(0.9,0.95,1.0) * s * (1.0 - 0.6*dust*band);
  gl_FragColor = vec4(col, 1.0);
}`;

export const BODY_VERTEX = /* glsl */ `varying vec3 vN; varying vec3 vP; varying vec3 vW;
void main(){ vP = position; vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

/**
 * Un corps dont on a extrait le relief : sa texture, éclairée comme les
 * autres. Les UV de `SphereGeometry` tombent juste sur la carte : u = 0 à
 * la longitude −180°, puisque `toScene` envoie (x, y, z) du corps sur
 * (x, z, −y) de la scène.
 */
export const TEXTURED_VERTEX = /* glsl */ `varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv;
void main(){ vP = position; vUv = uv; vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

/**
 * `closeUp` va de 0 (le globe entier) à 1 (au ras du sol) : la nuit s'efface,
 * pour qu'un groupe d'avant-postes se lise quelle que soit l'heure, et un
 * grain discret remplace le flou d'une texture agrandie. `biome` : l'indice
 * du climat mis en avant, −1 pour aucun.
 */
export const TEXTURED_FRAGMENT =
  NOISE +
  BIOME_GLSL +
  /* glsl */ `
uniform sampler2D map; uniform vec3 starPos; uniform vec3 starCol; uniform vec3 atmo; uniform float closeUp; uniform float biome;
varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv;
void main(){
  vec3 col = texture2D(map, vUv).rgb;
  if (biome >= 0.0 && abs(biomeOf(col) - biome) > 0.5) {
    col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 0.25) * 0.38;
  }
  if (closeUp > 0.0) {
    float grain = (fbm(vP*160.0) - 0.47)*0.5 + (fbm(vP*620.0) - 0.47)*0.35;
    col *= 1.0 + closeUp*grain;
  }
  vec3 N = normalize(vN); vec3 L = normalize(starPos - vW); vec3 Vd = normalize(cameraPosition - vW);
  float d = dot(N,L); float diff = smoothstep(-0.08, 0.6, d);
  vec3 lit = col * (0.06 + 1.0*diff*starCol + 0.14*max(dot(N,Vd),0.0));
  lit = mix(lit, col*0.92, closeUp*0.85);
  float fr = pow(1.0 - max(dot(N,Vd),0.0), 3.0);
  lit += atmo * fr * (0.15 + 1.1*smoothstep(-0.3,0.5,d)) * (1.0 - 0.7*closeUp);
  gl_FragColor = vec4(lit, 1.0);
}`;

export const BODY_FRAGMENT =
  NOISE +
  /* glsl */ `
uniform vec3 r0; uniform vec3 r1; uniform vec3 r2; uniform vec3 patchCol; uniform vec3 cloudCol; uniform vec3 atmo;
uniform float gas; uniform float scale; uniform float swirl; uniform float bands; uniform float patchCover;
uniform float cloudCover; uniform float ice; uniform float lights; uniform float glow; uniform float seed;
uniform vec3 starPos; uniform vec3 starCol; uniform float closeUp;
varying vec3 vN; varying vec3 vP; varying vec3 vW;
vec3 ramp(float t){ return t < 0.5 ? mix(r0, r1, t*2.0) : mix(r1, r2, t*2.0-1.0); }
void main(){
  vec3 s = normalize(vP);
  // Les bandes : le motif s'écrase le long des parallèles.
  float stretch = max(gas, bands);
  vec3 q = vec3(s.x*(1.0-0.75*stretch), s.y*(1.0+5.0*stretch), s.z*(1.0-0.75*stretch))*scale + seed;
  vec3 w = vec3(fbm(q*0.9+1.7), fbm(q*0.9+8.3), fbm(q*0.9+4.1)) - 0.5;
  vec3 qq = q + w*swirl*2.5;
  float h = fbm(qq);
  float detail = fbm(qq*4.0+3.0);
  float fine = fbm(qq*14.0+7.0);
  vec3 col;
  if (gas > 0.5) {
    float b = sin(s.y*scale*5.0 + (h-0.5)*(2.0+swirl*12.0))*0.5 + 0.5;
    float t = clamp(mix(b, (h-0.25)*2.0, 0.4) + (detail-0.5)*0.35, 0.0, 1.0);
    col = ramp(smoothstep(0.0, 1.0, t));
  } else {
    col = ramp(clamp((h-0.3)/0.4 + (detail-0.5)*0.6, 0.0, 1.0));
  }
  // Une seconde matière en taches : mers, laves, plaques.
  float pm = 0.0;
  if (patchCover > 0.0) {
    float m = fbm(qq*1.1 + 11.0 + w*swirl) + (detail-0.5)*0.18;
    float thr = mix(0.62, 0.36, patchCover);
    pm = smoothstep(thr-0.012, thr+0.012, m);
    col = mix(col, patchCol*(0.88 + 0.24*detail), pm);
  }
  if (ice > 0.0) {
    float lat = abs(s.y) + (detail-0.5)*0.18;
    col = mix(col, vec3(0.94,0.96,0.99), smoothstep(ice, ice+0.05, lat));
  }
  float cm = 0.0;
  if (cloudCover > 0.0) {
    float c = fbm(vec3(s.x*3.0, s.y*6.0, s.z*3.0) + seed*1.3 + w*3.0);
    float thr = mix(0.72, 0.32, cloudCover);
    cm = smoothstep(thr-0.05, thr+0.1, c)*0.92;
    col = mix(col, cloudCol, cm);
  }
  col *= 0.9 + 0.2*fine;
  vec3 N = normalize(vN); vec3 L = normalize(starPos - vW); vec3 Vd = normalize(cameraPosition - vW);
  float d = dot(N,L); float diff = smoothstep(-0.08, 0.6, d); float dark = 1.0 - smoothstep(-0.2, 0.15, d);
  vec3 lit = col * (0.045 + 1.05*diff*starCol + 0.16*max(dot(N,Vd),0.0));
  lit = mix(lit, col*0.92, closeUp*0.85);
  if (lights > 0.0) {
    float city = smoothstep(0.58, 0.72, fbm(s*38.0 + seed)) * smoothstep(0.35, 0.6, fbm(s*6.0 + seed*2.0));
    lit += vec3(1.0,0.78,0.45) * city * lights * (1.0-pm) * (1.0-cm) * dark * 1.4;
  }
  lit += patchCol * pm * glow * (0.35 + 0.9*dark) * (0.6 + 0.8*detail);
  float fr = pow(1.0 - max(dot(N,Vd),0.0), 3.0);
  lit += atmo * fr * (0.15 + 1.1*smoothstep(-0.3,0.5,d));
  gl_FragColor = vec4(lit, 1.0);
}`;

export const RING_VERTEX = /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

export const RING_FRAGMENT =
  NOISE +
  /* glsl */ `
uniform vec3 color; uniform vec3 starCol; uniform float inner; uniform float outer; uniform float opacity; uniform float seed;
varying vec3 vP;
void main(){
  float t = (length(vP.xy) - inner) / (outer - inner);
  float rings = 0.35 + 0.65*noise(vec3(t*48.0, seed, 0.0)) * (0.6 + 0.4*noise(vec3(t*160.0, seed, 3.0)));
  float edge = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.82, t);
  gl_FragColor = vec4(color * (0.45 + 0.65*starCol) * (0.75 + 0.5*rings), opacity * edge * rings);
}`;
