// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Puts a chibi together from its description. A chibi is five draw calls: body, body ink, parts, parts
 * ink, and the inside of the mouth while it is open. Geometry and textures are made once per character
 * and shared by all copies of it; only uniforms belong to one copy.
 */
import * as THREE from 'three';
import { EXPRS, type CharId, type ChibiPose, type Expr } from '../../core/types';
import type { ToonMaterial } from '../toon';
import { BodyPainter } from './cloth';
import { faceTexture, type FaceStyle } from './face';
import { ModelBuilder } from './model';
import { BODY, bodyMaterial, depthMaterial, inkMaterial, mouthMaterial, partsMaterial, type ChibiUniforms, type MouthColors } from './shaders';

/** World units per body radius. */
export const R = 0.42;
/** Height of the middle of the body above the ground, in world units. */
export const BODY_Y = 0.462;

/** Everything that makes a character: see README.md. */
export interface ChibiSpec {
  skin: string;
  /** Skin in the shade of the hair. */
  skinShade: string;
  /** Ink of the outlines: a very dark version of the main colour looks softer than black. */
  ink: string;
  /** Light around the silhouette. */
  rim: string;
  /** Multiplies hair colours where locks turn away; lilac or blue tints look best. */
  hairShade?: string;
  /** Sugary highlight on the body, 0..1. */
  bodyGloss?: number;
  mouth?: MouthColors;
  face: FaceStyle;
  /** Paints the clothes; the canvas is already filled with `skin`. */
  cloth(p: BodyPainter): void;
  /** Sculpts hair, accessories, arms and feet. */
  parts(b: ModelBuilder): void;
}

export interface Chibi { root: THREE.Group; setPose(p: ChibiPose): void; dispose(): void }

const MOUTH: MouthColors = { deep: '#4a0f26', inner: '#b8354f', tongue: '#ff8296' };

let bodyGeo: THREE.BufferGeometry | null = null;
let mouthGeo: THREE.BufferGeometry | null = null;

function bodyGeometry(): THREE.BufferGeometry {
  if (bodyGeo) return bodyGeo;
  const g = new THREE.SphereGeometry(1, 40, 26);
  g.scale(BODY.x, BODY.y, BODY.z);
  g.computeVertexNormals();
  // the seam of the sphere needs equal normals on both sides, or the ink line opens there
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const q = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i).divide(BODY).divide(BODY).normalize();
    n.setXYZ(i, q.x, q.y, q.z);
  }
  g.deleteAttribute('uv');
  return (bodyGeo = g);
}

function mouthGeometry(): THREE.BufferGeometry {
  if (mouthGeo) return mouthGeo;
  mouthGeo = new THREE.PlaneGeometry(1, 1, 22, 14);
  mouthGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.1);
  return mouthGeo;
}

interface Assets { parts: THREE.BufferGeometry; cloth: THREE.Texture; faces: Record<Expr, THREE.Texture>; triangles: number }
const assets = new Map<CharId, Assets>();

function assetsOf(id: CharId, spec: ChibiSpec): Assets {
  let a = assets.get(id);
  if (!a) {
    const painter = new BodyPainter(spec.skin, spec.skinShade);
    spec.cloth(painter);
    const model = new ModelBuilder();
    spec.parts(model);
    a = {
      parts: model.build(),
      cloth: painter.texture(),
      faces: Object.fromEntries(EXPRS.map((e) => [e, faceTexture(spec.face, e) as THREE.Texture])) as Record<Expr, THREE.Texture>,
      triangles: model.triangles,
    };
    assets.set(id, a);
  }
  return a;
}

/** Triangles of a character with outlines and open mouth, for the preview page. */
export function triangleCount(id: CharId): number {
  const a = assets.get(id);
  const n = (g: THREE.BufferGeometry) => (g.index ? g.index.count / 3 : 0);
  return a ? 2 * a.triangles + 2 * n(bodyGeometry()) + n(mouthGeometry()) : 0;
}

export function buildChibi(id: CharId, spec: ChibiSpec): Chibi {
  const a = assetsOf(id, spec);
  const u: ChibiUniforms = {
    uPose: { value: new THREE.Vector4() },
    uMouth: { value: 0 },
    uFace: { value: a.faces.idle },
  };
  const bodyMat = bodyMaterial(u, a.cloth, spec.ink, spec.rim, spec.bodyGloss ?? 0.2);
  const partsMat = partsMaterial(u, spec.hairShade ?? '#8f8fc4', spec.rim);
  const toons: ToonMaterial[] = [bodyMat, partsMat];
  const materials: THREE.Material[] = [...toons];
  const own = <M extends THREE.Material>(m: M): M => { materials.push(m); return m; };

  const root = new THREE.Group();
  root.name = `chibi-${id}`;
  const rig = new THREE.Group();
  rig.scale.setScalar(R);
  rig.position.y = BODY_Y;
  root.add(rig);

  const add = (g: THREE.BufferGeometry, m: THREE.Material, depth: THREE.Material | null): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    // they throw shadows but take none: shadow maps are too coarse for faces, and she must stay readable
    if (depth) { mesh.castShadow = true; mesh.customDepthMaterial = depth; }
    rig.add(mesh);
    return mesh;
  };
  add(bodyGeometry(), bodyMat, own(depthMaterial(u, true)));
  add(a.parts, partsMat, own(depthMaterial(u, false)));
  add(bodyGeometry(), own(inkMaterial(u, spec.ink, true)), null).name = 'outline';
  add(a.parts, own(inkMaterial(u, spec.ink, false)), null).name = 'outline';
  const mouth = add(mouthGeometry(), own(mouthMaterial(u, spec.mouth ?? MOUTH, spec.ink)), null);
  mouth.visible = false;

  return {
    root,
    setPose(p) {
      u.uPose.value.set(p.t, p.run, p.hug, p.lean);
      u.uMouth.value = p.mouth;
      u.uFace.value = a.faces[p.expr];
      mouth.visible = p.mouth > 0.03;
      const flash = p.flash * 0.85;
      bodyMat.toon.flash.value = flash;
      partsMat.toon.flash.value = flash;
      // squash keeps the volume and the feet on the ground
      const flat = 1 - 0.24 * p.squash, wide = 1 + 0.13 * p.squash;
      rig.scale.set(R * wide, R * flat, R * wide);
      rig.position.y = BODY_Y * flat + p.hop;
      rig.rotation.set(p.run * 0.06 - p.mouth * 0.05, 0, -p.lean);
    },
    dispose() {
      root.removeFromParent();
      for (const m of materials) m.dispose();
    },
  };
}
