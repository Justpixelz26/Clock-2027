/** The clock as a real object: 60 lit glass bars and 4 green blocks over a wet black floor.
 *  Every section of the page is the same bars in a different arrangement. Scrolling moves the camera and rebuilds them. */
import * as THREE from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export type Feed = { clock: string; gift: string; giftLeft: number; total: string; newYear: boolean; second: number };
export type Stop = "clock" | "gift" | "field" | "total" | "end";
const N = 60, DOTS = 4, GREEN = new THREE.Color("#2af48f"), WHITE = new THREE.Color("#ffffff");
const ON: Record<string, string> = { "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg", "-": "g", " ": "" };
/** Where segments a to g sit inside a digit 0.56 wide and 1 tall. Typed arrays: mixed whole and decimal numbers were misread by some browsers after optimisation. */
const KEYS = "abcdefg", SX = new Float32Array([0, 0.235, 0.235, 0, -0.235, -0.235, 0]), SY = new Float32Array([0.455, 0.2275, -0.2275, -0.455, -0.2275, 0.2275, 0]), TURNED = new Uint8Array([0, 1, 1, 0, 1, 1, 0]);
const UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), FLAT = new THREE.Quaternion();

class Shape {
  p = Array.from({ length: N }, () => new THREE.Vector3()); q = Array.from({ length: N }, () => new THREE.Quaternion()); s = new Float32Array(N); lit = new Float32Array(N); tint = new Float32Array(N);
  dp = Array.from({ length: DOTS }, () => new THREE.Vector3()); ds = new Float32Array(DOTS); n = 0; d = 0;
  reset() { this.n = this.d = 0; this.s.fill(0); this.lit.fill(0); this.tint.fill(0); this.ds.fill(0); return this; }
  bar(x: number, y: number, z: number, q: THREE.Quaternion, s: number, lit: number, tint = 0) { const i = this.n; if (i >= N) return; this.p[i].set(x, y, z); this.q[i].copy(q); this.s[i] = s; this.lit[i] = lit; this.tint[i] = tint; this.n++; }
  dot(x: number, y: number, s: number) { const i = this.d; if (i >= DOTS) return; this.dp[i].set(x, y, 0); this.ds[i] = s; this.d++; }
  /** A row of numbers, centred on x unless right-aligned to it. Unlit segments sit a little further back, like shutters. */
  digits(text: string, cx: number, base: number, size: number, tint = 0, right = false) {
    let w = -0.11; for (const c of text) w += c === ":" || c === "." ? 0.21 : 0.67;
    let x = right ? cx - w * size : cx - (w * size) / 2;
    for (const c of text) {
      if (c === ":" || c === ".") { const at = x + 0.05 * size; if (c === ":") { this.dot(at, base + 0.668 * size, size); this.dot(at, base + 0.332 * size, size); } else this.dot(at, base + 0.045 * size, size); x += 0.21 * size; continue; }
      const lit = ON[c] ?? ""; for (let k = 0; k < 7; k++) { const on = lit.indexOf(KEYS[k]) >= 0; this.bar(x + (0.28 + SX[k]) * size, base + (0.5 + SY[k]) * size, on ? 0.0001 : -0.055 * size, TURNED[k] ? UP : FLAT, size, on ? 1 : 0, tint); }
      x += 0.67 * size;
    }
    return w * size;
  }
  /** Bars not used by a shape wait under the floor, so they rise into the next one. */
  park() { for (let i = this.n; i < N; i++) { const a = i * 2.4; this.p[i].set(Math.cos(a) * 2.2, -0.7, Math.sin(a) * 1.2); this.q[i].copy(UP); this.s[i] = 0; } for (let i = this.d; i < DOTS; i++) this.dp[i].set(0, -0.6, 0); }
}
const hash = (i: number) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5; return x - Math.floor(x); };
const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
type View = { az: number; el: number; look: [number, number, number]; wide: number; tall: number; frac: number; x: number; y: number };

export function canDraw3D() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2")); } catch { return false; } }

