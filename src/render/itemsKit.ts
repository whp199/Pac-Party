// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Building kit for sweets, gremlins and props: many small coloured parts are merged into a single
 * geometry, so that a whole cake costs one draw call plus one for its ink outline.
 *
 * Every vertex carries `aFx`: x = strength of the sugary highlight, y = how much it glows by itself,
 * z = a tag that a material may use (tint this part, keep the face off it, ...).
 */
import * as THREE from 'three';
import { toon, type ToonMaterial, type ToonOptions } from './toon';

export type Vec3 = readonly [number, number, number];
export type Paint = THREE.ColorRepresentation | ((p: THREE.Vector3, out: THREE.Color) => void);

export const TAU = Math.PI * 2;
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
export const smooth = (a: number, b: number, x: number): number => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** 0 -> 1 with a little overshoot, for everything that pops in. */
export const popIn = (x: number): number => {
  const k = clamp01(x) - 1;
  return 1 + 2.9 * k * k * k + 1.9 * k * k;
};
/** Ink colour for sweets: warmer than the default ink of the characters. */
export const SWEET_INK = '#5a2742';

// ------------------------------------------------------------------------------------------ surfaces

/**
 * A closed-looking surface from f(u, v), u and v in 0..1. With `wrap` the seam at u = 0 is welded; a row
 * that shrinks to a point becomes one vertex. Normals are smooth and always point outwards.
 */
export function surface(
  nu: number, nv: number, f: (u: number, v: number, out: THREE.Vector3) => void, wrap = true,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const rows: number[][] = [];
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const r = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    f(0, v, p); f(0.37, v, q); f(0.71, v, r);
    const pole = p.distanceToSquared(q) < 1e-9 && p.distanceToSquared(r) < 1e-9;
    const n = pole ? 1 : wrap ? nu : nu + 1;
    const row: number[] = [];
    for (let i = 0; i < n; i++) {
      f(i / nu, v, p);
      row.push(pos.length / 3);
      pos.push(p.x, p.y, p.z);
    }
    while (row.length < nu + 1) row.push(row[0]);
    rows.push(row);
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
      if (a !== b) idx.push(a, c, b);
      if (c !== d) idx.push(b, c, d);
    }
  }
  orientOutwards(pos, idx);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function orientOutwards(pos: number[], idx: number[]): void {
  const n = pos.length / 3;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pos.length; i += 3) { cx += pos[i] / n; cy += pos[i + 1] / n; cz += pos[i + 2] / n; }
  let volume = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ax = pos[a] - cx, ay = pos[a + 1] - cy, az = pos[a + 2] - cz;
    const bx = pos[b] - cx, by = pos[b + 1] - cy, bz = pos[b + 2] - cz;
    const dx = pos[c] - cx, dy = pos[c + 1] - cy, dz = pos[c + 2] - cz;
    volume += ax * (by * dz - bz * dy) + ay * (bz * dx - bx * dz) + az * (bx * dy - by * dx);
  }
  if (volume >= 0) return;
  for (let i = 0; i < idx.length; i += 3) { const s = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = s; }
}

/** Corner points [radius, y, rounding?] to a smooth polyline, so that outlines stay closed at edges. */
export function rounded(points: readonly (readonly [number, number, number?])[], steps = 4): [number, number][] {
  const out: [number, number][] = [];
  points.forEach(([x, y, round = 0], i) => {
    const a = points[i - 1], b = points[i + 1];
    if (!round || !a || !b) { out.push([x, y]); return; }
    const la = Math.hypot(a[0] - x, a[1] - y), lb = Math.hypot(b[0] - x, b[1] - y);
    const k = Math.min(round, la * 0.5, lb * 0.5);
    const p0 = [x + (a[0] - x) * k / la, y + (a[1] - y) * k / la];
    const p1 = [x + (b[0] - x) * k / lb, y + (b[1] - y) * k / lb];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps, m = 1 - t;
      out.push([m * m * p0[0] + 2 * m * t * x + t * t * p1[0], m * m * p0[1] + 2 * m * t * y + t * t * p1[1]]);
    }
  });
  return out;
}

