import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import katex from 'katex';
import { FORMULA_GROUPS, partFormulaGroup, type FormulaItem } from './formulas';
import { PART_CALC } from './calc';

/** Render TeX ke elemen hanya kalau teksnya berubah (hemat untuk update tiap frame). */
function setTex(el: HTMLElement, tex: string | null | undefined) {
  const v = tex ?? '';
  if (el.dataset.tex === v) return;
  el.dataset.tex = v;
  el.hidden = !v;
  if (v) katex.render(v, el, { displayMode: true, throwOnError: false });
  else el.innerHTML = '';
  if (v) fitMath(el);
  // tinggi baris hitungan dikunci di nilai terbesarnya, jadi tidak naik-turun saat angka berubah
  const h = el.offsetHeight;
  if (h > Number(el.dataset.h ?? 0)) { el.dataset.h = String(h); el.style.minHeight = `${h}px`; }
}
/** Tanpa scroll: rumus yang lebih lebar dari wadahnya diperkecil sampai muat. */
function fitMath(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('.katex-display').forEach((kd) => {
    kd.style.fontSize = '';
    const avail = kd.clientWidth;
    if (!avail) return;
    const need = kd.scrollWidth;
    if (need > avail + 1) kd.style.fontSize = `${Math.max(0.45, (avail / need) * 0.98) * 100}%`;
  });
}
const fitObs = new ResizeObserver((entries) => entries.forEach((e) => fitMath(e.target)));
import { buildEngine, LABEL_NAMES, SHELL_PARTS, type Category, type PartId } from './model';
import {
  DEFAULT_PARAMS, STROKES, strokeIndex, summary, wrap720, setGeometry, valveFit, machIndex, fillFactor,
  SPEC, Vd, Vc, STD, type Params,
} from './physics';
import { PART_INFO } from './info';
import { drawLift, drawPV } from './charts';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];
const fmt = (n: number, d = 1) => n.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

// ---------- scene ----------
const viewport = $('#viewport');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
viewport.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.domElement.className = 'label-layer';
viewport.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.75;
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(300, 500, 400);
scene.add(key, new THREE.HemisphereLight(0xdfe8ff, 0x20242a, 0.5));

const camera = new THREE.PerspectiveCamera(35, 1, 1, 6000);
const HOME_TARGET = new THREE.Vector3(-30, 100, 0);
const HOME_POS = HOME_TARGET.clone().add(new THREE.Vector3(470, 250, 760));
camera.position.copy(HOME_POS);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(HOME_TARGET);
controls.enableDamping = true;
controls.minDistance = 150;
controls.maxDistance = 1600;

const grid = new THREE.GridHelper(900, 30, 0x3a4250, 0x262c36);
grid.position.y = -135;
scene.add(grid);

let engine = buildEngine();
scene.add(engine.root);

// ---------- state ----------
const params: Params = { ...DEFAULT_PARAMS };
let theta = 0;
let playing = true;
let slowDiv = 30; // animasi = RPM mesin / slowDiv
let shellOpacity = 0.2;
let selected: PartId | null = null;

// ---------- tampilan bak / silinder: selalu tembus pandang ----------
function applyShell() {
  const opacity = shellOpacity;
  for (const m of engine.shellMats) {
    const transparent = opacity < 0.999;
    m.transparent = transparent;
    m.opacity = opacity;
    m.depthWrite = !transparent;
    m.needsUpdate = true;
  }
  refreshLabels();
}
$<HTMLInputElement>('#opacity').addEventListener('input', (e) => {
  shellOpacity = Number((e.target as HTMLInputElement).value) / 100;
  $('#opacity-out').textContent = `${Math.round(shellOpacity * 100)}%`;
  applyShell();
});

// ---------- label ----------
let showLabels = !window.matchMedia('(max-width: 900px)').matches;
$<HTMLInputElement>('#labels').checked = showLabels;
function isShown(o: THREE.Object3D | null): boolean {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return true;
}
function refreshLabels() {
  for (const lb of engine.labels) {
    const id = (lb.element as HTMLElement).dataset.part as PartId;
    lb.visible = showLabels && isShown(engine.parts[id]);
    lb.element.classList.toggle('is-selected', id === selected);
  }
}
$<HTMLInputElement>('#labels').addEventListener('change', (e) => { showLabels = (e.target as HTMLInputElement).checked; refreshLabels(); });
function bindLabels() {
  for (const lb of engine.labels) {
    lb.element.addEventListener('click', () => select((lb.element as HTMLElement).dataset.part as PartId));
  }
}
bindLabels();