export class Clock3D {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(26, 1, 0.1, 60); private fx: EffectComposer; private bloom: UnrealBloomPass; private floor: Reflector;
  private bars: THREE.InstancedMesh; private dots: THREE.InstancedMesh; private litA = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); private tintA = new THREE.InstancedBufferAttribute(new Float32Array(N), 1);
  private A = new Shape(); private B = new Shape(); private lit = new Float32Array(N); private z = new Float32Array(N); private tint = new Float32Array(N);
  private raf = 0; private last = 0; private w = 0; private h = 0; private ratio = 1; private slow = 0; private born = performance.now(); private at = 0; private turn = 0; private spin = 0; private grab: number | null = null; private mx = 0; private my = 0; private cx = 0; private cy = 0; private off = false;
  feed: Feed = { clock: "00:00:00", gift: "--:--", giftLeft: 0, total: "0.00", newYear: false, second: 0 };
  /** Section position: 0 is the first stop, 1.5 is halfway between the second and third. */
  where: () => number = () => 0;
  constructor(readonly canvas: HTMLCanvasElement, readonly stops: Stop[], readonly calm: boolean) {
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" })); r.setClearColor(0, 1); r.toneMapping = THREE.NoToneMapping;
    this.scene.environment = this.studio();
    // One bar: a mitred hexagon, machined with a small bevel.
    const L = 0.2275 - 0.0065, T = 0.0455, sh = new THREE.Shape(); sh.moveTo(-L, 0); sh.lineTo(-L + T, T); sh.lineTo(L - T, T); sh.lineTo(L, 0); sh.lineTo(L - T, -T); sh.lineTo(-L + T, -T); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.085, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelOffset: -0.007, bevelSegments: 3 }); g.translate(0, 0, -0.092); g.setAttribute("aLit", this.litA); g.setAttribute("aTint", this.tintA); this.litA.setUsage(THREE.DynamicDrawUsage); this.tintA.setUsage(THREE.DynamicDrawUsage);
    this.bars = new THREE.InstancedMesh(g, this.glass(true), N); this.bars.frustumCulled = false; this.scene.add(this.bars);
    const b = 0.0425, bs = new THREE.Shape(); bs.moveTo(-b, -b); bs.lineTo(b, -b); bs.lineTo(b, b); bs.lineTo(-b, b); bs.closePath();
    const dg = new THREE.ExtrudeGeometry(bs, { depth: 0.085, bevelEnabled: true, bevelThickness: 0.007, bevelSize: 0.007, bevelOffset: -0.007, bevelSegments: 3 }); dg.translate(0, 0, -0.092);
    this.dots = new THREE.InstancedMesh(dg, this.glass(false), DOTS); this.dots.frustumCulled = false; this.scene.add(this.dots);
    this.floor = this.water(); this.scene.add(this.floor);
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }); this.fx = new EffectComposer(r, target); this.fx.addPass(new RenderPass(this.scene, this.cam)); this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.08, 0.28, 0.85); this.fx.addPass(this.bloom); this.fx.addPass(new OutputPass());
    canvas.addEventListener("pointerdown", this.down); addEventListener("pointermove", this.move, { passive: true }); addEventListener("pointerup", this.up); addEventListener("pointercancel", this.up);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.onLost?.(); });
    this.frame(performance.now());
  }
  onLost?: () => void; onReady?: () => void;
  private down = (e: PointerEvent) => { this.grab = e.clientX; };
  private move = (e: PointerEvent) => { if (e.pointerType === "mouse") { this.mx = e.clientX / innerWidth - 0.5; this.my = e.clientY / innerHeight - 0.5; } if (this.grab !== null) { this.spin += (e.clientX - this.grab) * 0.0042; this.spin = Math.max(-1.1, Math.min(1.1, this.spin)); this.grab = e.clientX; } };
  private up = () => { this.grab = null; };
  /** Two long softboxes and a dim ceiling, so unlit glass still shows its edges. */
  private studio() {
    const s = new THREE.Scene(), box = (w: number, h: number, x: number, y: number, z: number, v: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    box(9, 0.7, 0, 6, 2, 9); box(0.6, 8, -7, 2, 3, 6); box(0.6, 8, 7, 1, 1, 4); box(14, 3, 0, 3, 9, 0.35);
    const p = new THREE.PMREMGenerator(this.r), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
  }
  private glass(bar: boolean) {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x0a0c0b, roughness: 0.24, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.95 });
    m.customProgramCacheKey = () => (bar ? "bar" : "dot");
    m.onBeforeCompile = (s) => {
      s.uniforms.uW = { value: WHITE }; s.uniforms.uG = { value: GREEN };
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${bar ? "attribute float aLit; attribute float aTint;" : ""} varying float vLit; varying float vTint; varying float vFront; varying vec3 vP;`).replace("#include <begin_vertex>", `#include <begin_vertex>\n vLit=${bar ? "aLit" : "1."}; vTint=${bar ? "aTint" : "1."}; vFront=normal.z; vP=position;`);
      // The light sits behind the front face. It is even in the middle, softer at the rim, and leaks a little through the sides.
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n uniform vec3 uW; uniform vec3 uG; varying float vLit; varying float vTint; varying float vFront; varying vec3 vP;").replace("#include <emissivemap_fragment>", `
        float face = smoothstep(.55,.98,vFront); float depth = clamp((vP.z+.092)/.092,0.,1.);
        totalEmissiveRadiance += mix(uW,uG,vTint) * vLit * (face*1.02 + (1.-face)*(.05+.42*depth*depth));`);
    };
    return m;
  }
  /** Reflection blurred by a rough, wet surface: stretched towards the viewer, broken up by fine grain, fading with distance. */
  private water() {
    const f = new Reflector(new THREE.PlaneGeometry(60, 60), { textureWidth: 512, textureHeight: 512, clipBias: 0.001, multisample: 0, shader: {
      name: "Water", uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: "uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv=textureMatrix*vec4(position,1.); vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: `uniform sampler2D tDiffuse; varying vec4 vUv; varying vec3 vW;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){ vec2 uv=vUv.xy/vUv.w; float wet=smoothstep(.25,.72,n(vW.xz*1.1)*.65+n(vW.xz*3.7+7.)*.35); vec2 w=(vec2(n(vW.xz*vec2(9.,26.)),n(vW.xz*vec2(11.,31.)+3.))-.5);
          float away=max(0.,vW.z+.1); float r=(.0035+.02*away)*mix(1.6,.6,wet); uv+=w*r*1.5; float j=h(gl_FragCoord.xy)-.5; vec3 c=vec3(0.); float t=0.;
          for(int i=0;i<13;i++){ float k=(float(i)-6.+j)/6.; float g=exp(-k*k*2.2); c+=texture2D(tDiffuse,uv+vec2(sin(float(i)*2.4)*r*.55,k*r*3.4)).rgb*g; t+=g; }
          c/=t; vec3 V=normalize(cameraPosition-vW); float fres=.16+.62*pow(1.-max(V.y,0.),3.); c=min(c,vec3(1.15))*fres*mix(.62,1.05,wet); c*=exp(-max(0.,away)*.55)*smoothstep(16.,5.,length(vW.xz)); gl_FragColor=vec4(c+(h(gl_FragCoord.xy+3.)-.5)*.006,1.); }`,
    } });
    f.rotation.x = -Math.PI / 2; return f;
  }
  private build(s: Shape, stop: Stop, tall: boolean, t: number) {
    const f = this.feed; s.reset();
    if (stop === "clock") { if (f.newYear) s.digits("20:27", 0, 0.1, 1); else if (tall) { const [h, m, x] = f.clock.split(":"); s.digits(`${h}:${m}`, 0, 1.24, 1); s.digits(`:${x}`, 1.39, 0.1, 1, 0, true); } else s.digits(f.clock, 0, 0.1, 1); }
    else if (stop === "gift") {
      s.digits(f.gift, 0, 0.1, 1);
      // The rest of the bars lie on the floor in front as a fuse. It burns down towards the draw.
      const left = N - s.n, q = FLAT.clone().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)).multiply(UP); for (let i = 0; i < left; i++) s.bar(-1.39 + (i / (left - 1)) * 2.78, 0.045, 0.62, q, 0.62, i / left < f.giftLeft ? 1 : 0, 1);
    } else if (stop === "field") {
      // One identical bar per wallet. The green one is only a picture of a draw: it moves on every two seconds.
      const pick = Math.floor(hash(Math.floor(t / 2)) * N), q = FLAT.clone().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5).multiply(UP); for (let i = 0; i < N; i++) { const c = i % 10, w = Math.floor(i / 10); s.bar((c - 4.5) * 0.34 + (w % 2) * 0.17 - 0.085, 0.24 + (i === pick ? 0.16 : 0), (w - 2.5) * -0.44, q, 1, i === pick ? 1 : 0.5 - w * 0.055, i === pick ? 1 : 0); }
    } else if (stop === "total") s.digits(f.total, 0, 0.1, 1, 1);
    else s.digits("20:27", 0, 0.1, 1);
    s.park();
  }
  private view(stop: Stop, tall: boolean): View {
    const nY = this.feed.newYear, low = innerHeight < 760;
    if (tall) switch (stop) {
      case "clock": return { az: -0.2, el: 0.075, look: [0, nY ? 0.55 : 1.12, 0], wide: 2.86, tall: nY ? 1.5 : 2.5, frac: 0.9, x: 0, y: nY ? 0.2 : 0.185 };
      case "gift": return { az: 0.3, el: 0.12, look: [0, 0.5, 0.2], wide: 2.95, tall: 1.6, frac: 0.86, x: 0, y: 0.27 };
      case "field": return { az: 0.42, el: 0.3, look: [0, 0.2, 0], wide: 3.9, tall: 2, frac: 0.95, x: 0, y: 0.29 };
      case "total": return { az: -0.3, el: 0.09, look: [0, 0.5, 0], wide: 2.4, tall: 1.4, frac: 0.78, x: 0, y: 0.25 };
      default: return { az: 0.12, el: 0.05, look: [0, 0.5, 0], wide: 2.9, tall: 1.4, frac: 0.88, x: 0, y: 0.1 };
    }
    switch (stop) {
      case "clock": return nY ? { az: -0.2, el: 0.06, look: [0, 0.52, 0], wide: 2.78, tall: 1.5, frac: low ? 0.5 : 0.6, x: 0, y: low ? 0.14 : 0.17 } : { az: -0.2, el: 0.06, look: [0, 0.52, 0], wide: 4.33, tall: 1.5, frac: low ? 0.74 : 0.88, x: 0.005, y: low ? 0.135 : 0.15 };
      case "gift": return { az: -0.5, el: 0.13, look: [0.05, 0.48, 0.1], wide: 2.9, tall: 1.9, frac: 0.47, x: 0.21, y: 0.02 };
      case "field": return { az: 0.5, el: 0.27, look: [0, 0.18, 0], wide: 4.1, tall: 2.2, frac: 0.5, x: -0.235, y: 0.0 };
      case "total": return { az: -0.42, el: 0.07, look: [0, 0.5, 0], wide: 2.4, tall: 1.5, frac: 0.43, x: 0.22, y: 0.03 };
      default: return { az: 0.16, el: 0.045, look: [0, 0.5, 0], wide: 2.78, tall: 1.4, frac: 0.72, x: 0, y: 0.06 };
    }
  }
  private fit(v: View) { const t = Math.tan((this.cam.fov * Math.PI) / 360), a = this.w / this.h; return Math.max(v.wide / 2 / (t * a * v.frac), v.tall / 2 / (t * 0.62)); }
  cover(on: boolean) { this.off = on; }
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame); if (this.off || document.hidden) { this.last = now; return; }
    const gap = (now - (this.last || now)) / 1000, dt = Math.min(0.05, gap), wide = Math.min(0.6, gap), cost = now - this.last; this.last = now;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    // Slow devices get fewer pixels, never a different scene.
    if (now - this.born > 2500) { this.slow = this.slow * 0.94 + cost * 0.06; if (this.slow > 27 && this.ratio > 0.8) { this.ratio = Math.max(0.8, this.ratio * 0.82); this.slow = 16; this.w = 0; } }
    if (w !== this.w || h !== this.h) {
      if (!this.w && !this.h) this.ratio = Math.min(devicePixelRatio || 1, w < 860 ? 2 : 1.75);
      this.w = w; this.h = h; this.cam.aspect = w / h; this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false); this.fx.setPixelRatio(this.ratio); this.fx.setSize(w, h); this.bloom.setSize((w * this.ratio) / 2, (h * this.ratio) / 2); const k = Math.min(1, this.ratio) * 0.7; this.floor.getRenderTarget().setSize(Math.round(w * k), Math.round(h * k));
    }
    const want = this.where(); this.at = this.calm ? Math.round(want) : this.at + (want - this.at) * (1 - Math.exp(-wide * 9)); if (Math.abs(want - this.at) < 0.0004) this.at = want;
    const i = Math.min(this.stops.length - 1, Math.floor(this.at)), j = Math.min(this.stops.length - 1, i + 1), f = this.at - i, tall = w / h < 0.86, t = now / 1000;
    this.build(this.A, this.stops[i], tall, t); this.build(this.B, this.stops[j], tall, t);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), tw = new THREE.Quaternion(), ax = new THREE.Vector3(), intro = this.calm ? 1 : (now - this.born) / 1700;
    const snap = 1 - Math.exp(-wide * 26), fade = 1 - Math.exp(-wide * 13), rise = 1 - Math.exp(-wide * 40);
    for (let b = 0; b < N; b++) {
      const r = hash(b), k = ease(f * 1.5 - r * 0.5), a = Math.sin(Math.PI * k), A = this.A, B = this.B;
      p.lerpVectors(A.p[b], B.p[b], k); const zt = p.z; p.y += a * (0.25 + 0.7 * hash(b + 90)); p.x += a * (hash(b + 40) - 0.5) * 1.5; p.z += a * (hash(b + 7) - 0.35) * 1.8;
      q.copy(A.q[b]).slerp(B.q[b], k); if (a > 0.001) { ax.set(hash(b + 3) - 0.5, hash(b + 5) - 0.5, hash(b + 8) - 0.5).normalize(); q.multiply(tw.setFromAxisAngle(ax, a * 2.4)); }
      const s = A.s[b] + (B.s[b] - A.s[b]) * k, lt = A.lit[b] + (B.lit[b] - A.lit[b]) * k, start = ease(intro * 1.7 - r * 0.7);
      this.z[b] += (zt - this.z[b]) * (f > 0.01 && f < 0.99 ? 1 : snap); p.z += this.z[b] - zt; this.lit[b] += (lt * start - this.lit[b]) * (lt > this.lit[b] ? rise : fade); this.tint[b] = A.tint[b] + (B.tint[b] - A.tint[b]) * k;
      m.compose(p, q, sc.setScalar(Math.max(1e-4, s))); this.bars.setMatrixAt(b, m); this.litA.array[b] = this.lit[b]; this.tintA.array[b] = this.tint[b];
    }
    for (let d = 0; d < DOTS; d++) { const k = ease(f * 1.3 - d * 0.07), a = Math.sin(Math.PI * k); p.lerpVectors(this.A.dp[d], this.B.dp[d], k); p.y += a * 0.6; p.z += a * (d % 2 ? 0.7 : -0.5); q.setFromAxisAngle(ax.set(0.6, 1, 0.2).normalize(), a * 3); m.compose(p, q, sc.setScalar(Math.max(1e-4, (this.A.ds[d] + (this.B.ds[d] - this.A.ds[d]) * k) * ease(intro * 1.5 - 0.3)))); this.dots.setMatrixAt(d, m); }
    this.bars.instanceMatrix.needsUpdate = this.dots.instanceMatrix.needsUpdate = this.litA.needsUpdate = this.tintA.needsUpdate = true;
    // Camera
    const e = ease(f), v = this.view(this.stops[i], tall), u = this.view(this.stops[j], tall), mix = (x: number, y: number) => x + (y - x) * e;
    if (this.grab === null) this.spin *= Math.exp(-dt * 1.6); this.turn += (this.spin - this.turn) * (1 - Math.exp(-dt * 10)); const s = 1 - Math.exp(-dt * 3.2); this.cx += (this.mx - this.cx) * s; this.cy += (this.my - this.cy) * s;
    const idle = this.calm ? 0 : Math.sin(t * 0.17) * 0.05, open = this.calm ? 0 : (1 - ease(intro * 0.8)), az = mix(v.az, u.az) + this.turn * -1 + idle - this.cx * 0.16 - open * 0.35, el = Math.max(0.025, mix(v.el, u.el) + this.cy * 0.045 + open * 0.05), dist = Math.exp(mix(Math.log(this.fit(v)), Math.log(this.fit(u)))) * (1 + Math.sin(Math.PI * e) * 0.1 + open * 0.12), L = [0, 1, 2].map((n) => mix(v.look[n], u.look[n]));
    this.cam.position.set(L[0] + Math.sin(az) * Math.cos(el) * dist, Math.max(0.08, L[1] + Math.sin(el) * dist), L[2] + Math.cos(az) * Math.cos(el) * dist); this.cam.lookAt(L[0], L[1], L[2]);
    this.cam.setViewOffset(w, h, -mix(v.x, u.x) * w, mix(v.y, u.y) * h, w, h);
    this.fx.render(dt); if (this.onReady) { this.onReady(); this.onReady = undefined; }
  };
  dispose() { cancelAnimationFrame(this.raf); removeEventListener("pointermove", this.move); removeEventListener("pointerup", this.up); removeEventListener("pointercancel", this.up); this.canvas.removeEventListener("pointerdown", this.down); this.fx.dispose(); this.floor.dispose(); this.r.dispose(); }
}