/** Turns a profile (top to bottom) around the y axis; `warp` may reshape every point. */
export function revolve(
  profile: readonly (readonly [number, number])[], segments: number,
  warp?: (angle: number, p: { r: number; y: number }, k: number) => void,
): THREE.BufferGeometry {
  const nv = profile.length - 1;
  const p = { r: 0, y: 0 };
  return surface(segments, nv, (u, v, out) => {
    const [r, y] = profile[Math.round(v * nv)];
    p.r = r; p.y = y;
    const a = u * TAU;
    warp?.(a, p, v);
    out.set(Math.sin(a) * p.r, p.y, Math.cos(a) * p.r);
  });
}

export function ball(radius = 1, segments = 16, rings = 10): THREE.BufferGeometry {
  return surface(segments, rings, (u, v, out) => {
    const a = u * TAU, b = v * Math.PI;
    out.set(Math.sin(a) * Math.sin(b), Math.cos(b), Math.cos(a) * Math.sin(b)).multiplyScalar(radius);
  });
}

/** A tube with round ends along a path; `radius` may vary, `flat` squeezes it along the y axis. */
export function tube(
  path: (t: number, out: THREE.Vector3) => void, rings: number, radius: number | ((t: number) => number), sides = 8, flat = 1,
): THREE.BufferGeometry {
  const rad = typeof radius === 'number' ? () => radius : radius;
  const length = arcLength(path);
  const cap0 = Math.min(0.45, rad(0) / length), cap1 = Math.min(0.45, rad(1) / length);
  const ts: number[] = [];
  const caps = 3;
  for (let i = 0; i < caps; i++) ts.push(cap0 * (1 - Math.cos((i / caps) * Math.PI / 2)));
  for (let i = 0; i <= rings; i++) ts.push(lerp(cap0, 1 - cap1, i / rings));
  for (let i = caps - 1; i >= 0; i--) ts.push(1 - cap1 * (1 - Math.cos((i / caps) * Math.PI / 2)));

  const c = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  const t0 = new THREE.Vector3(), t1 = new THREE.Vector3(), axis = new THREE.Vector3(), q = new THREE.Quaternion();
  const tangent = (t: number, out: THREE.Vector3) => {
    path(Math.min(1, t + 1e-3), out); path(Math.max(0, t - 1e-3), axis);
    out.sub(axis).normalize();
  };
  // parallel transport keeps the cross-section from twisting
  const frames = ts.map((t, i) => {
    tangent(t, t1);
    if (i === 0) {
      n.set(Math.abs(t1.y) > 0.9 ? 1 : 0, Math.abs(t1.y) > 0.9 ? 0 : 1, 0);
      n.addScaledVector(t1, -n.dot(t1)).normalize();
    } else {
      axis.crossVectors(t0, t1);
      const s = axis.length();
      if (s > 1e-6) n.applyQuaternion(q.setFromAxisAngle(axis.multiplyScalar(1 / s), Math.atan2(s, t0.dot(t1))));
    }
    t0.copy(t1);
    path(t, c);
    b.crossVectors(t1, n);
    let r = rad(t);
    if (t < cap0) r *= Math.sqrt(Math.max(0, 1 - (1 - t / cap0) ** 2));
    if (t > 1 - cap1) r *= Math.sqrt(Math.max(0, 1 - (1 - (1 - t) / cap1) ** 2));
    return { c: c.clone(), n: n.clone(), b: b.clone(), r };
  });
  const nv = frames.length - 1;
  return surface(sides, nv, (u, v, out) => {
    const f = frames[Math.round(v * nv)];
    const a = u * TAU;
    out.copy(f.c);
    const cs = Math.cos(a) * f.r, sn = Math.sin(a) * f.r;
    out.x += f.n.x * cs + f.b.x * sn;
    out.y += (f.n.y * cs + f.b.y * sn) * flat;
    out.z += f.n.z * cs + f.b.z * sn;
  });
}

function arcLength(path: (t: number, out: THREE.Vector3) => void): number {
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  let l = 0;
  path(0, a);
  for (let i = 1; i <= 24; i++) { path(i / 24, b); l += a.distanceTo(b); a.copy(b); }
  return Math.max(l, 1e-4);
}