/** Bangun ulang model 3D setelah bore / stroke / klep berubah. */
function rebuildEngine() {
  const sel = selected;
  select(null);
  scene.remove(engine.root);
  for (const lb of engine.labels) lb.element.parentElement?.removeChild(lb.element);
  engine.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
  });
  engine = buildEngine();
  scene.add(engine.root);
  bindLabels();
  engine.rebuildCams(params);
  $$<HTMLInputElement>('[data-cat]').forEach((cb) => {
    for (const o of engine.categories[cb.dataset.cat as Category]) o.visible = cb.checked;
  });
  applyShell();
  if (sel) select(sel);
}
let rebuildTimer = 0;
const scheduleRebuild = () => { clearTimeout(rebuildTimer); rebuildTimer = window.setTimeout(rebuildEngine, 120); };

// ---------- komponen tampil / sembunyi ----------
$$<HTMLInputElement>('[data-cat]').forEach((cb) => cb.addEventListener('change', () => {
  for (const o of engine.categories[cb.dataset.cat as Category]) o.visible = cb.checked;
  refreshLabels();
}));

// ---------- gerak ----------
const playBtn = $('#play');
const angleInput = $<HTMLInputElement>('#angle');
function setPlaying(v: boolean) {
  playing = v;
  playBtn.textContent = v ? 'Jeda' : 'Putar';
  playBtn.setAttribute('aria-pressed', String(v));
}
playBtn.addEventListener('click', () => setPlaying(!playing));
function refreshSpeed() {
  const anim = params.rpm / slowDiv;
  $('#speed-out').textContent = slowDiv === 1
    ? `${params.rpm} RPM (asli)`
    : `${params.rpm} × 1/${slowDiv} = ${anim < 10 ? anim.toFixed(1) : Math.round(anim)} RPM`;
}
$$('[data-slow]').forEach((b) => b.addEventListener('click', () => {
  slowDiv = Number(b.dataset.slow);
  $$('[data-slow]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  refreshSpeed();
}));
angleInput.addEventListener('input', () => { setPlaying(false); theta = Number(angleInput.value); });
$$('[data-step]').forEach((b) => b.addEventListener('click', () => {
  setPlaying(false);
  theta = wrap720(theta + Number(b.dataset.step));
  stepAdv += Math.max(0, Number(b.dataset.step));
}));
$$('[data-jump]').forEach((b) => b.addEventListener('click', () => { setPlaying(false); theta = Number(b.dataset.jump); }));

// ---------- parameter ----------
const PARAM_FMT: Partial<Record<keyof Params, (v: number) => string>> = {
  rpm: (v) => `${fmt(v, 0)} RPM`,
  pressureRise: (v) => `× ${fmt(v, 2)}`,
  camDur: (v) => `${v}°`,
  ivcAbdc: (v) => `${v}° setelah TMB`,
  evoBbdc: (v) => `${v}° sebelum TMB`,
  liftMax: (v) => `${fmt(v, 1)} mm`,
  valveMass: (v) => `${fmt(v * 1000, 0)} g`,
  springForce: (v) => `${fmt(v, 0)} N`,
  bore: (v) => `${fmt(v, 2)} mm`,
  stroke: (v) => `${fmt(v, 1)} mm`,
  valveIn: (v) => `${fmt(v, 1)} mm`,
  valveEx: (v) => `${fmt(v, 1)} mm`,
};
const GEO_KEYS: (keyof Params)[] = ['bore', 'stroke', 'valveIn', 'valveEx'];
function applyGeometry() {
  setGeometry(params);
  scheduleRebuild();
  refreshCustom();
}
/** Selisih terhadap standar, diberi tanda + / -. */
const diff = (v: number, std: number, d: number, unit = '') => {
  const x = v - std;
  if (Math.abs(x) < 0.5 * 10 ** -d) return '';
  return ` (${x > 0 ? '+' : '−'}${fmt(Math.abs(x), d)}${unit})`;
};
function refreshCustom() {
  const cc = Vd / 1000;
  const stdCc = ((Math.PI / 4) * STD.bore ** 2 * STD.stroke) / 1000;
  const fit = valveFit(params);
  const z = machIndex(params);
  const ff = fillFactor(params);
  const rows: [string, string, string?][] = [
    ['Isi silinder total', `${fmt(cc, 1)} cc${diff(cc, stdCc, 1, ' cc')}`, cc > stdCc + 0.05 ? 'up' : cc < stdCc - 0.05 ? 'down' : ''],
    ['Bore × stroke', `${fmt(SPEC.bore, 2)} × ${fmt(SPEC.stroke, 1)} mm`],
    ['Rasio bore / stroke', `${fmt(SPEC.bore / SPEC.stroke, 2)} ${SPEC.bore > SPEC.stroke * 1.01 ? '(overbore)' : SPEC.bore < SPEC.stroke * 0.99 ? '(overstroke)' : '(square)'}`],
    ['Ruang bakar V_c (tetap)', `${fmt(Vc / 1000, 1)} cc`],
    ['Rasio kompresi', `${fmt(SPEC.cr, 2)} : 1${diff(SPEC.cr, STD.cr, 2)}`, SPEC.cr > STD.cr + 0.005 ? 'up' : ''],
    ['Tinggi kompresi piston', `${fmt(SPEC.compressionHeight, 1)} mm`],
    ['Klep isap / buang', `${fmt(params.valveIn, 1)} / ${fmt(params.valveEx, 1)} mm`],
    ['Celah antar kepala klep', `${fmt(fit.gap, 1)} mm`, fit.gap < 1.5 ? 'down' : ''],
    ['Jarak klep ke dinding', `${fmt(fit.wall, 1)} mm`, fit.wall < 0.5 ? 'down' : ''],
    [`Mach index isap @ ${fmt(params.rpm, 0)} rpm`, fmt(z, 2), z > 0.5 ? 'down' : ''],
    ['Pengisian silinder (Mach)', `${fmt(ff * 100, 0)} %`, ff < 0.999 ? 'down' : ''],
  ];
  $('#custom-stats').innerHTML = rows.map(([k, v, c]) => `<dt>${k}</dt><dd class="${c ?? ''}">${v}</dd>`).join('');
  const warns: string[] = [];
  if (fit.gap < 1.5) warns.push('Kepala klep isap dan buang terlalu mepet atau bertabrakan; dudukan klep harus digeser (head dimodif).');
  if (fit.wall < 0.5) warns.push('Klep lebih lebar dari lubang silinder; perlu bore lebih besar atau dinding silinder dicoak.');
  if (SPEC.cr > 11) warns.push(`Kompresi ${fmt(SPEC.cr, 1)} : 1 tinggi: wajib bensin oktan tinggi, atau tambah paking / papas kubah piston supaya tidak ngelitik.`);
  if (z > 0.55) warns.push(`Mach index ${fmt(z, 2)} > 0,55: klep isap terlalu kecil untuk bore dan RPM ini, tenaga atas tertahan. Coba perbesar klep isap.`);
  if (SPEC.stroke > STD.stroke + 0.05) warns.push(`Stroke up: tinggi kompresi piston jadi ${fmt(SPEC.compressionHeight, 1)} mm (piston harus pakai pin lebih tinggi atau blok diganjal).`);
  const w = $('#custom-warn');
  w.hidden = !warns.length;
  w.innerHTML = warns.map((x) => `• ${x}`).join('<br>');
  $('#engine-sub').textContent = `SOHC ${fmt(cc, 1)} cc · ${fmt(SPEC.bore, 2).replace(/,00$/, '')} × ${fmt(SPEC.stroke, 1)} mm · kompresi ${fmt(SPEC.cr, 1)} : 1`;
}
function syncParamInputs() {
  $$<HTMLInputElement>('[data-param]').forEach((inp) => {
    const k = inp.dataset.param as keyof Params;
    inp.value = String(params[k]);
    const out = $(`[data-out="${k}"]`);
    if (out) out.textContent = PARAM_FMT[k]?.(params[k]) ?? String(params[k]);
  });
}
$$<HTMLInputElement>('[data-param]').forEach((inp) => inp.addEventListener('input', () => {
  const k = inp.dataset.param as keyof Params;
  params[k] = Number(inp.value);
  syncParamInputs();
  if (k === 'rpm') refreshSpeed();
  if (k === 'camDur' || k === 'ivcAbdc' || k === 'evoBbdc' || k === 'liftMax') engine.rebuildCams(params);
  if (GEO_KEYS.includes(k)) applyGeometry();
  else refreshCustom();
  refreshSummary();
}));
function setCustom(g: Pick<Params, 'bore' | 'stroke' | 'valveIn' | 'valveEx'>) {
  Object.assign(params, g);
  syncParamInputs();
  applyGeometry();
  refreshSummary();
}
$$('[data-preset]').forEach((b) => b.addEventListener('click', () => setCustom(JSON.parse(b.dataset.preset!))));
$('#reset-custom').addEventListener('click', () => setCustom({ bore: STD.bore, stroke: STD.stroke, valveIn: STD.valveIn, valveEx: STD.valveEx }));
$('#reset-params').addEventListener('click', () => {
  const geo = { bore: params.bore, stroke: params.stroke, valveIn: params.valveIn, valveEx: params.valveEx };
  Object.assign(params, DEFAULT_PARAMS, geo); // reset data noken dkk, ukuran custom tetap
  syncParamInputs();
  engine.rebuildCams(params);
  refreshCustom();
  refreshSpeed();
  refreshSummary();
});
$$('[data-gear]').forEach((b) => b.addEventListener('click', () => {
  params.gear = Number(b.dataset.gear);
  $$('[data-gear]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  refreshSummary();
}));

function refreshSummary() {
  const s = summary(params);
  $('#sum-cc').textContent = `${fmt(Vd / 1000, 1)} cc`;
  $('#sum-hp').textContent = `${fmt(s.hp)} hp`;
  $('#sum-w').textContent = `${fmt(s.W)} J`;
  $('#sum-crdyn').textContent = `${fmt(s.crDyn, 2)} : 1`;
  $('#sum-piston').textContent = `${fmt(s.meanPistonSpeed)} m/s`;
  $('#sum-float').textContent = `${fmt(s.floatRpm, 0)} RPM`;
  const floatEl = $('#sum-float-row');
  floatEl.classList.toggle('is-warn', params.rpm >= s.floatRpm);
  $('#float-warn').hidden = params.rpm < s.floatRpm;
  $('#sum-overlap').textContent = `${fmt(s.overlap, 0)}°`;
}

// ---------- pilih komponen ----------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let down: { x: number; y: number } | null = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
function pick(clientX: number, clientY: number): PartId | null {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(engine.root, true).filter((h) => {
    const id = h.object.userData.partId as PartId | undefined;
    // bodi tembus pandang: klik menembus ke komponen di dalamnya
    return isShown(h.object) && !!id && id !== 'gas' && !SHELL_PARTS.includes(id);
  });
  if (!hits.length) return null;
  // part kecil yang terbungkus part lain (gir keteng di balik rantai, magnet, bearing) tetap bisa diklik
  const first = hits[0];
  const small = hits.find((h) => SMALL_PARTS.includes(h.object.userData.partId) && h.distance - first.distance < 40);
  return (small ?? first).object.userData.partId as PartId;
}
renderer.domElement.addEventListener('pointerup', (e) => {
  // jari asli sedikit bergeser saat tap: batas geser lebih longgar untuk sentuhan
  const slop = e.pointerType === 'mouse' ? 6 : 16;
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > slop) return;
  const id = pick(e.clientX, e.clientY);
  select(id);
  // layar sentuh tidak punya hover: tampilkan nama part sebentar di atas jari
  if (e.pointerType !== 'mouse') showTip(id, e.clientX, e.clientY, true);
});

const SMALL_PARTS: PartId[] = ['girKeteng', 'spul'];

// ---------- tooltip nama part di samping kursor ----------
const tip = document.createElement('div');
tip.className = 'hover-tip';
tip.hidden = true;
document.body.appendChild(tip);
let tipQueued: PointerEvent | null = null;
let tipTimer = 0;
function showTip(id: PartId | null, x: number, y: number, touch = false) {
  clearTimeout(tipTimer);
  tip.hidden = !id;
  if (!id) return;
  tip.textContent = LABEL_NAMES[id];
  const w = tip.offsetWidth, h = tip.offsetHeight;
  // mouse: kanan-bawah kursor; sentuh: di atas jari supaya tidak tertutup
  let left = touch ? x - w / 2 : x + 14;
  let top = touch ? y - h - 28 : y + 14;
  left = Math.min(Math.max(6, left), innerWidth - w - 6);
  if (top < 6) top = y + 28;
  tip.style.left = `${left}px`;
  tip.style.top = `${Math.min(top, innerHeight - h - 6)}px`;
  if (touch) tipTimer = window.setTimeout(() => { tip.hidden = true; }, 2000);
}
renderer.domElement.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return; // sentuh: tooltip muncul saat tap
  if (e.buttons) { tip.hidden = true; return; } // sedang memutar kamera
  if (!tipQueued) requestAnimationFrame(() => {
    const ev = tipQueued!;
    tipQueued = null;
    const id = pick(ev.clientX, ev.clientY);
    renderer.domElement.style.cursor = id ? 'pointer' : '';
    showTip(id, ev.clientX, ev.clientY);
  });
  tipQueued = e;
});
renderer.domElement.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') tip.hidden = true; });
renderer.domElement.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') tip.hidden = true; });
const highlight = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
const prevOrder = new Map<THREE.Mesh, number>();
function select(id: PartId | null) {
  selected = id;
  for (const [mesh, mat] of highlight) mesh.material = mat;
  for (const [mesh, ord] of prevOrder) mesh.renderOrder = ord;
  highlight.clear();
  prevOrder.clear();
  if (id) {
    engine.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || o.userData.partId !== id) return;
      highlight.set(mesh, mesh.material);
      const m = (mesh.material as THREE.MeshStandardMaterial).clone();
      if ('emissive' in m) { m.emissive = new THREE.Color(0x2f7bff); m.emissiveIntensity = 0.45; }
      if (SHELL_PARTS.includes(id)) { m.opacity = Math.max(m.opacity, 0.45); }
      if (SMALL_PARTS.includes(id)) {
        // gir 17T di kruk tertutup magnet & rantai: tetap tampak menyala menembus benda di depannya
        m.depthTest = false;
        m.emissiveIntensity = 0.8;
        prevOrder.set(mesh, mesh.renderOrder);
        mesh.renderOrder = 999;
      }
      mesh.material = m;
    });
  }
  renderInfo();
  refreshLabels();
}

