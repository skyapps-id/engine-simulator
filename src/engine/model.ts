// Model 3D mesin Tiger Revo dari bentuk sederhana. Satuan: mm.
// Sumbu: +X ke depan motor, +Y ke atas, +Z ke kanan motor. As kruk di titik (0,0,0) searah Z.
// Susunan part mengikuti gambar urai katalog suku cadang KCJ8 (E-1 s.d. E-14).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import {
  D2R, SPEC, VALVE, CRANK, GEARS, PRIMARY, CAM_DRIVE, FINAL, drumAngle, PULSER, ignAdvance, r as crankR, l as rodL, pinY, lifts, valveEvents, wrap720, strokeIndex,
  pressure, type Params,
} from './physics';

export type PartId =
  | 'bak' | 'silinder' | 'kepala' | 'tutupKepala' | 'knalpot' | 'karburator'
  | 'piston' | 'stang' | 'kruk' | 'noken' | 'rocker' | 'klepIsap' | 'klepBuang' | 'perKlep'
  | 'rantai' | 'gas' | 'busi' | 'transmisi' | 'kopling' | 'generator'
  | 'penegang' | 'pompaOli' | 'starter' | 'operGigi' | 'kickStarter'
  | 'pulser' | 'cdi' | 'koil' | 'girKeteng' | 'bearing' | 'spul';

export type Category = 'casing' | 'cylinder' | 'crank' | 'valvetrain' | 'chain' | 'gearbox' | 'gas';

export const SHELL_PARTS: PartId[] = ['bak', 'silinder', 'kepala', 'tutupKepala'];

// ---------- bentuk dasar ----------

function hullPoints(circles: [number, number, number][], seg = 64) {
  const pts: [number, number][] = [];
  for (const [cx, cy, rad] of circles)
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]);
    }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper); // berlawanan arah jarum jam
}

function hullShape(circles: [number, number, number][]) {
  return new THREE.Shape(hullPoints(circles).map(([x, y]) => new THREE.Vector2(x, y)));
}

function circlePath(cx: number, cy: number, rad: number) {
  const p = new THREE.Path();
  p.absarc(cx, cy, rad, 0, Math.PI * 2, true);
  return p;
}

function roundedRect(w: number, h: number, rad: number, cx = 0, cy = 0) {
  const s = new THREE.Shape();
  const x = cx - w / 2, y = cy - h / 2;
  s.moveTo(x + rad, y);
  s.lineTo(x + w - rad, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rad);
  s.lineTo(x + w, y + h - rad);
  s.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  s.lineTo(x + rad, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - rad);
  s.lineTo(x, y + rad);
  s.quadraticCurveTo(x, y, x + rad, y);
  return s;
}

function rectPath(x0: number, y0: number, x1: number, y1: number) {
  const p = new THREE.Path();
  p.moveTo(x0, y0); p.lineTo(x0, y1); p.lineTo(x1, y1); p.lineTo(x1, y0); p.lineTo(x0, y0);
  return p;
}

/** Poligon (berlawanan arah jarum jam) dengan sudut dibulatkan sebesar rad. */
function roundedPoly(pts: [number, number][], rad: number) {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i - 1 + n) % n], [cx, cy] = pts[i], [nx, ny] = pts[(i + 1) % n];
    const d1 = Math.hypot(px - cx, py - cy), d2 = Math.hypot(nx - cx, ny - cy);
    const k = Math.min(rad, d1 / 2, d2 / 2);
    const ax = cx + ((px - cx) / d1) * k, ay = cy + ((py - cy) / d1) * k;
    const bx = cx + ((nx - cx) / d2) * k, by = cy + ((ny - cy) / d2) * k;
    if (i === 0) s.moveTo(ax, ay); else s.lineTo(ax, ay);
    s.quadraticCurveTo(cx, cy, bx, by);
  }
  s.closePath();
  return s;
}

/** Geser tiap titik poligon menjauh dari titik beratnya sejauh d (perkiraan offset). */
function offsetPoly(pts: [number, number][], d: number): [number, number][] {
  const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  return pts.map(([x, y]) => {
    const l = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / l) * d, y + ((y - cy) / l) * d];
  });
}

/** Ekstrusi bentuk di bidang XY, tebal searah Z dari z0. */
function extrudeZ(shape: THREE.Shape, z0: number, depth: number, bevel = 0, curveSegments = 24) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 3, curveSegments,
  });
  g.translate(0, 0, z0 + bevel);
  return g;
}

/** Ekstrusi bentuk di bidang XZ (y bentuk = −z dunia), tebal searah Y dari y0. */
function extrudeY(shape: THREE.Shape, y0: number, height: number, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 3, curveSegments: 16,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

function gearShape(rad: number, teeth: number, toothH = Math.min(3, rad * 0.12), bore = 0) {
  const s = new THREE.Shape();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const phase = i % 4;
    const rr = phase === 1 || phase === 2 ? rad + toothH / 2 : rad - toothH / 2;
    const x = rr * Math.cos(a), y = rr * Math.sin(a);
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  if (bore > 0) s.holes.push(circlePath(0, 0, bore));
  return s;
}

function gear(rad: number, teeth: number, z0: number, width: number, mat: THREE.Material, bore = 0) {
  return new THREE.Mesh(extrudeZ(gearShape(rad, teeth, undefined, bore), z0, width, 0, 4), mat);
}

/** Huruf blok timbul (H O N D A T M B F), bidang XY menghadap +Z, terpusat. serif = kaki huruf seperti cetakan HONDA. */
function blockText(str: string, h: number, depth: number, serif = false) {
  const t = h * 0.2, gap = h * 0.28;
  const geos: THREE.BufferGeometry[] = [];
  const add = (sh: THREE.Shape, x0: number) => {
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 16 });
    g.translate(x0, 0, 0);
    geos.push(g.index ? g.toNonIndexed() : g);
  };
  const poly = (pts: [number, number][]) => { const sh = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y))); sh.closePath(); return sh; };
  const rect = (x: number, y: number, ww: number, hh: number) => poly([[x, y], [x + ww, y], [x + ww, y + hh], [x, y + hh]]);
  const sf = (cx: number, x0: number) => { if (!serif) return; add(rect(cx - t * 1.1, 0, t * 2.2, t * 0.45), x0); add(rect(cx - t * 1.1, h - t * 0.45, t * 2.2, t * 0.45), x0); };
  const bowl = (y0: number, hh: number, w: number, x0: number) => {
    // separuh elips berlubang (D, B), batang kiri di x = 0
    const d = new THREE.Shape(); d.moveTo(0, y0); d.lineTo(w * 0.45, y0); d.absellipse(w * 0.45, y0 + hh / 2, w * 0.55, hh / 2, -Math.PI / 2, Math.PI / 2, false); d.lineTo(0, y0 + hh); d.closePath();
    const dh = new THREE.Path(); dh.moveTo(t, y0 + t * 0.8); dh.lineTo(w * 0.45, y0 + t * 0.8); dh.absellipse(w * 0.45, y0 + hh / 2, w * 0.55 - t, hh / 2 - t * 0.8, -Math.PI / 2, Math.PI / 2, false); dh.lineTo(t, y0 + hh - t * 0.8); dh.closePath();
    d.holes.push(dh); add(d, x0);
  };
  let x = 0;
  for (const ch of str) {
    const w = ch === 'M' ? h * 1.3 : h * 1.05;
    if (ch === 'H') { add(rect(0, 0, t, h), x); add(rect(w - t, 0, t, h), x); add(rect(0, h / 2 - t / 2, w, t), x); sf(t / 2, x); sf(w - t / 2, x); }
    else if (ch === 'O') {
      const o = new THREE.Shape(); o.absellipse(w / 2, h / 2, w / 2, h / 2, 0, Math.PI * 2, false);
      const oh = new THREE.Path(); oh.absellipse(w / 2, h / 2, w / 2 - t, h / 2 - t * 0.8, 0, Math.PI * 2, true); o.holes.push(oh); add(o, x);
    } else if (ch === 'N') { add(rect(0, 0, t, h), x); add(rect(w - t, 0, t, h), x); add(poly([[0, h], [t * 1.4, h], [w, 0], [w - t * 1.4, 0]]), x); sf(t / 2, x); sf(w - t / 2, x); }
    else if (ch === 'D') { bowl(0, h, w, x); sf(t / 2, x); }
    else if (ch === 'B') { add(rect(0, 0, t, h), x); bowl(0, h * 0.54, w, x); bowl(h * 0.46, h * 0.54, w * 0.9, x); }
    else if (ch === 'A') {
      add(poly([[0, 0], [t * 1.3, 0], [w / 2 + t * 0.65, h], [w / 2 - t * 0.65, h]]), x);
      add(poly([[w - t * 1.3, 0], [w, 0], [w / 2 + t * 0.65, h], [w / 2 - t * 0.65, h]]), x);
      add(rect(w * 0.22, h * 0.28, w * 0.56, t * 0.9), x);
      if (serif) { add(rect(-t * 0.4, 0, t * 2, t * 0.45), x); add(rect(w - t * 1.6, 0, t * 2, t * 0.45), x); }
    } else if (ch === 'T') { add(rect(0, h - t, w, t), x); add(rect(w / 2 - t / 2, 0, t, h), x); }
    else if (ch === 'M') {
      add(rect(0, 0, t, h), x); add(rect(w - t, 0, t, h), x);
      add(poly([[0, h], [t * 1.3, h], [w / 2 + t * 0.6, h * 0.3], [w / 2 - t * 0.6, h * 0.3]]), x);
      add(poly([[w - t * 1.3, h], [w, h], [w / 2 + t * 0.6, h * 0.3], [w / 2 - t * 0.6, h * 0.3]]), x);
    } else if (ch === 'F') { add(rect(0, 0, t, h), x); add(rect(0, h - t, w * 0.9, t), x); add(rect(0, h / 2 - t / 2, w * 0.7, t), x); }
    x += w + gap;
  }
  x -= gap;
  const g = mergeGeometries(geos)!;
  g.translate(-x / 2, -h / 2, 0);
  return g;
}
const hondaText = (h: number, depth: number) => blockText('HONDA', h, depth, true);

/** Silinder searah sumbu Z. */
function cylZ(rad: number, z0: number, z1: number, mat: THREE.Material, seg = 32) {
  const g = new THREE.CylinderGeometry(rad, rad, z1 - z0, seg);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, (z0 + z1) / 2);
  return new THREE.Mesh(g, mat);
}

function lathe(points: [number, number][], seg = 48) {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), seg);
}

function helix(radius: number, height: number, turns: number, wire: number) {
  const pts: THREE.Vector3[] = [];
  const n = Math.round(turns * 24);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(radius * Math.cos(a), t * height, radius * Math.sin(a)));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, wire, 8, false);
}

// ---------- material ----------

const shellMats: THREE.MeshStandardMaterial[] = [];

function shellMat(color: number, roughness = 0.42, metalness = 0.55) {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, transparent: true });
  shellMats.push(m);
  return m;
}

function rubberShell() {
  return shellMat(0x1d1f22, 0.85, 0.05);
}