/** Plump heart, about one unit wide, standing upright in the xy plane. */
export function heart(segments = 22, rings = 12): THREE.BufferGeometry {
  return surface(segments, rings, (u, v, out) => {
    const a = u * TAU, b = v * Math.PI;
    const s = Math.sin(b);
    // the classic heart curve, shrunk towards front and back poles
    const x = 16 * Math.sin(a) ** 3;
    const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    const k = Math.pow(s, 0.72);
    out.set((x / 32) * k, ((y + 2.5) / 32) * k, Math.cos(b) * 0.24);
  });
}

/** Rounded five-pointed star in the xy plane. */
export function star(points = 5, inner = 0.56, depth = 0.3): THREE.BufferGeometry {
  return surface(points * 6, 8, (u, v, out) => {
    const a = u * TAU, b = v * Math.PI;
    const w = 0.5 + 0.5 * Math.cos(a * points);
    const r = lerp(inner, 1, Math.pow(w, 1.4)) * Math.pow(Math.sin(b), 0.7);
    out.set(Math.sin(a) * r, Math.cos(a) * r, Math.cos(b) * depth);
  });
}

// --------------------------------------------------------------------------------------------- parts

export interface Place {
  at?: Vec3;
  rot?: Vec3;
  scale?: number | Vec3;
  gloss?: number;
  glow?: number;
  tag?: number;
  /** False for small details that would drown in their own outline. */
  ink?: boolean;
}

/** Collects coloured parts and bakes them into one geometry. */
export class Parts {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly fx: number[] = [];
  private readonly idx: number[] = [];
  private readonly plain: number[] = [];

  add(g: THREE.BufferGeometry, paint: Paint, o: Place = {}): this {
    const s = o.scale ?? 1;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(o.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.rot ?? [0, 0, 0]))),
      typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s),
    );
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const gp = g.getAttribute('position'), gn = g.getAttribute('normal');
    const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
    const base = this.pos.length / 3;
    if (typeof paint !== 'function') c.set(paint);
    for (let i = 0; i < gp.count; i++) {
      p.fromBufferAttribute(gp, i);
      if (typeof paint === 'function') paint(p, c);
      n.fromBufferAttribute(gn, i).applyMatrix3(nm).normalize();
      p.applyMatrix4(m);
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(c.r, c.g, c.b);
      this.fx.push(o.gloss ?? 0.35, o.glow ?? 0, o.tag ?? 0);
    }
    const gi = g.getIndex();
    const list = o.ink === false ? this.plain : this.idx;
    if (gi) for (let i = 0; i < gi.count; i++) list.push(base + gi.getX(i));
    else for (let i = 0; i < gp.count; i++) list.push(base + i);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 3));
    g.setIndex(this.idx.concat(this.plain));
    g.userData.ink = this.idx.length;
    g.computeBoundingSphere();
    return g;
  }
}

/** The same geometry without the parts that have no outline; attributes are shared, not copied. */
export function inkPart(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const o = new THREE.BufferGeometry();
  o.setIndex(g.getIndex());
  for (const [name, a] of Object.entries(g.attributes)) o.setAttribute(name, a);
  o.setDrawRange(0, g.userData.ink as number);
  o.boundingSphere = g.boundingSphere;
  return o;
}

/** Colour ramp along y in the part's own space. */
export function gradient(bottom: THREE.ColorRepresentation, top: THREE.ColorRepresentation, y0: number, y1: number): Paint {
  const a = new THREE.Color(bottom), b = new THREE.Color(top);
  return (p, out) => { out.copy(a).lerp(b, smooth(y0, y1, p.y)); };
}

// ----------------------------------------------------------------------------------------- materials

export type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Adds shader changes on top of the ones a toon material already has. */
export function extend(m: ToonMaterial, key: string, patch: (sh: Shader) => void): ToonMaterial {
  const base = m.onBeforeCompile;
  const baseKey = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, renderer) => { base.call(m, sh, renderer); patch(sh); };
  m.customProgramCacheKey = () => `${baseKey}|${key}`;
  return m;
}

/** Toon material for geometry made by `Parts`. */
export function partsMaterial(o: ToonOptions = {}): ToonMaterial {
  const m = toon({ rimStrength: 0.1, ...o, vertexColors: true, gloss: 0 });
  return extend(m, 'parts', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFx; varying vec3 vFx;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFx = aFx;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFx;')
      .replace('#include <opaque_fragment>', `
        {
          vec3 pv = normalize(vViewPosition);
          float ph = dot(normalize(normal), normalize(pv + vec3(-0.45, 0.75, 0.25)));
          outgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.12, vFx.y * (1.0 - uFlash));
          outgoingLight += vec3(smoothstep(0.968, 0.984, ph) * vFx.x);
        }
        #include <opaque_fragment>`);
  });
}