function renderInfo() {
  const box = $('#info');
  if (!selected) {
    box.dataset.empty = 'true';
    $('#info-title').textContent = 'Ketuk sebuah komponen';
    $('#info-text').textContent = 'Ketuk part di model 3D atau labelnya untuk melihat fungsi, rumus, dan angkanya saat ini.';
    $('#info-formulas').innerHTML = '';
    $('#info-live').innerHTML = '';
    return;
  }
  box.dataset.empty = 'false';
  const info = PART_INFO[selected];
  $('#info-title').textContent = info.title;
  $('#info-text').textContent = info.text;
  const fBox = $('#info-formulas');
  fBox.innerHTML = '';
  for (const tex of info.formulas) {
    const div = document.createElement('div');
    div.className = 'formula';
    const sym = document.createElement('div');
    katex.render(tex, sym, { displayMode: true, throwOnError: false });
    const calc = document.createElement('div');
    calc.className = 'calc';
    calc.hidden = true;
    div.append(sym, calc);
    fBox.appendChild(div);
  }
  renderLive();
  fitMath(fBox);
}
function renderLive() {
  const el = $('#info-live');
  const info = selected ? PART_INFO[selected] : null;
  const pc = selected ? PART_CALC[selected] : undefined;
  if (pc) {
    const rows = pc(theta, params);
    $('#info-formulas').querySelectorAll<HTMLElement>('.calc').forEach((c, i) => setTex(c, rows[i]));
  }
  if (!info?.live) { el.innerHTML = ''; return; }
  el.innerHTML = info.live(theta, params).map((r) => `<dt>${r.label}</dt><dd>${r.value}</dd>`).join('');
}
$('#info-close').addEventListener('click', () => select(null));