function metal(color: number, roughness = 0.32, metalness = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

// ---------- model ----------

export interface EngineModel {
  root: THREE.Group;
  parts: Record<PartId, THREE.Object3D>;
  categories: Record<Category, THREE.Object3D[]>;
  shellMats: THREE.MeshStandardMaterial[];
  labels: CSS2DObject[];
  sparkLight: THREE.PointLight;
  /** adv = derajat kruk yang ditempuh animasi sejak frame lalu (0 saat slider digeser). */
  update(thetaDeg: number, p: Params, adv?: number): void;
  rebuildCams(p: Params): void;
}

export const LABEL_NAMES: Record<PartId, string> = {
  bak: 'Bak mesin', silinder: 'Blok silinder', kepala: 'Kepala silinder', tutupKepala: 'Tutup kepala silinder',
  knalpot: 'Leher knalpot', karburator: 'Karburator PE28', piston: 'Piston', stang: 'Stang piston', kruk: 'Kruk as',
  noken: 'Noken as', rocker: 'Rocker arm', klepIsap: 'Klep isap', klepBuang: 'Klep buang', perKlep: 'Per klep',
  girKeteng: 'Gir keteng 17T / 34T', bearing: 'Bearing (laher)',
  rantai: 'Rantai keteng', gas: 'Ruang bakar', busi: 'Busi', transmisi: 'Transmisi', kopling: 'Kopling',
  generator: 'Rotor magnet', spul: 'Spul (stator)',
  penegang: 'Penegang rantai keteng', pompaOli: 'Pompa oli', starter: 'Motor & gigi starter',
  operGigi: 'Drum & garpu oper gigi', kickStarter: 'As kick starter',
  pulser: 'Pulser', cdi: 'CDI', koil: 'Koil',
};

// jari-jari pitch gigi primer dari jarak as kruk ke as utama (88 mm) dibagi menurut jumlah gigi
// gir rantai keteng: jari-jari lingkaran jarak bagi r = p / (2·sin(180°/z)), rantai 25H p = 6,35 mm
const CAM_PITCH = 6.35;
const SPR_R = {
  crank: CAM_PITCH / (2 * Math.sin(Math.PI / CAM_DRIVE.crank)), // ≈ 17,3 mm
  cam: CAM_PITCH / (2 * Math.sin(Math.PI / CAM_DRIVE.cam)), // ≈ 34,4 mm
};
const PRI_CD = 88;
const PRI_R = {
  crank: (PRI_CD * PRIMARY.crank) / (PRIMARY.crank + PRIMARY.clutch),
  clutch: (PRI_CD * PRIMARY.clutch) / (PRIMARY.crank + PRIMARY.clutch),
};

export function buildEngine(): EngineModel {
  const root = new THREE.Group();
  const parts = {} as Record<PartId, THREE.Object3D>;
  const labels: CSS2DObject[] = [];

  const part = (id: PartId, parent: THREE.Object3D) => {
    const g = new THREE.Group();
    g.name = id;
    g.userData.partId = id;
    parent.add(g);
    parts[id] = g;
    return g;
  };
  const tag = (obj: THREE.Object3D, id: PartId) => {
    obj.traverse((o) => { o.userData.partId = id; });
    return obj;
  };
  const label = (id: PartId, parent: THREE.Object3D, pos: [number, number, number]) => {
    const el = document.createElement('div');
    el.className = 'part-label';
    el.textContent = LABEL_NAMES[id];
    el.dataset.part = id;
    const o = new CSS2DObject(el);
    o.position.set(...pos);
    parent.add(o);
    labels.push(o);
  };

  // Rangka silinder: miring ke depan. Kruk as, piston, klep ikut di dalamnya.
  const cyl = new THREE.Group();
  cyl.rotation.z = -SPEC.tiltDeg * D2R;
  root.add(cyl);

  const DECK = SPEC.deckY;
  const BORE_R = SPEC.bore / 2;

  // ===== Bak mesin (E-12) =====
  // Profil samping mengikuti garis gasket di E-5/E-12: depan membulat di kruk as,
  // bawah rata, belakang tegak di gir depan, atas naik ke kaki silinder. Sudut tegas, bukan gembung.
  const alu = shellMat(0x3c4046, 0.55, 0.45); // bak & tutup samping dicat hitam (foto Tiger 2012)
  const aluDark = shellMat(0x2c2f34, 0.6, 0.4);
  const blackPaint = shellMat(0x2b2e33, 0.55, 0.35);
  const boltMat = shellMat(0xc9ced4, 0.3, 0.9);
  const bak = part('bak', root);
  const caseOutline: [number, number][] = [
    [78, 18], [70, -40], [40, -82], [-20, -122], [-120, -126], [-180, -98], [-206, -40], [-200, 40], [-178, 66],
    [-116, 114], [-28, 90], [66, 62],
  ];
  bak.add(new THREE.Mesh(extrudeZ(roundedPoly(caseOutline, 18), -50, 100, 3), alu));
  // garis belah bak kiri-kanan (flens gasket)
  bak.add(new THREE.Mesh(extrudeZ(roundedPoly(offsetPoly(caseOutline, 3), 20), -1.5, 3, 0), aluDark));
  // rusuk penguat di sisi bak
  for (const [x, y, w, h, a] of [[-60, -40, 110, 6, 0.08], [-150, 30, 6, 70, 0.1], [40, -30, 6, 50, -0.5]] as const) {
    for (const z of [-50, 50]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4).rotateZ(a).translate(x, y, z), alu);
      bak.add(rib);
    }
  }
  // dudukan baut gantungan mesin ke rangka (3 titik)
  for (const c of [[[-190, 62, 10], [-172, 52, 14]], [[-208, -46, 10], [-190, -40, 14]], [[64, -66, 10], [46, -56, 14]]] as [number, number, number][][]) {
    bak.add(new THREE.Mesh(extrudeZ(hullShape(c), -46, 92, 2), alu));
    bak.add(cylZ(5, -50, 50, boltMat).translateX(c[0][0]).translateY(c[0][1]));
  }

  // rumah bearing & lubang poros di kedua dinding krengkes (foto krengkes kanan/kiri bagian dalam)
  for (const [bx, by, br] of [[0, 0, 31], [-88, -4, 24], [-146, 18, 26], [-125, -60, 15], [-168, -55, 12], [-40, -52, 10]] as const) {
    for (const zf of [44, -50]) {
      const boss = new THREE.Shape().absarc(bx, by, br + 6, 0, Math.PI * 2, false);
      boss.holes.push(circlePath(bx, by, br));
      bak.add(new THREE.Mesh(extrudeZ(boss, zf, 6, 0, 40), alu));
    }
  }

  // baut flens di keliling tutup samping
  const perimeterBolts = (outline: [number, number][], zFace: number, dir: 1 | -1, every = 1) => {
    outline.forEach(([x, y], i) => {
      if (i % every) return;
      const len = Math.hypot(x, y) || 1;
      const bx = x - (x / len) * 7, by = y - (y / len) * 7;
      const lug = cylZ(7.5, Math.min(zFace - dir * 16, zFace), Math.max(zFace - dir * 16, zFace), alu, 16);
      lug.position.set(bx, by, 0);
      bak.add(lug);
      const head = new THREE.CylinderGeometry(5.5, 5.5, 5, 6);
      head.rotateX(Math.PI / 2);
      head.translate(bx, by, zFace + dir * 2.5);
      bak.add(new THREE.Mesh(head, boltMat));
    });
  };

  // ----- tutup kanan (E-5 + foto bak kopling Tiger): kubah kopling besar di belakang-bawah,
  // tutup saringan oli bundar di depan-atas (ujung kruk as), badan turun ke rumah as kick di bawah -----
  // foto tutup lepas dikoreksi 22° (di motor terpasang tulisan HONDA mendatar)
  const CL = { x: -88, y: -4 }; // pusat kopling = as utama
  const rCover: [number, number][] = [
    [-105, 75], [-69, 71], [-38, 52], [-10, 36], [14, 36], [36, 8], [34, -24], [16, -60], [4, -90], [-12, -112],
    [-30, -120], [-70, -120], [-123, -112], [-173, -93], [-198, -70], [-202, -46], [-195, -22], [-178, -2], [-159, 29], [-135, 61],
  ];
  bak.add(new THREE.Mesh(extrudeZ(roundedPoly(rCover, 16), 50, 22, 3), alu));
  perimeterBolts(rCover, 72, 1, 2);
  // kubah kopling: dinding miring lalu muka datar
  const clutchBoss = lathe([[0, 0], [74, 0], [74, 8], [71, 16], [64, 24], [54, 29], [0, 30]], 72);
  clutchBoss.rotateX(Math.PI / 2);
  clutchBoss.translate(CL.x, CL.y, 72);
  bak.add(new THREE.Mesh(clutchBoss, alu));
  // lekuk sabit timbul di sisi belakang-atas muka kubah (foto)
  const cres = new THREE.Shape();
  cres.absarc(0, 0, 57, (73 * Math.PI) / 180, (198 * Math.PI) / 180, false);
  cres.absarc(7, -6, 49, (198 * Math.PI) / 180, (73 * Math.PI) / 180, true);
  bak.add(new THREE.Mesh(extrudeZ(cres, 100, 3.5, 0.8).translate(CL.x, CL.y, 0), alu));
  // tutup bulat penyetel kopling di tengah kubah
  bak.add(new THREE.Mesh(new THREE.TorusGeometry(17, 1.8, 8, 40).translate(CL.x + 5, CL.y + 4, 102), alu));
  bak.add(cylZ(15, 101, 103, aluDark).translateX(CL.x + 5).translateY(CL.y + 4));
  // HONDA timbul mendatar di bawah tutup penyetel
  const logoMat = shellMat(0x9097a0, 0.35, 0.7); // huruf timbul tergosok, lebih terang dari cat
  bak.add(new THREE.Mesh(hondaText(11, 1.6).translate(CL.x, CL.y - 21, 102), logoMat));
  // rumah + tutup saringan oli (rotor) di ujung kruk as: bundar polos berkubah
  bak.add(new THREE.Mesh(extrudeZ(new THREE.Shape().absarc(0, 0, 33, 0, Math.PI * 2, false), 72, 10, 2), alu));
  const filterCap = lathe([[0, 0], [29, 0], [29, 4], [26, 8], [18, 10.5], [0, 11]], 48);
  filterCap.rotateX(Math.PI / 2);
  filterCap.translate(0, 0, 82);
  bak.add(new THREE.Mesh(filterCap, aluDark));
  // jembatan halus kubah kopling -> rumah saringan
  bak.add(new THREE.Mesh(extrudeZ(hullShape([[CL.x + 40, CL.y + 30, 18], [-14, 6, 22]]), 72, 14, 3), alu));
  // pipa pendek miring ke belakang-atas di sisi belakang (saluran napas/oli, foto)
  bak.add(new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7.5, 20, 16).rotateZ(0.4).translate(-172, -4, 62), alu));
  // rumah as kick starter di bawah belakang + seal
  const KS = { x: -168, y: -55 };
  bak.add(cylZ(18, 72, 82, alu).translateX(KS.x).translateY(KS.y));
  bak.add(cylZ(12, 82, 84, rubberShell()).translateX(KS.x).translateY(KS.y));
  // lubang isi oli + tongkat ukur (E-5 no. 3) di atas tutup kanan
  const dip = new THREE.Group();
  dip.position.set(-72, 62, 64); // lubang isi oli di puncak kubah (foto & E-5 no. 3)
  dip.add(new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 10, 24).translate(0, 5, 0), alu));
  dip.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 10, 20).translate(0, 15, 0), blackPaint));
  dip.add(new THREE.Mesh(new THREE.BoxGeometry(24, 7, 7).translate(0, 22, 0), blackPaint));
  bak.add(dip);
  // pedal kick starter (F-21 no. 8)
  const kick = new THREE.Group();
  kick.position.set(KS.x, KS.y, 82);
  kick.rotation.z = 0.55;
  kick.add(cylZ(10, 0, 12, blackPaint));
  kick.add(new THREE.Mesh(new THREE.BoxGeometry(15, 120, 9).translate(0, 60, 8), blackPaint));
  const kickPeg = cylZ(8, 8, 50, rubberShell());
  kickPeg.position.set(0, 118, 0);
  kick.add(kickPeg);
  bak.add(kick);

  // ----- tutup kiri (E-8 + foto tutup magnet Tiger): kubah magnet bundar, rumah gigi reduksi starter
  // bertutup bundar 2 baut di atas-belakang, ekor runcing ke belakang-bawah -----
  const RG = { x: -59, y: 74 }; // tutup gigi reduksi (E-8 no. 2), di atas gigi perantara starter
  const lCover: [number, number][] = [
    [19, 72], [-18, 70], [-29, 86], [-48, 108], [-70, 110], [-92, 92], [-90, 63], [-74, 42], [-78, 22], [-77, -2],
    [-72, -44], [-68, -62], [-49, -64], [-26, -71], [13, -73], [45, -57], [70, -26], [72, 2], [62, 33], [44, 56],
  ];
  bak.add(new THREE.Mesh(extrudeZ(roundedPoly(lCover, 14), -72, 22, 3), alu));
  perimeterBolts(lCover, -72, -1, 2);
  // kubah magnet: dinding miring, muka datar
  const genBoss = lathe([[0, 0], [66, 0], [66, 9], [63, 15], [57, 20], [0, 21]], 72);
  genBoss.rotateX(-Math.PI / 2);
  genBoss.translate(0, 0, -72);
  bak.add(new THREE.Mesh(genBoss, alu));
  // cap 30 mm (90087-K07-900) di sumbu kruk, beralur obeng
  bak.add(cylZ(15, -96, -92, aluDark)); // E-8 no. 6
  bak.add(new THREE.Mesh(new THREE.BoxGeometry(22, 3, 2).rotateZ(0.6).translate(0, 0, -96.5), blackPaint));
  // HONDA timbul mendatar di atas cap, dibaca dari kiri motor
  bak.add(new THREE.Mesh(hondaText(10, 1.5).rotateY(Math.PI).translate(-2, 26, -93), logoMat));
  // rumah gigi reduksi: silinder menonjol + tutup bundar datar 2 baut
  bak.add(cylZ(34, -86, -72, alu).translateX(RG.x).translateY(RG.y));
  bak.add(new THREE.Mesh(extrudeZ(new THREE.Shape().absarc(RG.x, RG.y, 31, 0, Math.PI * 2, false), -90, 5, 1.5), aluDark));
  for (const a of [-0.75, -2.35]) {
    const bx = RG.x + 37 * Math.cos(a), by = RG.y + 37 * Math.sin(a);
    bak.add(cylZ(6.5, -88, -72, alu).translateX(bx).translateY(by));
    const hd = new THREE.CylinderGeometry(5, 5, 4, 6);
    hd.rotateX(Math.PI / 2);
    hd.translate(bx, by, -90);
    bak.add(new THREE.Mesh(hd, boltMat));
  }
  // cap 14 mm (E-8 no. 5) di puncak rumah reduksi, menghadap ke atas, beralur obeng
  bak.add(new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 9, 20).translate(RG.x + 12, RG.y + 30, -80), alu));
  bak.add(new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 3, 20).translate(RG.x + 12, RG.y + 36, -80), aluDark));
  // tutup gir depan (E-8 no. 3), terpisah di belakang
  const sprk: [number, number][] = [[-104, 28], [-116, -24], [-160, -28], [-186, 10], [-178, 56], [-128, 62]];
  bak.add(new THREE.Mesh(extrudeZ(roundedPoly(sprk, 12), -82, 30, 3), aluDark));
  // pedal oper gigi (F-21 no. 1)
  const shift = new THREE.Group();
  shift.position.set(-40, -52, -96);
  shift.rotation.z = -0.22;
  shift.add(cylZ(8, -6, 14, blackPaint));
  shift.add(new THREE.Mesh(new THREE.BoxGeometry(110, 12, 8).translate(55, 0, 0), blackPaint));
  const shiftPeg = cylZ(8, -40, 0, rubberShell());
  shiftPeg.position.set(108, 0, 0);
  shift.add(shiftPeg);
  bak.add(shift);
  tag(bak, 'bak');
  label('bak', root, [-150, -60, 50]);

  // ===== Blok silinder (E-4): blok kotak pendek, 5 sirip tebal bersudut bulat =====
  const finMat = shellMat(0x7c828a, 0.55, 0.55); // sirip silinder & kepala abu gelap
  const silinder = part('silinder', cyl);
  const blockShape = (w: number, d: number, rad: number) => {
    const s = roundedRect(w, d, rad);
    s.holes.push(circlePath(0, 0, BORE_R + 0.5));
    s.holes.push(rectPath(-38, 33.5, 38, 42)); // lorong rantai keteng
    return s;
  };
  const cylGeo: THREE.BufferGeometry[] = [];
  cylGeo.push(extrudeY(blockShape(92, 92, 12), 76, DECK - 76)); // inti blok
  const finOutline = (w: number, d: number) => {
    const hw = w / 2, hd = d / 2, n = 5, k = 6; // takik selebar 10 mm, dalam 6 mm di muka depan & belakang
    const sh = roundedPoly([
      [-hw, -hd], [hw, -hd], [hw, -n], [hw - k, -n], [hw - k, n], [hw, n], [hw, hd], [-hw, hd],
      [-hw, n], [-hw + k, n], [-hw + k, -n], [-hw, -n],
    ], 20);
    sh.holes.push(circlePath(0, 0, BORE_R + 0.5));
    sh.holes.push(rectPath(-14, 28, 14, 44));
    return sh;
  };
  for (let i = 0; i < 6; i++) {
    const shrink = i === 0 ? 6 : 0; // sirip paling bawah sedikit lebih kecil
    cylGeo.push(extrudeY(finOutline(124 - shrink, 112 - shrink), 83 + i * 12.6, 5, 1));
  }
  cylGeo.push(extrudeY(blockShape(116, 106, 18), DECK - 7, 7, 1)); // bidang atas (dudukan gasket)
  silinder.add(new THREE.Mesh(mergeGeometries(cylGeo), finMat));
  // 4 baut tanam yang tembus sampai kepala
  for (const [x, z] of [[-40, -38], [40, -38], [-40, 38], [40, 38]]) {
    silinder.add(new THREE.Mesh(new THREE.CylinderGeometry(4, 4, DECK - 80, 10).translate(x, (DECK + 80) / 2, z), boltMat));
  }
  tag(silinder, 'silinder');
  label('silinder', cyl, [66, 130, 50]);

  // ===== Kepala silinder (E-1 no. 3): kotak bersirip, flens lubang isap/buang =====
  const HEAD_SPLIT = 257;
  const kepala = part('kepala', cyl);
  const headParts: THREE.BufferGeometry[] = [];
  headParts.push(extrudeY(roundedRect(104, 96, 14), DECK, HEAD_SPLIT - DECK));
  for (let i = 0; i < 4; i++) headParts.push(extrudeY(roundedRect(132 - i * 2, 116 - i * 2, 22), DECK + 8 + i * 17, 5, 1.2));
  headParts.push(extrudeY(roundedRect(116, 104, 16), HEAD_SPLIT - 9, 9, 1)); // bidang atas ke tutup
  kepala.add(new THREE.Mesh(mergeGeometries(headParts), finMat));
  // lubang isap (belakang) + flens insulator, lubang buang (depan) + 2 baut tanam
  const portIn = new THREE.CylinderGeometry(18, 18, 22, 32);
  portIn.rotateZ(Math.PI / 2);
  portIn.translate(-62, 202, 0);
  const portEx = new THREE.CylinderGeometry(17, 17, 18, 32);
  portEx.rotateZ(Math.PI / 2);
  portEx.translate(62, 196, 0);
  const flangeIn = extrudeZ(roundedRect(8, 40, 3), -30, 60, 0).translate(-74, 202, 0);
  const flangeEx = extrudeZ(roundedRect(8, 38, 3), -28, 56, 0).translate(72, 196, 0);
  kepala.add(new THREE.Mesh(mergeGeometries([portIn.toNonIndexed(), portEx.toNonIndexed(), flangeIn, flangeEx]), finMat));
  for (const z of [-21, 21]) {
    const s = new THREE.CylinderGeometry(3, 3, 18, 10);
    s.rotateZ(Math.PI / 2);
    s.translate(82, 196, z);
    kepala.add(new THREE.Mesh(s, boltMat));
  }
  // tutup kiri kepala (E-1 no. 7): kubah bulat bersirip mendatar, menutup gir noken as
  const sideCap = lathe([[0, 0], [40, 0], [40, 6], [34, 13], [0, 14]], 48);
  sideCap.rotateX(-Math.PI / 2);
  sideCap.translate(0, 257, -54);
  kepala.add(new THREE.Mesh(sideCap, finMat));
  const ribs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const dy = (i - 2) * 11;
    const w = 2 * Math.sqrt(Math.max(0, 36 * 36 - dy * dy));
    ribs.push(extrudeZ(roundedRect(w, 3.2, 1.2, 0, 257 + dy), -74, 8, 0));
  }
  kepala.add(new THREE.Mesh(mergeGeometries(ribs), finMat));
  tag(kepala, 'kepala');
  label('kepala', cyl, [76, 215, 50]);

  // ===== Tutup kepala silinder (E-1 no. 2): kap memanjang depan-belakang, atas melengkung, sirip memanjang =====
  const tutup = part('tutupKepala', cyl);
  const capW = 54, capSide = 278, capTop = 302;
  const capProfile = new THREE.Shape();
  capProfile.moveTo(-capW, HEAD_SPLIT);
  capProfile.lineTo(capW, HEAD_SPLIT);
  capProfile.lineTo(capW, capSide);
  capProfile.bezierCurveTo(capW, capTop - 4, capW * 0.7, capTop, 0, capTop);
  capProfile.bezierCurveTo(-capW * 0.7, capTop, -capW, capTop - 4, -capW, capSide);
  capProfile.closePath();
  const capGeo = new THREE.ExtrudeGeometry(capProfile, {
    depth: 112 - 8, bevelEnabled: true, bevelThickness: 4, bevelSize: 3, bevelSegments: 3, curveSegments: 20,
  });
  capGeo.translate(0, 0, -52);
  capGeo.rotateY(Math.PI / 2); // panjang kap searah depan-belakang (X)
  tutup.add(new THREE.Mesh(capGeo, finMat));
  const capY = (u: number) => capTop - 22 * Math.pow(Math.abs(u) / capW, 2.2);
  const topFins: THREE.BufferGeometry[] = [];
  for (const z of [-27, -9, 9, 27]) topFins.push(new THREE.BoxGeometry(96, 9, 3.2).translate(0, capY(z) + 2, z));
  tutup.add(new THREE.Mesh(mergeGeometries(topFins), finMat));
  // tutup lubang setel klep (E-1 no. 9): sumbat besar berkepala segi enam, searah batang klep
  const capMat = shellMat(0x9aa1a9, 0.4, 0.7);
  for (const s of [{ sign: -1, z: -8 }, { sign: 1, z: 8 }]) {
    const axis = new THREE.Vector3(s.sign * Math.sin(18 * D2R), Math.cos(18 * D2R), 0);
    const tipV = new THREE.Vector3(s.sign * 15.25, 175, s.z).addScaledVector(axis, 100);
    const boss = new THREE.Group();
    boss.position.copy(tipV);
    boss.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    boss.add(new THREE.Mesh(new THREE.CylinderGeometry(22, 24, 22, 32).translate(0, 14, 0), finMat));
    boss.add(new THREE.Mesh(new THREE.CylinderGeometry(19, 19, 4, 32).translate(0, 27, 0), capMat));
    boss.add(new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 7, 6).translate(0, 32, 0), capMat));
    tutup.add(boss);
  }
  // 4 mur topi + ring (E-1 no. 20, 21) dan 4 baut flens (no. 15)
  for (const [x, z] of [[-34, -40], [34, -40], [-34, 40], [34, 40]]) {
    const y = capY(z);
    tutup.add(new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 2, 16).translate(x, y + 1, z), boltMat));
    tutup.add(new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 6, 6).translate(x, y + 5, z), boltMat));
    tutup.add(new THREE.Mesh(new THREE.SphereGeometry(5.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 8, z), boltMat));
  }
  for (const [x, z] of [[-50, -50], [50, -50], [-50, 50], [50, 50]]) {
    tutup.add(new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 5, 6).translate(x, capSide + 2, z), boltMat));
  }
  tag(tutup, 'tutupKepala');
  label('tutupKepala', cyl, [60, 330, 40]);

  // ===== Knalpot & karburator =====
  const knalpot = part('knalpot', cyl);
  const exCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(72, 196, 0), new THREE.Vector3(92, 190, 0), new THREE.Vector3(108, 160, 2),
    new THREE.Vector3(114, 100, 6), new THREE.Vector3(110, 20, 10), new THREE.Vector3(98, -40, 14),
  ]);
  knalpot.add(new THREE.Mesh(new THREE.TubeGeometry(exCurve, 64, 13, 20), shellMat(0x1f2125, 0.5, 0.6))); // leher knalpot hitam (foto Tiger 2012), ikut tembus pandang supaya gas buang kelihatan
  tag(knalpot, 'knalpot');
  label('knalpot', cyl, [130, 120, 0]);

  // karburator Keihin PE28: venturi Ø28 mm, rumah skep kotak membulat bertutup 2 baut, choke tuas,
  // baut stelan langsam bergerigi, mangkuk pelampung kotak 4 sekrup, corong isap Ø48 mm
  const karbu = part('karburator', cyl);
  // bodi karbu & karet ikut mode tembus pandang supaya aliran isap di dalamnya kelihatan
  const rubber = shellMat(0x222326, 0.85, 0.05);
  const carbMat = shellMat(0x8f9399, 0.5, 0.55);
  const hz = (rad: number, len: number, x: number, y: number, seg = 28) => {
    const g = new THREE.CylinderGeometry(rad, rad, len, seg);
    g.rotateZ(Math.PI / 2);
    g.translate(x, y, 0);
    return g;
  };
  // Bentuk mengikuti foto resmi Keihin PE28 (aftermarket.astemo.com): menara skep bulat, tutup ulir bersegi,
  // karet kabel hitam, choke plunger tegak berkenop jamur, kenop stelan langsam bergerigi mendatar,
  // nipel bensin kuningan, mangkuk pelampung bulat berflens, corong masuk lebar, spigot keluar bercincin.
  const CX = -122; // sumbu menara skep
  const BY = 202; // sumbu lubang venturi
  const hzZ = (rad: number, len: number, x: number, y: number, z: number, seg = 16) =>
    new THREE.CylinderGeometry(rad, rad, len, seg).rotateX(Math.PI / 2).translate(x, y, z);
  const alongX = (pts: [number, number][], x0: number, seg = 40) => {
    const g = lathe(pts, seg); // sumbu Y → putar ke sumbu X, dimulai di x0 menuju −X
    g.rotateZ(Math.PI / 2);
    g.translate(x0, BY, 0);
    return g;
  };
  const screwMat = metal(0xc9ced4, 0.3, 0.9);
  const brassMat = metal(0xc8a24a, 0.3, 0.85);
  const blackPlastic = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.55 });
  const capMatC = shellMat(0xaab4bb, 0.45, 0.5); // tutup skep sedikit lebih terang
  karbu.add(new THREE.Mesh(hz(17, 20, -88, BY), rubber)); // insulator karet (E-1 no. 10)
  // spigot keluar + cincin
  karbu.add(new THREE.Mesh(hz(17.5, 14, -104, BY), carbMat));
  karbu.add(new THREE.Mesh(hz(19.5, 3, -99, BY), carbMat));
  // badan mendatar di bawah menara
  karbu.add(new THREE.Mesh(hz(19, 42, -131, BY), carbMat));
  // corong masuk lebar (lathe: dinding tebal, bibir membulat), sisi udara
  karbu.add(new THREE.Mesh(alongX([[19, 0], [24, 0], [28, 4], [29, 14], [27.5, 18], [24, 18], [21, 6], [19, 4]], -152), carbMat));
  // dua pipa kecil (saluran udara pilot & main air jet) di dasar dalam corong
  for (const z of [-7, 7]) karbu.add(new THREE.Mesh(hz(2.4, 12, -160, BY - 17, 12).translate(0, 0, z), carbMat));
  // menara skep bulat
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(21, 22, 58, 32).translate(CX, 227, 0), carbMat));
  // tulisan timbul KEIHIN (plat tipis) di sisi menara
  karbu.add(new THREE.Mesh(new THREE.BoxGeometry(24, 7, 2).translate(CX - 2, 238, 21.5), carbMat));
  // tutup ulir 12 sisi yang lebih lebar
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(25, 26, 14, 12).translate(CX, 262, 0), capMatC));
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(22, 24, 3, 24).translate(CX, 270.5, 0), capMatC));
  // karet kabel gas hitam tinggi + kabel
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(4.5, 7.5, 28, 16).translate(CX, 286, 0), blackPlastic));
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 30, 10).rotateZ(0.3).translate(CX - 4, 312, 0), rubber));
  // choke: dudukan di sisi kiri menara, mur segi enam hitam, badan plunger, kenop jamur
  {
    const ch = new THREE.Group();
    ch.position.set(CX + 8, 0, -27);
    ch.add(new THREE.Mesh(new THREE.BoxGeometry(16, 14, 12).translate(0, 222, 4), carbMat)); // dudukan menyatu bodi
    ch.add(new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 7, 6).translate(0, 233, 0), blackPlastic)); // mur
    ch.add(new THREE.Mesh(new THREE.CylinderGeometry(6, 6.5, 16, 16).translate(0, 244, 0), blackPlastic)); // badan
    ch.add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 8, 8).translate(0, 255, 0), brassMat)); // batang
    ch.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 8, 4, 20).translate(0, 260, 0), blackPlastic)); // kenop jamur
    karbu.add(ch);
  }
  // nipel bensin kuningan, miring ke bawah, satu sisi dengan choke
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 18, 12).rotateX(-0.9).translate(CX - 10, 194, -26), brassMat));
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 6, 12).rotateX(-0.9).translate(CX - 10, 199, -20), carbMat));
  // kenop stelan langsam: per + kenop hitam bergerigi, mendatar ke sisi kanan
  {
    const ss = new THREE.Group();
    ss.position.set(CX - 6, 196, 20);
    ss.rotation.x = Math.PI / 2;
    ss.add(new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 6, 12).translate(0, 3, 0), carbMat)); // boss
    ss.add(new THREE.Mesh(helix(3.2, 7, 4, 0.6).translate(0, 6, 0), screwMat)); // per
    ss.add(new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 12, 8).translate(0, 10, 0), brassMat)); // ulir
    ss.add(new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 9, 10).translate(0, 17, 0), blackPlastic)); // kenop bergerigi
    ss.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1, 10).translate(0, 22, 0), brassMat)); // kepala kuningan
    karbu.add(ss);
  }
  // sekrup udara kuningan di bawah corong masuk
  karbu.add(new THREE.Mesh(hzZ(2.2, 6, -148, 184, 15, 10), brassMat));
  // flens & mangkuk pelampung bulat + sekrup, tulisan KEIHIN JAPAN, sumbat kuras
  karbu.add(new THREE.Mesh(extrudeY(roundedRect(58, 54, 12), 180, 5, 1).translate(CX, 0, 0), carbMat));
  karbu.add(new THREE.Mesh(lathe([[0, 0], [20, 0], [25, 4], [27, 14], [27, 30], [0, 30]], 40).translate(CX, 150, 0), carbMat));
  for (const [dx, dz] of [[-24, -21], [24, -21], [-24, 21], [24, 21]]) karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 3, 10).translate(CX + dx, 186, dz), screwMat));
  karbu.add(new THREE.Mesh(new THREE.BoxGeometry(22, 6, 2).translate(CX + 4, 176, 27), carbMat)); // KEIHIN JAPAN timbul
  karbu.add(new THREE.Mesh(new THREE.BoxGeometry(9, 6, 9).translate(CX, 147, 0), carbMat)); // sumbat kuras
  // selang overflow & ventilasi bening kemerahan
  const ventMat = new THREE.MeshStandardMaterial({ color: 0xf0a0c0, roughness: 0.25, transparent: true, opacity: 0.55, depthWrite: false });
  for (const pts of [
    [[CX + 20, 170, 18], [CX + 30, 150, 30], [CX + 20, 100, 30], [CX + 10, 60, 20]],
    [[CX - 18, 214, 20], [CX - 26, 196, 32], [CX - 30, 150, 34], [CX - 40, 90, 30]],
  ] as [number, number, number][][]) {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    karbu.add(new THREE.Mesh(new THREE.TubeGeometry(c, 24, 2.6, 8), ventMat));
  }
  // selang bensin dari nipel ke keran tangki
  const fuelHose = new THREE.CatmullRomCurve3([
    new THREE.Vector3(CX - 10, 189, -33), new THREE.Vector3(CX - 14, 184, -48), new THREE.Vector3(-150, 230, -70), new THREE.Vector3(-170, 300, -70),
  ]);
  karbu.add(new THREE.Mesh(new THREE.TubeGeometry(fuelHose, 24, 3.6, 8), rubber));
  // selang karet dari corong ke saringan udara
  const boot = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-168, BY, 0), new THREE.Vector3(-186, 208, 0), new THREE.Vector3(-204, 220, 0),
  ]);
  karbu.add(new THREE.Mesh(new THREE.TubeGeometry(boot, 16, 28, 24), rubber));
  // isi karbu: skep (piston gas) setengah buka, jarum skep, nozzle utama, main jet, pelampung, bensin di mangkuk
  const brightMat = metal(0xd3d7dc, 0.25, 0.9);
  const jetMat = metal(0xb7975a, 0.3, 0.85);
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 30, 24).translate(CX, 225, 0), brightMat)); // skep bulat, bawahnya di y 210 (gas setengah)
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.6, 20, 8).translate(CX, 200, 0), brightMat)); // jarum skep
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 14, 12).translate(CX, 183, 0), jetMat)); // needle jet / nozzle
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 6, 6).translate(CX, 172, 0), jetMat)); // main jet
  const fuelMat = new THREE.MeshStandardMaterial({ color: 0xe0a92a, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.6, depthWrite: false });
  karbu.add(new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 12, 32).translate(CX, 160, 0), fuelMat)); // bensin di mangkuk
  const floatMat = new THREE.MeshStandardMaterial({ color: 0x2f3338, roughness: 0.6 });
  for (const z of [-12, 12]) karbu.add(new THREE.Mesh(new THREE.BoxGeometry(18, 10, 10).translate(CX - 6, 166, z), floatMat)); // pelampung
  tag(karbu, 'karburator');
  label('karburator', cyl, [-170, 290, 0]);

  // ===== Aliran isap: udara masuk, dipercepat di venturi, bensin tersedot dari nozzle =====
  // Jalur: mulut selang karet → venturi → insulator → port isap → dudukan klep isap
  const flowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-248, 226, 0), new THREE.Vector3(-196, 218, 0), new THREE.Vector3(-170, 206, 0),
    new THREE.Vector3(-146, 202, 0), new THREE.Vector3(-122, 202, 0), new THREE.Vector3(-98, 202, 0),
    new THREE.Vector3(-72, 202, 0), new THREE.Vector3(-50, 199, -2), new THREE.Vector3(-32, 190, -5),
    new THREE.Vector3(-19, 179, -8), new THREE.Vector3(-14, 164, -8), new THREE.Vector3(-10, 150, -6),
  ]);
  const FLOW_N = 240;
  const flowPts = flowCurve.getSpacedPoints(FLOW_N);
  const flowTan = flowPts.map((_, i) => flowCurve.getTangentAt(i / FLOW_N));
  const flowLen = flowCurve.getLength();
  let sVent = 0; // jarak sepanjang jalur sampai tengah venturi
  for (let i = 0; i <= FLOW_N; i++) if (flowPts[i].x <= -122) sVent = (i / FLOW_N) * flowLen;
  // jari-jari saluran: corong 18, menyempit 8 di venturi, port 13, mengecil 8 di klep
  const ductR = (s: number) => {
    const fk = Math.max(0, Math.min(FLOW_N - 1e-6, (s / flowLen) * FLOW_N));
    const k = Math.floor(fk);
    const x = flowPts[k].x + (flowPts[k + 1].x - flowPts[k].x) * (fk - k);
    if (x < -150) return 17;
    if (x < -122) return 17 - ((x + 150) / 28) * 9;
    if (x < -96) return 8 + ((x + 122) / 26) * 5;
    if (x < -30) return 13;
    return 13 - Math.min(1, (x + 30) / 18) * 5;
  };
  const flowAt = (s: number, a: number, rr: number, out: THREE.Vector3) => {
    const fk = Math.max(0, Math.min(FLOW_N - 1e-6, (s / flowLen) * FLOW_N));
    const k = Math.floor(fk), w = fk - k;
    const t0 = flowTan[k], t1 = flowTan[k + 1];
    const tx = t0.x + (t1.x - t0.x) * w, ty = t0.y + (t1.y - t0.y) * w;
    const nx = -ty, ny = tx; // normal di bidang XY
    const nl = Math.hypot(nx, ny) || 1;
    const R = ductR(s) * rr;
    out.copy(flowPts[k]).lerp(flowPts[k + 1], w);
    out.x += (nx / nl) * Math.cos(a) * R;
    out.y += (ny / nl) * Math.cos(a) * R;
    out.z += Math.sin(a) * R;
    return out;
  };
  const aliran = new THREE.Group();
  aliran.name = 'aliranIsap';
  karbu.add(aliran);
  const AIR_N = 260, FUEL_N = 110;
  const airMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), AIR_N);
  const fuelMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.2, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffb020, toneMapped: false }), FUEL_N);
  airMesh.frustumCulled = fuelMesh.frustumCulled = false;
  aliran.add(airMesh, fuelMesh);
  const rnd = (i: number, k: number) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  const air = Array.from({ length: AIR_N }, (_, i) => ({ s: rnd(i, 1) * flowLen, a: rnd(i, 2) * Math.PI * 2, rr: Math.sqrt(rnd(i, 3)) * 0.9 }));
  const fuel = Array.from({ length: FUEL_N }, (_, i) => ({ s: sVent - 14 + rnd(i, 4) * (flowLen - sVent + 14), a: rnd(i, 5) * Math.PI * 2, rr: Math.sqrt(rnd(i, 6)) * 0.7 }));
  const airCol = new THREE.Color(0xa8dcff), mixCol = new THREE.Color(0xd8e88a), tmpCol = new THREE.Color();
  const fp = new THREE.Vector3();
  const fd = new THREE.Object3D();
  const A0 = 13 * 13;
  /**
   * ∫ (lift/liftMax) dθ sepanjang langkah kruk frame ini (θ − adv … θ).
   * Dihitung dengan langkah kecil supaya tetap benar walau satu frame melompati
   * beberapa siklus (mode kecepatan asli).
   */
  function openIntegral(thetaDeg: number, adv: number, p: Params, which: 'intake' | 'exhaust') {
    if (adv <= 0) return 0;
    const n = Math.min(240, Math.max(1, Math.ceil(adv / 4)));
    const h = adv / n;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += lifts(thetaDeg - adv + (i + 0.5) * h, p)[which] / p.liftMax;
    return sum * h;
  }
  /**
   * Jarak tampil per frame. Di gerak lambat sebanding dengan bukaan klep; kalau
   * terlalu cepat untuk diikuti mata, dibatasi halus (aliran asli ±70 siklus/detik
   * terlihat sebagai arus yang terus menerus).
   */
  const VIS_MAX = 4.5; // mm per frame di penampang port
  const visStep = (mm: number) => VIS_MAX * (1 - Math.exp(-mm / VIS_MAX));
  function updateFlow(thetaDeg: number, adv: number, p: Params) {
    const base = visStep(1.1 * openIntegral(thetaDeg, adv, p, 'intake')); // udara hanya mengalir saat klep isap terbuka
    air.forEach((q, i) => {
      const R = ductR(q.s);
      q.s += base * (A0 / (R * R)); // kontinuitas: A·v tetap, jadi di venturi lebih cepat
      if (q.s > flowLen) q.s -= flowLen;
      flowAt(q.s, q.a, q.rr, fp);
      fd.position.copy(fp);
      fd.rotation.set(0, 0, 0);
      fd.scale.setScalar(1);
      fd.updateMatrix();
      airMesh.setMatrixAt(i, fd.matrix);
      const mixT = Math.max(0, Math.min(1, (q.s - sVent) / 30));
      airMesh.setColorAt(i, tmpCol.copy(airCol).lerp(mixCol, mixT));
    });
    fuel.forEach((q, i) => {
      if (q.s < sVent) {
        // naik dari ujung nozzle (y 190) ke tengah venturi karena tekanan rendah
        q.s += base * 0.5;
        const h = 14 - (sVent - q.s);
        fd.position.set(-122 + Math.cos(q.a) * 1.5, 190 + Math.max(0, h), Math.sin(q.a) * 1.5);
      } else {
        const R = ductR(q.s);
        q.s += base * (A0 / (R * R)) * 0.92;
        if (q.s > flowLen) q.s = sVent - 14 + rnd(i, q.s) * 4;
        flowAt(q.s, q.a, q.rr * Math.min(1, (q.s - sVent) / 25 + 0.15), fp);
        fd.position.copy(fp);
      }
      fd.rotation.set(0, 0, 0);
      fd.updateMatrix();
      fuelMesh.setMatrixAt(i, fd.matrix);
    });
    airMesh.instanceMatrix.needsUpdate = true;
    fuelMesh.instanceMatrix.needsUpdate = true;
    if (airMesh.instanceColor) airMesh.instanceColor.needsUpdate = true;
  }

  // ===== Aliran buang: gas panas keluar lewat klep buang, port buang, leher knalpot =====
  const exFlowCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(11, 158, 7), new THREE.Vector3(15, 176, 8), new THREE.Vector3(27, 189, 6),
    new THREE.Vector3(45, 196, 3), new THREE.Vector3(72, 196, 0), new THREE.Vector3(92, 190, 0),
    new THREE.Vector3(108, 160, 2), new THREE.Vector3(114, 100, 6), new THREE.Vector3(110, 20, 10),
    new THREE.Vector3(98, -40, 14), new THREE.Vector3(92, -78, 15),
  ]);
  const EX_N = 300;
  const exPts = exFlowCurve.getSpacedPoints(EX_N);
  const exTan = exPts.map((_, i) => exFlowCurve.getTangentAt(i / EX_N));
  const exLen = exFlowCurve.getLength();
  let sOut = exLen; // ujung leher knalpot (y = -40)
  for (let i = EX_N; i >= 0; i--) if (exPts[i].y >= -40) { sOut = (i / EX_N) * exLen; break; }
  const exR = (sv: number) => (sv < 30 ? 8 : sv > sOut ? 9 + (sv - sOut) * 0.45 : 10); // melebar setelah keluar
  const exAt = (sv: number, a: number, rr: number, out: THREE.Vector3) => {
    const fk = Math.max(0, Math.min(EX_N - 1e-6, (sv / exLen) * EX_N));
    const k = Math.floor(fk), w = fk - k;
    const t0 = exTan[k], t1 = exTan[k + 1];
    const tx = t0.x + (t1.x - t0.x) * w, ty = t0.y + (t1.y - t0.y) * w;
    const nx = -ty, ny = tx;
    const nl = Math.hypot(nx, ny) || 1;
    const R = exR(sv) * rr;
    out.copy(exPts[k]).lerp(exPts[k + 1], w);
    out.x += (nx / nl) * Math.cos(a) * R;
    out.y += (ny / nl) * Math.cos(a) * R;
    out.z += Math.sin(a) * R;
    return out;
  };
  const GAS_N = 240;
  const gasMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.7, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), GAS_N);
  gasMesh.frustumCulled = false;
  gasMesh.name = 'aliranBuang';
  knalpot.add(gasMesh);
  const exGas = Array.from({ length: GAS_N }, (_, i) => ({ s: rnd(i, 7) * exLen, a: rnd(i, 8) * Math.PI * 2, rr: Math.sqrt(rnd(i, 9)) * 0.9 }));
  const hotCol = new THREE.Color(0xff6a1a), warmCol = new THREE.Color(0xc98a5a), coolCol = new THREE.Color(0x8d939b);
  function updateExhaust(thetaDeg: number, adv: number, p: Params) {
    // gas hanya mengalir saat klep buang terbuka
    const base = visStep(1.5 * openIntegral(thetaDeg, adv, p, 'exhaust')) * 1.3;
    const drift = visStep(0.25 * Math.max(0, adv)) * 0.5;
    exGas.forEach((q, i) => {
      // sesudah keluar knalpot, asap tetap melayang pelan walau klep tertutup
      q.s += q.s > sOut ? Math.max(base, drift) : base;
      if (q.s > exLen) q.s -= exLen;
      exAt(q.s, q.a, q.rr, fp);
      fd.position.copy(fp);
      fd.rotation.set(0, 0, 0);
      const fade = q.s > sOut ? Math.max(0.05, 1 - (q.s - sOut) / (exLen - sOut)) : 1;
      fd.scale.setScalar(q.s > sOut ? 0.6 + 1.6 * (1 - fade) : 1);
      fd.updateMatrix();
      gasMesh.setMatrixAt(i, fd.matrix);
      const u = q.s / sOut; // makin jauh makin dingin
      if (u < 0.5) tmpCol.copy(hotCol).lerp(warmCol, u / 0.5);
      else tmpCol.copy(warmCol).lerp(coolCol, Math.min(1, (u - 0.5) / 0.5));
      gasMesh.setColorAt(i, tmpCol);
    });
    gasMesh.instanceMatrix.needsUpdate = true;
    if (gasMesh.instanceColor) gasMesh.instanceColor.needsUpdate = true;
  }

  // ===== Kruk as (E-13) =====
  const steel = metal(0x9aa3ad, 0.28, 0.9);
  const crank = part('kruk', cyl);
  // Bentuk mengikuti foto kruk as Tiger: 2 bandul piringan bulat penuh & tebal bertepi papas, naf di muka luar,
  // pen kruk Ø30 tertekan di antara bandul, as kiri tirus beralur pasak (rotor magnet) + ulir,
  // as kanan bergerigi (spline) untuk gigi primer + mur.
  const fly = metal(0x8e959d, 0.3, 0.9);
  const flyDark = metal(0x6c737b, 0.4, 0.8);
  const R = CRANK.webR, T = CRANK.webT, c = 3; // jari-jari, tebal, papasan tepi
  for (const side of [-1, 1] as const) {
    // profil bandul diputar di sumbu Z: muka dalam di |z| = 9, muka luar di |z| = 9 + T
    const zi = 9, zo = 9 + T;
    const prof: [number, number][] = [[12, 0], [R - c, 0], [R, c], [R, T - c], [R - c, T], [21, T], [21, T + 3], [12.5, T + 3]];
    const g = lathe(prof, 72);
    g.rotateX(side > 0 ? Math.PI / 2 : -Math.PI / 2); // lathe di sumbu Y -> sumbu Z
    g.translate(0, 0, side * zi);
    crank.add(new THREE.Mesh(g, fly));
    // ceruk setengah bulan di muka luar sisi pen kruk (bandul lebih ringan di sisi pen = penyeimbang)
    const moon = new THREE.Shape();
    moon.absarc(0, 0, R - 7, (30 * Math.PI) / 180, (150 * Math.PI) / 180, false);
    moon.absarc(0, 0, 27, (150 * Math.PI) / 180, (30 * Math.PI) / 180, true);
    const mz = side > 0 ? zo - 0.6 : -zo - 0.4;
    crank.add(new THREE.Mesh(extrudeZ(moon, mz, 1, 0), flyDark));
    void zo;
  }
  crank.add(cylZ(CRANK.pinD / 2, -9.5, 9.5, steel).translateY(crankR)); // pen kruk Ø30
  // as kiri: tempat bearing -> tirus untuk rotor magnet (beralur pasak) -> ulir + mur
  crank.add(cylZ(CRANK.journalD / 2, -44, -29, steel)); // dudukan bearing & gir keteng
  crank.add(cylZ(CRANK.journalD / 2 + 1, -58, -44, steel));
  const taper = lathe([[0, 0], [11.5, 0], [9, 18], [0, 18]], 32);
  taper.rotateX(-Math.PI / 2);
  taper.translate(0, 0, -58);
  crank.add(new THREE.Mesh(taper, steel));
  crank.add(new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 14).translate(0, 10.5, -66), flyDark)); // pasak
  crank.add(cylZ(6, -84, -76, steel)); // ulir
  crank.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 6, 6).rotateX(Math.PI / 2).translate(0, 0, -83), flyDark)); // mur rotor
  // as kanan: tempat bearing -> spline gigi primer -> ulir + mur
  crank.add(cylZ(CRANK.journalD / 2, 29, 50, steel));
  crank.add(gear(11, 18, 50, 20, steel, 0)); // alur spline
  crank.add(cylZ(7, 70, 76, steel));
  crank.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 6, 6).rotateX(Math.PI / 2).translate(0, 0, 73), flyDark));
  crank.add(gear(PRI_R.crank, PRIMARY.crank, 53, 9, metal(0xb7975a, 0.3, 0.85))); // gigi primer
  tag(crank, 'kruk');
  label('kruk', cyl, [0, -66, 40]);

  // ===== Gir keteng kruk 17T (rantai 25H): ikut berputar dengan kruk as =====
  const girKeteng = part('girKeteng', crank);
  girKeteng.add(gear(SPR_R.crank, CAM_DRIVE.crank, -41.5, 8, metal(0xb4bcc4, 0.25, 0.95), 0));
  girKeteng.add(cylZ(13.5, -42, -33, metal(0x8d949c, 0.3, 0.9))); // naf pada as kiri
  tag(girKeteng, 'girKeteng');
  label('girKeteng', cyl, [-75, 175, -70]);

  // ===== Bearing bola (laher): kruk as kiri-kanan, as utama & as counter kiri-kanan, duduk di rumah bearing bak =====
  const bearing = part('bearing', root);
  const raceMat = metal(0xc9d0d7, 0.2, 0.95);
  const ballMat = metal(0xe8ecef, 0.1, 1.0);
  const ballBearing = (x: number, y: number, rIn: number, rOut: number, z0: number, w: number) => {
    const t = (rOut - rIn) * 0.28; // tebal tiap cincin
    const outer = new THREE.Shape().absarc(0, 0, rOut, 0, Math.PI * 2, false);
    outer.holes.push(circlePath(0, 0, rOut - t));
    const inner = new THREE.Shape().absarc(0, 0, rIn + t, 0, Math.PI * 2, false);
    inner.holes.push(circlePath(0, 0, rIn));
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    g.add(new THREE.Mesh(extrudeZ(outer, z0, w, 0.4, 40), raceMat));
    g.add(new THREE.Mesh(extrudeZ(inner, z0, w, 0.4, 40), raceMat));
    const pr = (rIn + rOut) / 2, br = (rOut - rIn - 2 * t) / 2 + 0.6;
    const n = Math.floor((2 * Math.PI * pr) / (br * 2.3));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.add(new THREE.Mesh(new THREE.SphereGeometry(br, 14, 10).translate(pr * Math.cos(a), pr * Math.sin(a), z0 + w / 2), ballMat));
    }
    bearing.add(g);
  };
  // kruk as: 6305 (Ø62 × Ø25 × 17) di kiri & kanan
  // (lebar digambar sedikit lebih tipis supaya muat di dinding bak antara gir keteng/magnet dan gigi primer)
  ballBearing(0, 0, 12.5, 31, -57, 13);
  ballBearing(0, 0, 12.5, 31, 36, 13);
  // as utama 6204 (Ø47 × Ø20 × 14), as counter 6205 (Ø52 × Ø25 × 15)
  ballBearing(-88, -4, 10, 23.5, -57, 12);
  ballBearing(-88, -4, 10, 23.5, 31, 13);
  ballBearing(-146, 18, 12.5, 26, -56, 11);
  ballBearing(-146, 18, 12.5, 26, 31, 13);
  tag(bearing, 'bearing');
  label('bearing', root, [30, -40, 60]);

  // ===== Generator di ujung kiri kruk as (E-9) =====
  const generator = part('generator', crank);
  generator.add(new THREE.Mesh(
    (() => { const g = lathe([[13, 0], [48, 0], [48, 22], [45, 22], [45, 3], [13, 3]], 48); g.rotateX(-Math.PI / 2); g.translate(0, 0, -58); return g; })(),
    metal(0x3d4249, 0.4, 0.8),
  ));
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(6, 18, 16), metal(i % 2 ? 0xc4483e : 0x3e74c4, 0.5, 0.3));
    const a = (i / 6) * Math.PI * 2;
    m.position.set(42 * Math.cos(a), 42 * Math.sin(a), -69);
    m.rotation.z = a;
    generator.add(m);
  }
  // tanda timing di kulit luar rotor (ikut berputar dengan kruk as):
  // TMA = titik mati atas (0°), TMB = titik mati bawah (180°), F = saat pengapian langsam (10° sebelum TMA).
  // Kruk berputar searah jarum jam (dilihat dari kanan), jadi tanda di sudut a tiba di bawah penunjuk saat θ = −a:
  // TMA saat θ = 0°, TMB saat θ = 180°, F saat θ = 350° (10° sebelum TMA).
  const markMat = metal(0xf2f4f6, 0.35, 0.3);
  const markF = metal(0xf0c040, 0.35, 0.3);
  const rimMark = (a: number, text: string, textA: number, mat: THREE.Material) => {
    const ar = a * D2R;
    const line = new THREE.BoxGeometry(1.6, 1.2, 9);
    line.rotateZ(-ar);
    line.translate(48.7 * Math.sin(ar), 48.7 * Math.cos(ar), -75);
    generator.add(new THREE.Mesh(line, mat));
    const tr = textA * D2R;
    const rad = new THREE.Vector3(Math.sin(tr), Math.cos(tr), 0);
    const tan = new THREE.Vector3(Math.cos(tr), -Math.sin(tr), 0);
    const g = blockText(text, 5, 0.8);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(tan, new THREE.Vector3(0, 0, -1), rad));
    g.translate(rad.x * 49.4, rad.y * 49.4, -68);
    generator.add(new THREE.Mesh(g, mat));
  };
  rimMark(0, 'TMA', -13, markMat);
  rimMark(180, 'TMB', 167, markMat);
  rimMark(ignAdvance(1400), 'F', ignAdvance(1400) + 6, markF);
  tag(generator, 'generator');
  label('generator', root, [0, 30, -100]);
  // penunjuk tetap di bak (lubang intip timing): segitiga menunjuk ke kulit rotor searah sumbu silinder
  const pointer = new THREE.Group();
  const tri = new THREE.Shape();
  tri.moveTo(0, 50.5); tri.lineTo(-4, 58); tri.lineTo(4, 58); tri.closePath();
  pointer.add(new THREE.Mesh(extrudeZ(tri, -80, 12, 0), metal(0xe0533d, 0.4, 0.3)));
  cyl.add(pointer);
  tag(pointer, 'generator');

  // ===== Spul / stator (E-9): inti besi 12 kutub + lilitan, DIAM di dalam rotor, dibaut ke tutup magnet =====
  // 11 lilitan pengisian (lampu & aki) + 1 lilitan eksiter (sumber tegangan CDI, kabel merah).
  const spul = part('spul', cyl);
  const POLES = 12, EXC_AT = -20; // sudut lilitan eksiter, derajat searah jarum jam dari arah TMA
  const polar = (aDeg: number, rr: number) => [rr * Math.sin(aDeg * D2R), rr * Math.cos(aDeg * D2R)] as [number, number];
  const rotRect = (aDeg: number, r0: number, r1: number, w: number) => {
    // persegi panjang radial dari r0 ke r1 selebar w, diputar ke sudut aDeg
    const sa = Math.sin(aDeg * D2R), ca = Math.cos(aDeg * D2R);
    const pt = (rr: number, t: number) => new THREE.Vector2(rr * sa + t * ca, rr * ca - t * sa);
    return new THREE.Shape([pt(r0, -w / 2), pt(r1, -w / 2), pt(r1, w / 2), pt(r0, w / 2)]);
  };
  const coreGeos: THREE.BufferGeometry[] = [];
  const ring = new THREE.Shape().absarc(0, 0, 23, 0, Math.PI * 2, false);
  ring.holes.push(circlePath(0, 0, 16));
  coreGeos.push(extrudeZ(ring, -77, 13, 0, 48));
  const coilGeos: THREE.BufferGeometry[] = [];
  let excGeo: THREE.BufferGeometry | null = null;
  for (let i = 0; i < POLES; i++) {
    const a = EXC_AT + (i * 360) / POLES;
    coreGeos.push(extrudeZ(rotRect(a, 22, 34, 6), -77, 13, 0)); // gigi kutub
    const shoe = new THREE.Shape();
    const m0 = (90 - a - 11) * D2R, m1 = (90 - a + 11) * D2R; // sepatu kutub selebar 22°
    shoe.absarc(0, 0, 37, m0, m1, false);
    shoe.absarc(0, 0, 33, m1, m0, true);
    coreGeos.push(extrudeZ(shoe, -77, 13, 0, 6));
    const coil = extrudeZ(rotRect(a, 23.5, 32.5, i === 0 ? 13 : 11), i === 0 ? -80 : -79, i === 0 ? 19 : 17, 1.2, 4);
    if (i === 0) excGeo = coil; else coilGeos.push(coil);
  }
  spul.add(new THREE.Mesh(mergeGeometries(coreGeos), metal(0x5f666e, 0.45, 0.75))); // inti besi berlapis
  spul.add(new THREE.Mesh(mergeGeometries(coilGeos), metal(0xc0702f, 0.35, 0.85))); // tembaga email
  spul.add(new THREE.Mesh(excGeo!, metal(0x7a2a1c, 0.45, 0.6))); // lilitan eksiter: kawat halus, lebih banyak lilitan
  // 3 baut dudukan stator ke tutup magnet
  for (const a of [EXC_AT + 15, EXC_AT + 135, EXC_AT + 255]) {
    const [bx, by] = polar(a, 19.5);
    spul.add(cylZ(2.6, -82, -76, metal(0xc9ced4, 0.3, 0.9)).translateX(bx).translateY(by));
  }
  tag(spul, 'spul');
  label('spul', cyl, [-55, -20, -110]);
  const EXC_POS = polar(EXC_AT, 30);

  // ===== Stang piston =====
  const stang = part('stang', cyl);
  // stang I-beam (foto): mata besar Ø36 berisi bearing jarum di pen kruk Ø30, mata kecil untuk pen piston Ø15
  const rodMat = metal(0x5f6c7a, 0.32, 0.85);
  const bigEye = new THREE.Shape().absarc(0, 0, 25, 0, Math.PI * 2, false);
  bigEye.holes.push(circlePath(0, 0, 18));
  stang.add(new THREE.Mesh(extrudeZ(bigEye, -7, 14, 1), rodMat));
  const smallEye = new THREE.Shape().absarc(0, rodL, 11.5, 0, Math.PI * 2, false);
  smallEye.holes.push(circlePath(0, rodL, 7.8));
  stang.add(new THREE.Mesh(extrudeZ(smallEye, -6, 12, 1), rodMat));
  const beam = (pts: [number, number][], z0: number, w: number) => {
    const sh = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    sh.closePath();
    stang.add(new THREE.Mesh(extrudeZ(sh, z0, w, 0.6), rodMat));
  };
  const y0 = 22, y1 = rodL - 10;
  beam([[-11, y0], [-5.5, y0], [-3.5, y1], [-7.5, y1]], -7, 14); // rusuk kiri
  beam([[5.5, y0], [11, y0], [7.5, y1], [3.5, y1]], -7, 14); // rusuk kanan
  beam([[-6, y0], [6, y0], [4, y1], [-4, y1]], -2.5, 5); // badan tipis di tengah (profil I)
  // bearing jarum: sangkar kuningan + rol jarum
  const cage = new THREE.Shape().absarc(0, 0, 17.6, 0, Math.PI * 2, false);
  cage.holes.push(circlePath(0, 0, 15.4));
  stang.add(new THREE.Mesh(extrudeZ(cage, -6, 12, 0, 48), metal(0xc29a4a, 0.3, 0.85)));
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    stang.add(cylZ(1.3, -5.5, 5.5, metal(0xdfe4e8, 0.15, 1), 8).translateX(16.5 * Math.cos(a)).translateY(16.5 * Math.sin(a)));
  }
  tag(stang, 'stang');

  // ===== Piston (E-13) =====
  const piston = part('piston', cyl);
  const CH = SPEC.compressionHeight;
  piston.add(new THREE.Mesh(lathe([
    [0, CH + 0.8], [18, CH + 0.6], [30.5, CH], [31.6, CH - 1], [31.6, -24], [29, -24], [29, CH - 9], [0, CH - 9],
  ], 64), metal(0xdfe2e6, 0.3, 0.75)));
  const ringMat = metal(0x2f3338, 0.35, 0.9);
  for (const y of [CH - 4, CH - 7.5, CH - 11]) {
    const t = new THREE.TorusGeometry(31.7, 0.8, 6, 64);
    t.rotateX(Math.PI / 2);
    t.translate(0, y, 0);
    piston.add(new THREE.Mesh(t, ringMat));
  }
  piston.add(cylZ(7.5, -27, 27, steel)); // pena piston
  tag(piston, 'piston');
  label('piston', piston, [-44, CH, 0]);

  // ===== Ruang bakar (gas) =====
  const gas = part('gas', cyl);
  const gasMat = new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.4, depthWrite: false });
  const gasCol = new THREE.Mesh(new THREE.CylinderGeometry(BORE_R - 0.4, BORE_R - 0.4, 1, 48).translate(0, 0.5, 0), gasMat);
  gas.add(gasCol);
  const domeH = 9;
  const domeR = (BORE_R * BORE_R + domeH * domeH) / (2 * domeH);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(domeR, 48, 12, 0, Math.PI * 2, 0, Math.asin(BORE_R / domeR)), gasMat);
  dome.position.y = DECK + domeH - domeR;
  gas.add(dome);
  tag(gas, 'gas');
  label('gas', cyl, [0, 205, 70]);

  // ===== Busi =====
  const busi = part('busi', cyl);
  const plugDir = new THREE.Vector3(0.12, 0.55, 0.83).normalize();
  const plugTip = new THREE.Vector3(0, 175, 20);
  const plug = new THREE.Group();
  plug.position.copy(plugTip);
  plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), plugDir);
  plug.add(new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 18, 16).translate(0, 9, 0), steel));
  plug.add(new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 8, 6).translate(0, 22, 0), steel));
  plug.add(new THREE.Mesh(new THREE.CylinderGeometry(5.5, 6.5, 26, 16).translate(0, 39, 0), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.3 })));
  plug.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 34, 16).translate(0, 60, 0), new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.7 })));
  busi.add(plug);
  const spark = new THREE.Mesh(new THREE.SphereGeometry(5, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.95 }));
  spark.position.copy(plugTip);
  busi.add(spark);
  const sparkLight = new THREE.PointLight(0xffb347, 0, 260, 1.4);
  sparkLight.position.copy(plugTip);
  busi.add(sparkLight);
  tag(busi, 'busi');
  label('busi', cyl, [10, 245, 80]);

  // ===== Sistem pengapian CDI (E-9 no. 2 pulser, F-30 CDI & koil) =====
  // sudut searah jarum jam dari +Y (arah putar kruk) → koordinat XY
  const cw = (deg: number, rad: number) => new THREE.Vector2(rad * Math.sin(deg * D2R), rad * Math.cos(deg * D2R));
  // posisi pulser, derajat searah jarum jam dari arah sumbu silinder (TMA). Pada Tiger pulser ada di DEPAN titik
  // mati rotor (sisi depan-atas magnet). Tonjolan pemicu di rotor dihitung dari sudut ini, jadi saat pulsa tetap 30°/10° sebelum TMA.
  const PULSER_AT = 60;
  // tonjolan pemicu di kulit luar rotor; tepi depan tiba di pulser saat θ = 360° − 35°
  {
    const aLead = PULSER_AT - (360 - PULSER.lead), aTrail = aLead - (PULSER.lead - PULSER.trail);
    const f1 = (90 - aLead) * D2R, f2 = (90 - aTrail) * D2R; // ke sudut matematika
    const bump = new THREE.Shape();
    bump.absarc(0, 0, 51.5, f1, f2, false);
    bump.absarc(0, 0, 47.5, f2, f1, true);
    const relMat = metal(0xb9c0c8, 0.3, 0.9);
    generator.add(new THREE.Mesh(extrudeZ(bump, -73, 11, 0.6, 2), relMat));
  }
  const pulser = part('pulser', cyl);
  const pulserGlow = new THREE.MeshStandardMaterial({ color: 0xb06a2a, roughness: 0.4, metalness: 0.5, emissive: 0xffa040, emissiveIntensity: 0 });
  {
    const pp = cw(PULSER_AT, 60);
    const g = new THREE.Group();
    g.position.set(pp.x, pp.y, -68);
    g.rotation.z = -PULSER_AT * D2R; // sumbu lokal +Y mengarah keluar radial
    g.add(new THREE.Mesh(new THREE.BoxGeometry(16, 14, 14), new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.6 }))); // badan resin
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 8, 16).translate(0, -10, 0), pulserGlow)); // lilitan
    g.add(new THREE.Mesh(new THREE.BoxGeometry(5, 4, 5).translate(0, -15, 0), metal(0x9aa1a9, 0.3, 0.9))); // inti besi menghadap rotor
    g.add(new THREE.Mesh(new THREE.BoxGeometry(34, 3, 12).translate(0, 7, 0), metal(0x7c828a, 0.4, 0.8))); // pelat dudukan
    for (const x of [-13, 13]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 4, 6).translate(x, 10, 0), metal(0xc9ced4, 0.3, 0.9)));
    pulser.add(g);
  }
  tag(pulser, 'pulser');
  label('pulser', cyl, [90, 70, -120]);

  // CDI di rangka, di belakang atas mesin; koil di bawah tangki dekat kepala silinder
  const CDI_P = new THREE.Vector3(-215, 318, -40);
  const cdi = part('cdi', cyl);
  const cdiMat = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.5, emissive: 0x3aa0ff, emissiveIntensity: 0 });
  cdi.add(new THREE.Mesh(extrudeY(roundedRect(58, 40, 6), -11, 22, 2).translate(CDI_P.x, CDI_P.y, CDI_P.z), cdiMat));
  cdi.add(new THREE.Mesh(extrudeY(roundedRect(66, 48, 8), -15, 4, 0).translate(CDI_P.x, CDI_P.y, CDI_P.z), new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.9 }))); // karet bantalan
  cdi.add(new THREE.Mesh(new THREE.BoxGeometry(14, 12, 24).translate(CDI_P.x + 34, CDI_P.y, CDI_P.z), new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.6 }))); // soket kabel
  tag(cdi, 'cdi');
  label('cdi', cyl, [-250, 360, -40]);

  const COIL_P = new THREE.Vector3(-85, 352, 72);
  const koil = part('koil', cyl);
  const koilMat = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.45, emissive: 0xff7a2a, emissiveIntensity: 0 });
  koil.add(new THREE.Mesh(hz(13, 52, COIL_P.x, COIL_P.y, 24).translate(0, 0, COIL_P.z), koilMat));
  koil.add(new THREE.Mesh(hz(8, 10, COIL_P.x + 31, COIL_P.y, 16).translate(0, 0, COIL_P.z), new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.6 }))); // menara tegangan tinggi
  koil.add(new THREE.Mesh(new THREE.BoxGeometry(56, 3, 34).translate(COIL_P.x, COIL_P.y + 15, COIL_P.z), metal(0x6c737b, 0.4, 0.8))); // braket
  // kabel busi (tegangan tinggi) ke cop busi
  const plugCapTop = plugTip.clone().addScaledVector(plugDir, 77);
  const htCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(COIL_P.x + 36, COIL_P.y, COIL_P.z),
    new THREE.Vector3(-20, 350, 90), new THREE.Vector3(18, 300, 104),
    plugCapTop.clone().addScaledVector(plugDir, 18), plugCapTop,
  ]);
  const htMat = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.7, emissive: 0x9fb7ff, emissiveIntensity: 0 });
  koil.add(new THREE.Mesh(new THREE.TubeGeometry(htCurve, 40, 3.5, 10), htMat));
  tag(koil, 'koil');
  label('koil', cyl, [-85, 392, 72]);

  // kabel bodi: pulser → CDI (hijau-putih), spul pengisi → CDI (hitam-merah), CDI → koil (hitam-kuning)
  const wire = (pts: number[][], color: number, parent: THREE.Object3D) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, emissive: color, emissiveIntensity: 0 });
    parent.add(new THREE.Mesh(new THREE.TubeGeometry(c, 60, 1.8, 6), m));
    return { curve: c, mat: m };
  };
  const pp0 = cw(PULSER_AT, 70);
  const wPulse = wire([[pp0.x, pp0.y, -68], [pp0.x + 4, pp0.y + 18, -96], [24, 76, -100], [-50, 92, -104], [-150, 170, -100], [-200, 270, -70], [CDI_P.x + 40, CDI_P.y, CDI_P.z - 6]], 0x3fae5a, pulser);
  const wExc = wire([[EXC_POS[0], EXC_POS[1], -80], [-20, 58, -86], [-40, 90, -102], [-160, 180, -106], [-206, 272, -78], [CDI_P.x + 40, CDI_P.y, CDI_P.z + 6]], 0xb2352d, cdi);
  const wCoil = wire([[CDI_P.x + 40, CDI_P.y + 2, CDI_P.z], [-160, 340, 0], [-130, 352, 50], [COIL_P.x - 27, COIL_P.y, COIL_P.z]], 0xd8b52a, cdi);
  // titik pulsa listrik yang berjalan di kabel
  const pulseDotMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0, toneMapped: false });
  const dotPulse = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 8), pulseDotMat);
  const dotFire = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 8), pulseDotMat);
  dotPulse.visible = dotFire.visible = false;
  pulser.add(dotPulse);
  koil.add(dotFire);
  const firePath = (u: number, out: THREE.Vector3) => (u < 0.5 ? out.copy(wCoil.curve.getPointAt(u * 2)) : out.copy(htCurve.getPointAt((u - 0.5) * 2)));

  // ===== Mekanisme klep (E-2) =====
  const CAM = new THREE.Vector2(0, 257);
  const CAM_BASE = 14;
  const VALVE_LEN = 100;
  const VALVE_ANGLE = 18;
  const SPRING_SEAT = 52; // jarak dudukan per dari dudukan klep, sepanjang sumbu klep
  const RETAINER = 90;

  interface Side {
    id: 'klepIsap' | 'klepBuang';
    sign: -1 | 1; // −1 isap (belakang), +1 buang (depan)
    seat: THREE.Vector2;
    z: number;
    headR: number;
    padAngle: number; // arah titik sentuh rocker di noken as (derajat dari +X)
  }
  const sides: Side[] = [
    // kepala klep isap Ø31,5 mm, buang Ø27 mm (diameter bore 63,5 mm)
    { id: 'klepIsap', sign: -1, seat: new THREE.Vector2(-15.25, 175), z: -8, headR: VALVE.intake / 2, padAngle: 110 },
    { id: 'klepBuang', sign: 1, seat: new THREE.Vector2(15.75, 175), z: 8, headR: VALVE.exhaust / 2, padAngle: 70 },
  ];

  const noken = part('noken', cyl);
  const camGroup = new THREE.Group();
  camGroup.position.set(CAM.x, CAM.y, 0);
  noken.add(camGroup);
  const camMat = metal(0xc9a54a, 0.25, 0.9);
  camGroup.add(cylZ(9, -40, 24, camMat));
  const camSprocket = gear(SPR_R.cam, CAM_DRIVE.cam, -41.5, 8, metal(0xb4bcc4, 0.25, 0.95), 6); // 34T
  camGroup.add(camSprocket);
  const lobes: THREE.Mesh[] = [];
  for (const s of sides) {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), camMat);
    camGroup.add(m);
    lobes.push(m);
    void s;
  }
  tag(noken, 'noken');
  tag(camSprocket, 'girKeteng'); // gir 34T ikut berputar dengan noken as, tapi termasuk komponen gir keteng
  label('noken', cyl, [-10, 257, -80]);

  const rocker = part('rocker', cyl);
  const perKlep = part('perKlep', cyl);
  const rockerMat = metal(0x8792a0, 0.3, 0.85);
  const springOuterMat = metal(0x3fa66b, 0.35, 0.6);
  const springInnerMat = metal(0x2c7a50, 0.35, 0.6);

  interface Live {
    side: Side;
    valve: THREE.Group;
    springs: THREE.Group;
    rocker: THREE.Group;
    padArm: number; // jarak pivot ke titik sentuh noken as
    valveArm: number; // jarak pivot ke ujung klep
    padDir: THREE.Vector2;
  }
  const live: Live[] = [];

  for (const s of sides) {
    const frame = new THREE.Group();
    frame.position.set(s.seat.x, s.seat.y, s.z);
    frame.rotation.z = -s.sign * VALVE_ANGLE * D2R; // sumbu klep miring keluar
    cyl.add(frame);
    const axis = new THREE.Vector2(s.sign * Math.sin(VALVE_ANGLE * D2R), Math.cos(VALVE_ANGLE * D2R));
    const tip = s.seat.clone().addScaledVector(axis, VALVE_LEN);

    // klep (ikut turun saat dibuka)
    const valveGroup = part(s.id, frame);
    const vMat = metal(s.sign < 0 ? 0x7fa8d9 : 0xd98a6c, 0.3, 0.85);
    valveGroup.add(new THREE.Mesh(lathe([
      [0, -1.6], [s.headR, -1.6], [s.headR, 0], [s.headR - 3.5, 2.2], [3.5, 9], [VALVE.stem / 2, 16], [VALVE.stem / 2, VALVE_LEN], [0, VALVE_LEN],
    ], 40), vMat));
    // retainer + cotter
    valveGroup.add(new THREE.Mesh(lathe([[3, RETAINER - 2], [13, RETAINER - 1], [13, RETAINER + 1], [3, RETAINER + 1.5]], 32), steel));
    tag(valveGroup, s.id);

    // per klep ganda (luar + dalam), panjangnya mengikuti retainer
    const springGroup = new THREE.Group();
    springGroup.position.y = SPRING_SEAT;
    frame.add(springGroup);
    const installed = RETAINER - 1 - SPRING_SEAT;
    springGroup.add(new THREE.Mesh(helix(11.5, installed, 6.5, 1.5), springOuterMat));
    springGroup.add(new THREE.Mesh(helix(7.8, installed, 8, 1.1), springInnerMat));
    springGroup.userData.installed = installed;
    tag(springGroup, 'perKlep');
    // dudukan per tetap (tidak bergerak)
    const seatRing = new THREE.Mesh(lathe([[3.2, SPRING_SEAT - 1.5], [13, SPRING_SEAT - 1.5], [13, SPRING_SEAT], [3.2, SPRING_SEAT]], 32), steel);
    frame.add(tag(seatRing, 'perKlep'));

    // rocker arm: tuas dengan pivot di tengah
    const pivot = new THREE.Vector2(s.sign * 25, 281);
    const padDir = new THREE.Vector2(Math.cos(s.padAngle * D2R), Math.sin(s.padAngle * D2R));
    const pad = CAM.clone().addScaledVector(padDir, CAM_BASE);
    const toPad = pad.clone().sub(pivot);
    const toTip = tip.clone().sub(pivot);
    const rg = new THREE.Group();
    rg.position.set(pivot.x, pivot.y, s.z);
    rocker.add(rg);
    const arm = (to: THREE.Vector2, w: number, h: number) => {
      const len = to.length();
      const b = new THREE.Mesh(new THREE.BoxGeometry(len, h, w).translate(len / 2, 0, 0), rockerMat);
      b.rotation.z = Math.atan2(to.y, to.x);
      return b;
    };
    rg.add(cylZ(7.5, -6, 6, rockerMat));
    rg.add(arm(toPad, 9, 8));
    rg.add(arm(toTip, 9, 8));
    const padBlock = new THREE.Mesh(new THREE.BoxGeometry(9, 4, 10), metal(0xb9c2cc, 0.2, 0.9));
    padBlock.position.set(toPad.x, toPad.y + 1.5, 0);
    rg.add(padBlock);
    // sekrup penyetel celah klep + mur
    const screw = new THREE.Group();
    screw.position.set(toTip.x, toTip.y, 0);
    screw.rotation.z = -s.sign * VALVE_ANGLE * D2R;
    screw.add(new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 16, 12).translate(0, 7, 0), steel));
    screw.add(new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 4, 6).translate(0, 12, 0), steel));
    rg.add(screw);
    // poros rocker (diam)
    const shaft = cylZ(4, s.z - 14, s.z + 14, steel);
    shaft.position.set(pivot.x, pivot.y, 0);
    rocker.add(shaft);

    live.push({
      side: s, valve: valveGroup, springs: springGroup, rocker: rg,
      padArm: Math.abs(toPad.x), valveArm: Math.abs(toTip.x), padDir,
    });
  }
  tag(rocker, 'rocker');
  label('rocker', cyl, [-70, 300, 0]);
  label('klepIsap', cyl, [-60, 240, -40]);
  label('klepBuang', cyl, [70, 212, -30]);
  label('perKlep', cyl, [75, 250, 30]);

  // ===== Rantai keteng (E-3) =====
  const rantai = part('rantai', cyl);
  const CHAIN_Z = -37.5;
  const chainHull = hullPoints([[0, 0, SPR_R.crank], [CAM.x, CAM.y, SPR_R.cam]], 120);
  const cum: number[] = [0];
  for (let i = 1; i <= chainHull.length; i++) {
    const a = chainHull[i - 1], b = chainHull[i % chainHull.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const chainLen = cum[cum.length - 1];
  const PITCH = CAM_PITCH;
  const linkCount = Math.round(chainLen / PITCH);
  const links = new THREE.InstancedMesh(new THREE.BoxGeometry(PITCH * 0.92, 3.2, 7), metal(0x4a4f56, 0.4, 0.9), linkCount);
  rantai.add(links);
  const chainPoint = (s: number) => {
    s = ((s % chainLen) + chainLen) % chainLen;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
    const a = chainHull[lo], b = chainHull[(lo + 1) % chainHull.length];
    const t = (s - cum[lo]) / (cum[lo + 1] - cum[lo] || 1);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
  const dummy = new THREE.Object3D();
  tag(rantai, 'rantai');
  label('rantai', cyl, [0, 130, -90]);

  // ===== Transmisi & kopling (E-6, E-14) =====
  // as utama di belakang kruk as, hampir sejajar (foto krengkes & tutup kanan terkoreksi), |MAIN| = 88 mm = jarak primer
  const MAIN = new THREE.Vector2(-88, -4);
  const COUNTER = new THREE.Vector2(-146, 18);
  const transmisi = part('transmisi', root);
  const mainShaft = new THREE.Group();
  mainShaft.position.set(MAIN.x, MAIN.y, 0);
  const counterShaft = new THREE.Group();
  counterShaft.position.set(COUNTER.x, COUNTER.y, 0);
  transmisi.add(mainShaft, counterShaft);
  mainShaft.add(cylZ(8, -46, 78, steel));
  counterShaft.add(cylZ(9, -64, 46, steel));
  const gearMats = GEARS.map(() => metal(0x8f969e, 0.3, 0.85));
  const CD = MAIN.distanceTo(COUNTER); // jarak as utama ke as counter
  GEARS.forEach(([zm, zc], i) => {
    const z0 = -44 + i * 12.5;
    const rm = (CD * zm) / (zm + zc), rc = CD - rm;
    mainShaft.add(gear(rm, zm, z0, 9, gearMats[i], i === 0 ? 0 : 8.5));
    counterShaft.add(gear(rc, zc, z0, 9, gearMats[i], 9.5));
  });
  // gir depan 13T, rantai 428 (pitch 12,7 mm): r = p / (2·sin(180°/z))
  counterShaft.add(gear(12.7 / (2 * Math.sin(Math.PI / FINAL.front)), FINAL.front, -64, 7, metal(0x2f3236, 0.4, 0.8)));
  tag(transmisi, 'transmisi');
  label('transmisi', root, [-150, 50, 0]);

  // Kopling basah multi-plat sesuai E-6, disusun dari dalam (dekat bak) ke luar (tutup kanan)
  const kopling = part('kopling', mainShaft);
  const brass = metal(0xb7975a, 0.3, 0.85);
  const outerMat = metal(0x9aa3ad, 0.35, 0.8);
  // no. 2 rumah kopling: gigi besar primer + dinding berjari 8 celah
  kopling.add(gear(PRI_R.clutch, PRIMARY.clutch, 52, 6, brass)); // 68T
  kopling.add(new THREE.Mesh(extrudeZ(new THREE.Shape().absarc(0, 0, 64, 0, Math.PI * 2, false), 58, 3, 0), outerMat));
  const SLOTS = 8;
  const fingers: THREE.BufferGeometry[] = [];
  for (let i = 0; i < SLOTS; i++) {
    const a0 = (i / SLOTS) * Math.PI * 2 + 0.13, a1 = ((i + 1) / SLOTS) * Math.PI * 2 - 0.13;
    const f = new THREE.Shape();
    f.absarc(0, 0, 64, a0, a1, false);
    f.absarc(0, 0, 60.5, a1, a0, true);
    fingers.push(extrudeZ(f, 61, 25, 0, 8));
  }
  kopling.add(new THREE.Mesh(mergeGeometries(fingers), outerMat));
  // no. 3 pusat kopling (hub beralur)
  kopling.add(gear(42, 36, 61, 23, metal(0x7f8790, 0.35, 0.85), 12));
  // no. 6/7 kampas (5 buah, bertelinga 8 masuk celah rumah) + no. 8 plat besi (4 buah, gigi dalam)
  const fricMat = metal(0x8a5a32, 0.75, 0.15);
  const steelPlate = metal(0xc3c9cf, 0.3, 0.85);
  const friction = () => {
    const sh = new THREE.Shape();
    const n = SLOTS * 2;
    for (let i = 0; i <= n * 8; i++) {
      const a = (i / (n * 8)) * Math.PI * 2;
      const seg = Math.floor(i / 8) % 2;
      const rr = seg === 0 ? 63 : 59;
      const x = rr * Math.cos(a + Math.PI / SLOTS / 2 - 0.13), y = rr * Math.sin(a + Math.PI / SLOTS / 2 - 0.13);
      if (i === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
    }
    sh.holes.push(circlePath(0, 0, 45));
    return sh;
  };
  const plate = () => {
    const sh = new THREE.Shape().absarc(0, 0, 58, 0, Math.PI * 2, false);
    sh.holes.push(gearShape(42.5, 36, 3));
    return sh;
  };
  let zc = 63;
  for (let i = 0; i < 9; i++) {
    const isFric = i % 2 === 0;
    kopling.add(new THREE.Mesh(extrudeZ(isFric ? friction() : plate(), zc, isFric ? 2.4 : 1.4, 0, 6), isFric ? fricMat : steelPlate));
    zc += isFric ? 2.4 : 1.4;
  }
  // no. 9 plat penekan dengan 4 tiang
  kopling.add(new THREE.Mesh(extrudeZ(new THREE.Shape().absarc(0, 0, 58, 0, Math.PI * 2, false), zc, 2.5, 0.5), steelPlate));
  zc += 2.5;
  // no. 12 per kopling (4) + no. 10 plat lifter + no. 14 baut (4) + no. 15 mur kunci + no. 17 bearing
  const liftSh = roundedRect(46, 46, 12);
  liftSh.holes.push(circlePath(0, 0, 10));
  kopling.add(new THREE.Mesh(extrudeZ(liftSh, zc + 6, 3, 0.5), outerMat));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const px = 24 * Math.cos(a), py = 24 * Math.sin(a);
    const spr = new THREE.Mesh(helix(5.5, 6, 3, 0.9).rotateX(Math.PI / 2).translate(px, py, zc), metal(0x30343a, 0.4, 0.8));
    kopling.add(spr);
    kopling.add(cylZ(4, zc - 2.5, zc + 6, outerMat).translateX(px).translateY(py)); // tiang
    const bh = new THREE.CylinderGeometry(4.5, 4.5, 3, 6);
    bh.rotateX(Math.PI / 2);
    bh.translate(px, py, zc + 10.5);
    kopling.add(new THREE.Mesh(bh, steel));
  }
  const nut = new THREE.CylinderGeometry(11, 11, 6, 6);
  nut.rotateX(Math.PI / 2);
  nut.translate(0, 0, zc + 3);
  kopling.add(new THREE.Mesh(nut, steel));
  kopling.add(cylZ(10, zc + 6, zc + 11, metal(0x6c737b, 0.3, 0.9)));
  tag(kopling, 'kopling');
  label('kopling', root, [-88, -4, 110]);

  // ===== Penegang rantai keteng (E-3): sepatu penegang di jalur belakang, pemandu di jalur depan, lifter tembus dinding silinder =====
  const penegang = part('penegang', cyl);
  const slipperMat = metal(0x2a2d31, 0.7, 0.2); // plastik/karet hitam
  const strip = (side: 1 | -1, bow: number) => {
    // pita melengkung sejajar jalur rantai antara gir kruk (r 17,3) dan gir noken as (r 34,4)
    const pts: [number, number][] = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const y = 62 + t * 128; // mulai di atas bandul kruk (R 55) dan berhenti di bawah dudukan per klep (y ≈ 224)
      const xLine = side * (SPR_R.crank + (SPR_R.cam - SPR_R.crank) * (y / 257)) + side * 4;
      pts.push([xLine - side * bow * Math.sin(Math.PI * t), y]);
    }
    const sh = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    for (let i = pts.length - 1; i >= 0; i--) sh.lineTo(pts[i][0] + side * 6, pts[i][1]);
    sh.closePath();
    return extrudeZ(sh, -42, 14, 0, 4);
  };
  penegang.add(new THREE.Mesh(strip(-1, 5), slipperMat)); // sepatu penegang (belakang, ditekan ke dalam)
  penegang.add(new THREE.Mesh(strip(1, 0), slipperMat)); // pemandu rantai (depan)
  // lifter penegang: menembus dinding belakang silinder, bertutup baut
  // ujung lifter berhenti tepat di muka belakang sepatu (x ≈ -31 di y 128), tidak menembus sepatu
  const lifter = new THREE.CylinderGeometry(8, 8, 36, 20);
  lifter.rotateZ(Math.PI / 2);
  lifter.translate(-49, 128, -35);
  penegang.add(new THREE.Mesh(lifter, metal(0x9aa1a9, 0.4, 0.8)));
  const lifterCap = new THREE.CylinderGeometry(7, 7, 6, 6);
  lifterCap.rotateZ(Math.PI / 2);
  lifterCap.translate(-70, 128, -35);
  penegang.add(new THREE.Mesh(lifterCap, steel));
  tag(penegang, 'penegang');
  label('penegang', cyl, [-95, 100, -70]);

  // ===== Pompa oli (E-7): di sisi kanan bawah kruk as, digerakkan gigi kecil di kruk as =====
  const PUMP = new THREE.Vector2(-20, -28);
  const pompaOli = part('pompaOli', root);
  pompaOli.add(new THREE.Mesh(extrudeZ(roundedRect(44, 40, 10, PUMP.x, PUMP.y - 6), 34, 9, 1.5), metal(0x8a9199, 0.45, 0.7)));
  const pumpGear = gear(22, 26, 43, 5, metal(0xb7975a, 0.3, 0.85), 4);
  pumpGear.position.set(PUMP.x, PUMP.y, 0);
  pompaOli.add(pumpGear);
  // pipa hisap ke saringan oli di dasar bak
  const pickup = new THREE.CylinderGeometry(4, 4, 84, 12).translate(PUMP.x, PUMP.y - 48, 38);
  pompaOli.add(new THREE.Mesh(pickup, metal(0x8a9199, 0.45, 0.7)));
  crank.add(gear(12, 14, 43, 5, metal(0xb7975a, 0.3, 0.85))); // gigi penggerak pompa di kruk as
  tag(pompaOli, 'pompaOli');
  label('pompaOli', root, [10, -80, 60]);

  // ===== Motor & gigi starter (E-9, E-10, E-11) =====
  // Pinion motor (r 8) -> gigi perantara besar (r 32) | gigi perantara kecil (r 18) -> gigi starter di kruk as (r 56, lewat kopling satu arah)
  // gigi perantara duduk di bawah tutup reduksi bundar di atas kubah magnet (foto tutup kiri)
  const starterPart = part('starter', root);
  const MOTOR = new THREE.Vector2(-72, 88);
  const dC = MOTOR.length(), rA = 18 + 56, rB = 32 + 8;
  const aa = (rA * rA - rB * rB + dC * dC) / (2 * dC), hh = Math.sqrt(rA * rA - aa * aa);
  const u = MOTOR.clone().normalize();
  const IDLE = new THREE.Vector2(u.x * aa + u.y * hh, u.y * aa - u.x * hh);
  const starterGearMat = metal(0x9aa1a9, 0.35, 0.85);
  const driven = gear(56, 62, -56, 4, starterGearMat, 14);
  starterPart.add(driven);
  const idleBig = gear(32, 36, -64, 4, starterGearMat, 5);
  idleBig.position.set(IDLE.x, IDLE.y, 0);
  const idleSmall = gear(18, 20, -56, 5, starterGearMat, 5);
  idleSmall.position.set(IDLE.x, IDLE.y, 0);
  starterPart.add(idleBig, idleSmall);
  starterPart.add(cylZ(5, -68, -44, steel).translateX(IDLE.x).translateY(IDLE.y)); // as gigi perantara
  const motor = new THREE.Group();
  motor.position.set(MOTOR.x, MOTOR.y, 0);
  motor.add(cylZ(23, -112, -80, blackPaint)); // badan motor menonjol ke kiri
  motor.add(cylZ(20, -118, -112, alu)); // tutup belakang
  motor.add(cylZ(26, -80, -68, alu)); // rumah di tutup kiri (E-8)
  motor.add(cylZ(3.5, -68, -58, steel)); // as motor
  motor.add(gear(8, 9, -64, 5, steel)); // pinion
  starterPart.add(motor);
  tag(starterPart, 'starter');
  label('starter', root, [-120, 175, -125]);

  // ===== Drum & garpu oper gigi (E-15) =====
  const operGigi = part('operGigi', root);
  const DRUM = new THREE.Vector2(-125, -60);
  const drum = new THREE.Group();
  drum.position.set(DRUM.x, DRUM.y, 0);
  drum.add(cylZ(15, -40, 36, metal(0x8a9199, 0.4, 0.8)));
  for (const z of [-26, -8, 12]) {
    const groove = new THREE.TorusGeometry(15.2, 1.6, 6, 32);
    groove.translate(0, 0, z);
    drum.add(new THREE.Mesh(groove, metal(0x3a3e44, 0.5, 0.6)));
  }
  // bintang penunjuk posisi gigi di ujung kiri drum
  drum.add(gear(12, 6, -46, 5, steel));
  operGigi.add(drum);
  // as garpu sejajar drum + 3 garpu menjepit gigi geser (2 di as counter, 1 di as utama)
  const forkRod = new THREE.Vector2(-160, -40);
  operGigi.add(cylZ(5, -44, 40, steel).translateX(forkRod.x).translateY(forkRod.y));
  const forkMat = metal(0xa8956a, 0.4, 0.7);
  const fork = (target: THREE.Vector2, z: number, claw: number) => {
    const sh = hullShape([[forkRod.x, forkRod.y, 9], [target.x + (forkRod.x - target.x) * 0.35, target.y + (forkRod.y - target.y) * 0.35, 6]]);
    operGigi.add(new THREE.Mesh(extrudeZ(sh, z - 2.5, 5, 0), forkMat));
    const ang = Math.atan2(forkRod.y - target.y, forkRod.x - target.x);
    const c = new THREE.Shape();
    c.absarc(target.x, target.y, claw + 5, ang - 1.1, ang + 1.1, false);
    c.absarc(target.x, target.y, claw, ang + 1.1, ang - 1.1, true);
    operGigi.add(new THREE.Mesh(extrudeZ(c, z - 2.5, 5, 0), forkMat));
  };
  fork(COUNTER, -18, 16);
  fork(COUNTER, 14, 16);
  fork(MAIN, -2, 14);
  // as pemindah gigi tembus ke kiri sampai pedal oper
  operGigi.add(cylZ(6, -96, 30, steel).translateX(-40).translateY(-52));
  tag(operGigi, 'operGigi');
  label('operGigi', root, [-125, -105, 40]);

  // ===== As kick starter (E-16): as + gigi ratchet + per pengembali, ujung kanan ke pedal kick =====
  const kickPart = part('kickStarter', root);
  const KICK = new THREE.Vector2(-168, -55);
  const ks = new THREE.Group();
  ks.position.set(KICK.x, KICK.y, 0);
  ks.add(cylZ(8, 34, 82, steel));
  ks.add(gear(16, 18, 40, 6, metal(0x9aa1a9, 0.35, 0.85), 8));
  ks.add(new THREE.Mesh(helix(13, 14, 3, 1.4).rotateX(Math.PI / 2).translate(0, 0, 52), metal(0x30343a, 0.4, 0.8)));
  kickPart.add(ks);
  tag(kickPart, 'kickStarter');
  label('kickStarter', root, [-200, -80, 70]);

  // ===== Detail luar tambahan =====
  // baut kuras oli di dasar bak (E-12) dan sakelar netral di sisi kiri belakang (E-12 no. 10)
  bak.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 7, 6).translate(-50, -128, 14), boltMat));
  bak.add(new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 5, 24).translate(-50, -124, 14), alu));
  bak.add(cylZ(9, -58, -50, blackPaint).translateX(-125).translateY(-60)); // di ujung drum
  bak.add(cylZ(2, -64, -58, metal(0x2f7a3a, 0.6, 0.2)).translateX(-125).translateY(-60));
  // pipa udara sekunder (E-1 no. 1) dari tutup kepala ke katup F-19 di belakang
  const airPipe = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-30, 292, -32), new THREE.Vector3(-36, 312, -34), new THREE.Vector3(-60, 318, -36),
    new THREE.Vector3(-96, 300, -38), new THREE.Vector3(-120, 276, -40),
  ]);
  tutup.add(new THREE.Mesh(new THREE.TubeGeometry(airPipe, 32, 5, 12), finMat));
  tutup.add(new THREE.Mesh(extrudeY(roundedRect(22, 14, 5, -30, 32), 286, 6, 1), finMat));
  tag(bak, 'bak');
  tag(tutup, 'tutupKepala');
  // tandai benda yang belakangan ditempel ke kruk (gigi pompa oli) tanpa menimpa part anak
  // yang punya nama sendiri (gir keteng, generator)
  crank.traverse((o) => { if (!o.userData.partId) o.userData.partId = 'kruk'; });
  tag(generator, 'generator');
  tag(girKeteng, 'girKeteng');

  // ===== kategori untuk tombol tampil/sembunyi =====
  const categories: Record<Category, THREE.Object3D[]> = {
    casing: [parts.bak],
    cylinder: [parts.silinder, parts.kepala, parts.tutupKepala, parts.knalpot, parts.karburator],
    crank: [parts.piston, parts.stang, parts.kruk, parts.pompaOli, parts.bearing],
    valvetrain: [parts.noken, parts.rocker, ...live.map((l) => l.valve.parent!)],
    chain: [parts.rantai, parts.penegang, parts.girKeteng],
    gearbox: [parts.transmisi, parts.generator, parts.spul, parts.starter, parts.operGigi, parts.kickStarter],
    gas: [parts.gas, parts.busi, parts.pulser, parts.cdi, parts.koil],
  };

  function rebuildCams(p: Params) {
    const e = valveEvents(p);
    sides.forEach((s, i) => {
      const L = live[i];
      const k = L.padArm / L.valveArm; // naiknya titik sentuh rocker per mm lift klep
      const open = s.id === 'klepIsap' ? e.ivo : e.evo;
      const pts: THREE.Vector2[] = [];
      const N = 240;
      for (let j = 0; j < N; j++) {
        const beta = (j / N) * 360;
        // arah lokal β menghadap titik sentuh saat γ = −θ/2  →  θ = 2(β − ψ)
        const theta = 2 * (beta - s.padAngle);
        const lift = (p.liftMax / 2) * (() => {
          const phi = wrap720(theta - open);
          return phi < p.camDur ? 1 - Math.cos((2 * Math.PI * phi) / p.camDur) : 0;
        })();
        const rad = CAM_BASE + lift * k;
        pts.push(new THREE.Vector2(rad * Math.cos(beta * D2R), rad * Math.sin(beta * D2R)));
      }
      const g = extrudeZ(new THREE.Shape(pts), s.z - 4.5, 9, 0, 4);
      lobes[i].geometry.dispose();
      lobes[i].geometry = g;
    });
  }

  const gasColor = new THREE.Color();
  const strokeColors = [0xff8a3d, 0xa0a7b0, 0x4da3ff, 0xf2c94c].map((c) => new THREE.Color(c));

  let counterRot = 0, lastMainRot = 0, lastTheta = 0, pumpRot = 0;
  let pulseFlash = 0, fireFlash = 0, dotT = 2, fireT = 2;
  function update(thetaDeg: number, p: Params, adv = 0) {
    const th = thetaDeg * D2R;
    const sinT = Math.sin(th), cosT = Math.cos(th);
    crank.rotation.z = -th;
    const py = pinY(thetaDeg);
    piston.position.y = py;
    stang.position.set(crankR * sinT, crankR * cosT, 0);
    stang.rotation.z = Math.asin((crankR * sinT) / rodL);

    camGroup.rotation.z = -th / 2;
    const lf = lifts(thetaDeg, p);
    updateFlow(thetaDeg, adv, p);
    updateExhaust(thetaDeg, adv, p);
    live.forEach((L) => {
      const lift = L.side.id === 'klepIsap' ? lf.intake : lf.exhaust;
      L.valve.position.y = -lift;
      const inst = L.springs.userData.installed as number;
      L.springs.scale.y = (inst - lift) / inst;
      L.rocker.rotation.z = -L.side.sign * (lift / L.valveArm);
    });

    // rantai keteng bergerak sejauh keliling gir kruk
    const s0 = -th * SPR_R.crank;
    for (let i = 0; i < linkCount; i++) {
      const pt = chainPoint(s0 + i * (chainLen / linkCount));
      dummy.position.set(pt.x, pt.y, CHAIN_Z);
      dummy.rotation.set(0, 0, pt.ang);
      dummy.updateMatrix();
      links.setMatrixAt(i, dummy.matrix);
    }
    links.instanceMatrix.needsUpdate = true;

    // transmisi
    // sudut dijumlahkan per langkah supaya tidak meloncat saat θ kembali dari 720° ke 0°
    let dTh = ((thetaDeg - lastTheta) % 720 + 720) % 720;
    if (dTh > 360) dTh -= 720;
    if (adv > 0) dTh = adv; // saat diputar, langkah sebenarnya bisa > 360° per frame (mode asli)
    lastTheta = thetaDeg;
    const mainRot = lastMainRot + dTh * D2R * (PRIMARY.crank / PRIMARY.clutch);
    mainShaft.rotation.z = mainRot;
    if (p.gear > 0) {
      // as counter (dan gir depan) ikut berputar lewat pasangan gigi yang terkunci
      const [zm, zc] = GEARS[p.gear - 1];
      counterRot += (mainRot - lastMainRot) * -(zm / zc);
    }
    // netral: semua gigi as counter berputar bebas di bushing-nya, as counter & roda diam
    lastMainRot = mainRot;
    counterShaft.rotation.z = counterRot;
    gearMats.forEach((m, i) => m.color.setHex(i === p.gear - 1 ? 0xe0b354 : 0x8f969e));
    drum.rotation.z = -drumAngle(p.gear) * D2R;
    pumpRot += dTh * D2R * (12 / 22);
    pumpGear.rotation.z = pumpRot; // pompa oli ikut kruk as (berlawanan arah)
    // gigi starter diam saat mesin hidup: kopling satu arah melepasnya dari kruk as

    // gas di ruang bakar
    const crown = py + SPEC.compressionHeight;
    const h = Math.max(0.2, DECK - crown);
    gasCol.position.y = crown;
    gasCol.scale.y = h;
    const si = strokeIndex(thetaDeg);
    const t = wrap720(thetaDeg);
    gasColor.copy(strokeColors[si]);
    if (si === 0) {
      // nyala pembakaran meredup selama langkah usaha
      gasColor.lerp(strokeColors[1], Math.min(1, t / 170));
    }
    gasMat.color.copy(gasColor);
    const pr = pressure(thetaDeg, p) / 1e5;
    gasMat.opacity = 0.25 + Math.min(0.5, pr / 80);

    // ===== pengapian CDI =====
    const ign = ignAdvance(p.rpm);
    const leadAt = 360 - PULSER.lead, trailAt = 360 - PULSER.trail, fireAt = 360 - ign;
    const crossed = (ang: number) => {
      if (adv <= 0) return false;
      const a1 = thetaDeg, a0 = thetaDeg - adv;
      const k = Math.floor((a1 - ang) / 360);
      return ang + k * 360 > a0;
    };
    const t360 = ((thetaDeg % 360) + 360) % 360;
    const since = (ang: number) => (((t360 - ang) % 360) + 360) % 360; // derajat sesudah kejadian
    const decay = Math.max(adv / 14, 1 / 9); // nyala bertahan minimal ±9 frame supaya terlihat
    if (adv > 0) {
      pulseFlash = Math.max(0, pulseFlash - decay);
      fireFlash = Math.max(0, fireFlash - decay);
      if (crossed(leadAt)) { pulseFlash = 1; dotT = 0; }
      if (crossed(trailAt)) pulseFlash = Math.max(pulseFlash, 0.6);
      if (crossed(fireAt)) { fireFlash = 1; fireT = 0; }
      dotT = Math.min(1.01, dotT + Math.max(adv / 12, 1 / 12));
      fireT = Math.min(1.01, fireT + Math.max(adv / 10, 1 / 14));
    } else {
      // slider digeser: tampilkan keadaan dari sudut saja
      pulseFlash = since(leadAt) < 6 ? 1 : since(trailAt) < 6 ? 0.6 : 0;
      fireFlash = since(fireAt) < 8 ? 1 - since(fireAt) / 8 : 0;
      dotT = since(leadAt) / 8;
      fireT = since(fireAt) / 8;
    }
    // CDI "menunggu" (kapasitor sudah terisi) dari pulsa tepi depan sampai saat pengapian
    const waiting = since(leadAt) < PULSER.lead - ign;
    pulserGlow.emissiveIntensity = 2.2 * pulseFlash;
    wPulse.mat.emissiveIntensity = 1.6 * pulseFlash;
    cdiMat.emissiveIntensity = waiting ? 0.35 : 0.9 * fireFlash;
    wExc.mat.emissiveIntensity = 0.25 + 0.15 * Math.sin(thetaDeg * D2R * 6); // spul pengisi terus mengisi kapasitor
    wCoil.mat.emissiveIntensity = 1.6 * fireFlash;
    koilMat.emissiveIntensity = 1.4 * fireFlash;
    htMat.emissiveIntensity = 2.2 * fireFlash;
    dotPulse.visible = dotT < 1;
    if (dotPulse.visible) dotPulse.position.copy(wPulse.curve.getPointAt(Math.min(1, dotT)));
    dotFire.visible = fireT < 1;
    if (dotFire.visible) firePath(Math.min(1, fireT), dotFire.position);
    // busi memercik saat pengapian (juga di TMA buang: "percikan terbuang", CDI menyala tiap putaran)
    spark.visible = fireFlash > 0.05;
    spark.scale.setScalar(0.6 + 0.6 * fireFlash);
    sparkLight.intensity = 9000 * fireFlash;
  }

  rebuildCams({
    rpm: 1400, pressureRise: 4, camDur: 240, ivcAbdc: 50, evoBbdc: 50, liftMax: 7.5,
    valveMass: 0.09, springForce: 800, gear: 4, polyN: 1.3, bore: SPEC.bore, stroke: SPEC.stroke, valveIn: VALVE.intake, valveEx: VALVE.exhaust,
  });

  return { root, parts, categories, shellMats, labels, sparkLight, update, rebuildCams };
}