/**
 * A soft disc on the floor: contact shadow, pool of light, or both. Premultiplied, so that `add` = 1 is
 * light only and `add` = 0 is paint only; bright floors need paint, dark floors take light.
 */
export function discMaterial(color: THREE.ColorRepresentation, alpha: number, add: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, premultipliedAlpha: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: alpha }, uAdd: { value: add }, uCore: { value: 0 } },
    vertexShader: `
      varying vec2 vP;
      void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vP;
      uniform vec3 uColor; uniform float uAlpha, uAdd, uCore;
      void main() {
        float d = length(vP);
        if (d > 1.0) discard;
        float a = (1.0 - smoothstep(uCore, 1.0, d)) * uAlpha;
        gl_FragColor = vec4(uColor, 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - uAdd));
      }`,
  });
}

let discGeo: THREE.BufferGeometry | null = null;
/** Unit square on the floor plane, shared by everybody. */
export function floorQuad(): THREE.BufferGeometry {
  if (!discGeo) {
    discGeo = new THREE.BufferGeometry();
    discGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1], 3));
    discGeo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    discGeo.setIndex([0, 1, 2, 0, 2, 3]);
  }
  return discGeo;
}

/** Teardrop flame, 1 unit high, standing on y = 0. */
export function flameGeometry(): THREE.BufferGeometry {
  const profile: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const k = i / 10;                                       // 0 tip .. 1 bottom
    profile.push([0.3 * Math.pow(Math.sin(Math.PI * Math.pow(k, 1.35)), 1.15) * (0.35 + 0.65 * k), 1 - k]);
  }
  profile[0][0] = 0; profile[10][0] = 0;
  return revolve(profile, 10);
}

export const FLAME_VERTEX = `
  varying float vY; varying vec3 vN; varying vec3 vV;
  uniform float uTime;
  vec3 flicker(vec3 p, float seed) {
    float t = uTime + seed * 17.0;
    float h = p.y * p.y;
    p.y *= 1.0 + 0.14 * sin(t * 13.0) + 0.08 * sin(t * 23.0 + 1.7);
    p.xz *= 1.0 + 0.08 * sin(t * 17.0 + 0.6);
    p.x += h * (0.13 * sin(t * 7.3) + 0.06 * sin(t * 19.0));
    p.z += h * 0.10 * sin(t * 8.9 + 2.0);
    return p;
  }`;

export const FLAME_FRAGMENT = `
  varying float vY; varying vec3 vN; varying vec3 vV;
  void main() {
    float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
    vec3 col = mix(vec3(1.0, 0.36, 0.07), vec3(1.0, 0.74, 0.20), smoothstep(0.20, 0.55, f));
    col = mix(col, vec3(1.0, 0.98, 0.82), smoothstep(0.62, 0.88, f) * (1.0 - smoothstep(0.35, 0.8, vY)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

let flameGeo: THREE.BufferGeometry | null = null;

export interface Flames { mesh: THREE.Mesh; time: { value: number } }

/** Candle flames at fixed places, all in one draw call. `at` = foot of each flame, `size` = height. */
export function createFlames(at: readonly Vec3[], size: number): Flames {
  flameGeo ??= flameGeometry();
  const g = new THREE.InstancedBufferGeometry();
  // copies, because disposing a geometry also frees the attributes it shares
  g.setIndex(flameGeo.getIndex()!.clone());
  g.setAttribute('position', flameGeo.getAttribute('position').clone());
  g.setAttribute('normal', flameGeo.getAttribute('normal').clone());
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 3));
  g.instanceCount = at.length;
  const time = { value: 0 };
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSize: { value: size } },
    vertexShader: `attribute vec3 aAt; uniform float uSize; ${FLAME_VERTEX}
      void main() {
        vec3 p = flicker(position, aAt.x * 3.1 + aAt.z) * uSize + aAt;
        vY = position.y;
        vN = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: FLAME_FRAGMENT,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return { mesh, time };
}