// ---------- kamera ----------
$('#home').addEventListener('click', () => { camera.position.copy(HOME_POS); controls.target.copy(HOME_TARGET); });
$$('[data-view]').forEach((b) => b.addEventListener('click', () => {
  const d = 900;
  const v = b.dataset.view;
  const dir = v === 'kanan' ? [0, 0.15, 1] : v === 'kiri' ? [0, 0.15, -1] : v === 'depan' ? [1, 0.2, 0] : [0.05, 1, 0.02];
  camera.position.copy(HOME_TARGET).add(new THREE.Vector3(...(dir as [number, number, number])).normalize().multiplyScalar(d));
  controls.target.copy(HOME_TARGET);
}));

/** Dekatkan kamera ke satu part (klik dua kali, atau ?focus=karburator). */
function focusPart(id: PartId) {
  const box = new THREE.Box3();
  engine.root.updateMatrixWorld(true);
  engine.parts[id].traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && o.userData.partId === id && !(m as THREE.InstancedMesh).isInstancedMesh) box.expandByObject(m);
  });
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  const dir = camera.position.clone().sub(controls.target).normalize();
  controls.target.copy(c);
  camera.position.copy(c).addScaledVector(dir, Math.max(140, size * 1.6));
}
renderer.domElement.addEventListener('dblclick', () => { if (selected) focusPart(selected); });

// ---------- ukuran ----------
function resize() {
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);

// ---------- loop ----------
const strokeEl = $('#stroke-name');
const thetaEl = $('#theta-out');
let last = performance.now();
let stepAdv = 0; // langkah dari tombol +5° supaya aliran ikut bergerak
let lastUi = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  let adv = stepAdv;
  stepAdv = 0;
  if (playing) {
    const d = (params.rpm / slowDiv / 60) * 360 * dt;
    theta = wrap720(theta + d);
    adv += d;
  }
  engine.update(theta, params, adv);
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);

  if (now - lastUi > 66) {
    lastUi = now;
    const si = strokeIndex(theta);
    strokeEl.textContent = STROKES[si].name;
    strokeEl.style.setProperty('--stroke', STROKES[si].color);
    thetaEl.textContent = `${Math.round(wrap720(theta))}°`;
    if (playing) angleInput.value = String(Math.round(wrap720(theta)));
    drawLift($<HTMLCanvasElement>('#chart-lift'), params, theta);
    drawPV($<HTMLCanvasElement>('#chart-pv'), params, theta);
    renderLive();
  }
  requestAnimationFrame(frame);
}

// ?part=piston&theta=90 untuk membuka tampilan tertentu
const q = new URLSearchParams(location.search);
if (q.get('theta')) { theta = wrap720(Number(q.get('theta'))); setPlaying(false); angleInput.value = String(theta); }

syncParamInputs();
applyShell();
const qView = q.get('view');
if (qView) ($(`[data-view="${qView}"]`) as HTMLButtonElement | null)?.click();
const qPart = q.get('part') as PartId | null;
if (qPart && qPart in PART_INFO) select(qPart);
const qFocus = q.get('focus') as PartId | null;
if (qFocus && qFocus in engine.parts) focusPart(qFocus);
refreshSummary();
refreshCustom();
refreshSpeed();
renderInfo();
refreshLabels();
resize();
requestAnimationFrame(frame);

// ---------- semua rumus ----------
const fDlg = $<HTMLDialogElement>('#formulas-dlg');
const fLive: { item: FormulaItem; el: HTMLElement; calc: HTMLElement }[] = [];
let fBuilt = false;
function buildFormulas() {
  const body = $('#formulas-body');
  for (const g of [...FORMULA_GROUPS, partFormulaGroup()]) {
    const sec = document.createElement('section');
    sec.className = 'f-group';
    sec.innerHTML = `<h3>${g.title}</h3><p class="note">${g.intro}</p>`;
    for (const it of g.items) {
      const row = document.createElement('div');
      row.className = 'f-row';
      const name = document.createElement('div');
      name.className = 'f-name';
      name.textContent = it.name;
      const tex = document.createElement('div');
      tex.className = 'f-tex';
      const sym = document.createElement('div');
      katex.render(it.tex, sym, { displayMode: true, throwOnError: false });
      const calc = document.createElement('div');
      calc.className = 'calc';
      calc.hidden = true;
      tex.append(sym, calc);
      const val = document.createElement('div');
      val.className = 'f-val';
      row.append(name, tex, val);
      sec.appendChild(row);
      if (it.value || it.calc) fLive.push({ item: it, el: val, calc });
    }
    body.appendChild(sec);
  }
  fBuilt = true;
}
fitObs.observe(document.querySelector('#info-formulas')!);
fitObs.observe(document.querySelector('#formulas-body')!);
function refreshFormulas() {
  for (const { item, el, calc } of fLive) {
    if (item.value) el.textContent = item.value(theta, params);
    if (item.calc) setTex(calc, item.calc(theta, params));
  }
}
$('#open-formulas').addEventListener('click', () => {
  if (!fBuilt) buildFormulas();
  refreshFormulas();
  fDlg.showModal();
  fitMath($('#formulas-body'));
});
$('#close-formulas').addEventListener('click', () => fDlg.close());
fDlg.addEventListener('click', (e) => { if (e.target === fDlg) fDlg.close(); });
setInterval(() => { if (fDlg.open) refreshFormulas(); }, 150);
if (q.get('rumus') !== null) { buildFormulas(); refreshFormulas(); fDlg.showModal(); fitMath($('#formulas-body')); }
