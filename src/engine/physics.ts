// Matematika mesin Honda Tiger Revo.
// Sudut kruk θ dalam derajat, 0–720 untuk satu siklus 4 langkah.
// θ = 0 adalah TMA awal langkah usaha (saat busi memercik).
//   0–180   usaha
//   180–360 buang
//   360–540 isap
//   540–720 kompresi

export const D2R = Math.PI / 180;

/** Data tetap. "resmi" = spesifikasi pabrik, "perkiraan" = belum ada buku pedoman reparasi. */
export const SPEC = {
  bore: 63.5, // mm, resmi
  stroke: 62.2, // mm, resmi
  cr: 9.0, // resmi
  rod: 105.5, // mm, panjang stang seher Tiger sumbu ke sumbu (pen piston 15 mm, pen kruk 30 mm)
  tiltDeg: 15, // kemiringan silinder ke depan, perkiraan
  compressionHeight: 30.5, // pena piston ke mahkota piston, perkiraan (disesuaikan agar celah di TMA tetap 0,9 mm)
  deckY: 168, // tinggi bidang atas silinder dari as kruk, mm
  pistonGap: 0.9, // jarak mahkota piston ke bidang atas silinder di TMA, mm
};

export interface Params {
  rpm: number; // putaran mesin untuk hitungan fisika
  pressureRise: number; // kelipatan tekanan saat pembakaran (p3 / p2)
  camDur: number; // durasi noken as, derajat kruk
  ivcAbdc: number; // klep isap menutup, derajat setelah TMB
  evoBbdc: number; // klep buang membuka, derajat sebelum TMB
  liftMax: number; // mm
  valveMass: number; // kg (klep + retainer + lifter)
  springForce: number; // N saat buka penuh
  gear: number; // gigi transmisi: 0 = netral, 1–6
  polyN: number; // eksponen politropik
  bore: number; // diameter silinder, mm (bore up)
  stroke: number; // langkah, mm (stroke up)
  valveIn: number; // diameter kepala klep isap, mm
  valveEx: number; // diameter kepala klep buang, mm
}

export const DEFAULT_PARAMS: Params = {
  rpm: 1400, // stasioner (langsam) 1.400 ± 100 rpm
  pressureRise: 4.0,
  camDur: 240,
  ivcAbdc: 50,
  evoBbdc: 50,
  liftMax: 7.5,
  valveMass: 0.09,
  springForce: 800,
  gear: 4,
  polyN: 1.3,
  bore: 63.5,
  stroke: 62.2,
  valveIn: 31.5,
  valveEx: 27,
};

// Pasangan gigi transmisi 6 percepatan, jumlah gigi [as utama, as counter].
// Gigi 2–6 dari katalog E-14: SECOND 16T/27T, THIRD 25T/32T, FOURTH 24T/25T, FIFTH 31T/28T, TOP 27T/22T.
// Gigi 1 (LOW) tidak tertulis di katalog; 11T/28T dari tabel rasio Tiger 2000/Revo (abmgarage, moladin).
export const GEARS: [number, number][] = [
  [11, 28],
  [16, 27],
  [25, 32],
  [24, 25],
  [31, 28],
  [27, 22],
];
/** Sudut drum oper gigi (derajat). Pola 1-N-2-3-4-5-6: netral setengah langkah antara 1 dan 2. */
/**
 * Pengapian CDI. Tonjolan pemicu di rotor melewati pulser dari 30° sampai 10° sebelum TMA
 * (tepi depan → tepi belakang). Derajat maju 10° saat langsam (≤ 1700 rpm) naik ke 30° (≥ 3350 rpm).
 * Angka Tiger resmi tidak ditemukan; dipakai acuan buku servis Honda ATC200 (mesin 200 cc SOHC sejenis).
 */
export const PULSER = { lead: 30, trail: 10 };
export const IGN_RPM = { idle: 1700, full: 3350 };
export function ignAdvance(rpm: number) {
  const t = Math.min(1, Math.max(0, (rpm - IGN_RPM.idle) / (IGN_RPM.full - IGN_RPM.idle)));
  return PULSER.trail + t * (PULSER.lead - PULSER.trail);
}

export const drumAngle = (g: number) => (g === 0 ? 30 : (g - 1) * 60);
/** Gigi primer: kruk as 22T (katalog E-12 no. 10), rumah kopling 68T (geraiotomotif). */
export const PRIMARY = { crank: 22, clutch: 68 };
/** Gir rantai roda (sekunder / final): depan 13T, belakang 43T (blog spesifikasi Tiger, belum resmi). */
export const FINAL = { front: 13, rear: 43 };
/** Ban belakang 120/80-18: diameter = 18·25,4 + 2·0,8·120 mm. */
export const WHEEL_D = 18 * 25.4 + 2 * 0.8 * 120; // mm
/** Gir keteng: kruk as 17T, noken as 34T (katalog E-2 & E-13), jadi noken berputar setengah kruk. */
export const CAM_DRIVE = { crank: 17, cam: 34 };
/** Kecepatan motor teoritis (km/jam) tanpa slip. g = 0 berarti netral. */
export function roadSpeed(rpm: number, g: number) {
  if (g <= 0) return 0;
  const [zm, zc] = GEARS[g - 1];
  const iTot = (PRIMARY.clutch / PRIMARY.crank) * (zc / zm) * (FINAL.rear / FINAL.front);
  return (rpm / iTot) * (Math.PI * WHEEL_D / 1e6) * 60;
}

/** Ukuran klep Tiger Revo (mm): diameter kepala isap / buang, diameter batang. */
export const VALVE = { intake: 31.5, exhaust: 27, stem: 5.5 }; // ukuran standar Tiger: isap 31,5, buang 27, batang 5,5

/** Kruk as Tiger Revolution (13000-KCN-D10): bobot rakitan ±4 kg; bandul & pen kruk perkiraan dari foto. */
export const CRANK = { mass: 4.0, webR: 55, webT: 20, pinD: 30, journalD: 25 };

// Nilai turunan geometri. Pakai `let` supaya ikut berubah saat bore / stroke dikustom (binding ES module tetap hidup).
export let r = SPEC.stroke / 2;
export const l = SPEC.rod;
export let area = (Math.PI / 4) * SPEC.bore * SPEC.bore; // mm²
export let Vd = area * SPEC.stroke; // mm³
/** Volume ruang bakar standar. Saat bore up / stroke up head tidak diubah, jadi V_c tetap dan rasio kompresi naik. */
export const VC_STD = Vd / (SPEC.cr - 1); // mm³
export let Vc = VC_STD; // mm³
export const STD = { bore: SPEC.bore, stroke: SPEC.stroke, cr: SPEC.cr, valveIn: 31.5, valveEx: 27 };

/**
 * Terapkan ukuran custom (bore, stroke, klep). Tinggi kompresi piston disesuaikan supaya mahkota piston
 * tetap 0,9 mm di bawah bidang atas silinder di TMA (seperti piston stroke-up yang pin-nya lebih tinggi).
 */
export function setGeometry(p: Pick<Params, 'bore' | 'stroke' | 'valveIn' | 'valveEx'>) {
  SPEC.bore = p.bore;
  SPEC.stroke = p.stroke;
  r = p.stroke / 2;
  area = (Math.PI / 4) * p.bore * p.bore;
  Vd = area * p.stroke;
  Vc = VC_STD;
  SPEC.cr = (Vd + Vc) / Vc;
  SPEC.compressionHeight = SPEC.deckY - SPEC.pistonGap - r - l;
  VALVE.intake = p.valveIn;
  VALVE.exhaust = p.valveEx;
}

/** Celah antar kepala klep dan jarak tepi klep ke dinding silinder (mm). Dudukan klep: isap x = -16, buang x = 15,5. */
export function valveFit(p: Pick<Params, 'bore' | 'valveIn' | 'valveEx'>) {
  // pusat dudukan klep: isap 15,25 mm, buang 15,75 mm dari sumbu silinder (jarak antar pusat 31 mm)
  const gap = 31 - p.valveIn / 2 - p.valveEx / 2;
  const wall = p.bore / 2 - Math.max(15.25 + p.valveIn / 2, 15.75 + p.valveEx / 2);
  return { gap, wall };
}

/**
 * Mach index isap (Taylor): Z = (B/d)² · c_m / (C_i · a). C_i ≈ 0,35 (koefisien aliran rata-rata), a = 343 m/s.
 * Di atas Z ≈ 0,5 efisiensi volumetrik turun tajam karena aliran di klep isap mendekati kecepatan suara.
 */
export const MACH = { Ci: 0.35, a: 343 };
/**
 * Koefisien aliran efektif klep isap. Naik sebanding L/d sampai L/d = 0,25 (di atas itu tirai klep sudah lebih luas
 * dari kepala klep), dan sebanding durasi noken (waktu klep terbuka). Patokan: noken standar 240°.
 */
export function flowCoef(p: Params) {
  const ld = p.liftMax / VALVE.intake;
  return MACH.Ci * Math.min(1, ld / 0.25) * (p.camDur / 240);
}
export function machIndex(p: Params) {
  const cm = (2 * SPEC.stroke * p.rpm) / 60000;
  return (SPEC.bore / VALVE.intake) ** 2 * cm / (flowCoef(p) * MACH.a);
}
/** Faktor pengisian silinder dari Mach index (perkiraan bentuk kurva Taylor): 1 sampai Z = 0,5, lalu turun. */
export function fillFactor(p: Params) {
  const z = machIndex(p);
  return z <= 0.5 ? 1 : Math.max(0.3, 1 - 2.5 * (z - 0.5) ** 2);
}

export const wrap720 = (a: number) => ((a % 720) + 720) % 720;

/** Tinggi pena piston dari as kruk (mm): x(θ) = r cos θ + √(l² − r² sin² θ) */
export function pinY(thetaDeg: number) {
  const t = thetaDeg * D2R;
  const s = Math.sin(t);
  return r * Math.cos(t) + Math.sqrt(l * l - r * r * s * s);
}

/** Jarak piston dari TMA (mm). */
export const pistonFromTdc = (thetaDeg: number) => r + l - pinY(thetaDeg);

/** Kecepatan piston (m/s), positif = turun menjauhi TMA. */
export function pistonVel(thetaDeg: number, rpm: number) {
  const t = thetaDeg * D2R;
  const s = Math.sin(t);
  const c = Math.cos(t);
  const dxdt = r * s + (r * r * s * c) / Math.sqrt(l * l - r * r * s * s); // mm/rad
  const omega = (2 * Math.PI * rpm) / 60;
  return (dxdt * omega) / 1000;
}

/** Sudut stang terhadap sumbu silinder (rad). */
export const rodAngle = (thetaDeg: number) => Math.asin((r * Math.sin(thetaDeg * D2R)) / l);

/** Volume silinder di atas piston (mm³). */
export const volume = (thetaDeg: number) => Vc + area * pistonFromTdc(thetaDeg);

export function valveEvents(p: Params) {
  const ivc = 540 + p.ivcAbdc;
  const ivo = ivc - p.camDur;
  const evo = 180 - p.evoBbdc;
  const evc = evo + p.camDur;
  return { ivo, ivc, evo, evc };
}

/** Profil kosinus: L(φ) = L/2 (1 − cos(2πφ/D)). */
export function liftAt(thetaDeg: number, openDeg: number, durDeg: number, L: number) {
  const phi = wrap720(thetaDeg - openDeg);
  if (phi >= durDeg) return 0;
  return (L / 2) * (1 - Math.cos((2 * Math.PI * phi) / durDeg));
}

export function lifts(thetaDeg: number, p: Params) {
  const e = valveEvents(p);
  return {
    intake: liftAt(thetaDeg, e.ivo, p.camDur, p.liftMax),
    exhaust: liftAt(thetaDeg, e.evo, p.camDur, p.liftMax),
  };
}

/** Percepatan klep maksimum (m/s²): a = L/2 · (2π/D)² · ω² */
export function valveAccMax(p: Params) {
  const omega = (2 * Math.PI * p.rpm) / 60;
  const D = p.camDur * D2R;
  return (p.liftMax / 1000 / 2) * Math.pow((2 * Math.PI) / D, 2) * omega * omega;
}

/** RPM saat per klep tidak lagi sanggup menahan klep (klep melayang). */
export function floatRpm(p: Params) {
  const D = p.camDur * D2R;
  const k = (p.liftMax / 1000 / 2) * Math.pow((2 * Math.PI) / D, 2) * p.valveMass;
  const omega = Math.sqrt(p.springForce / k);
  return (omega * 60) / (2 * Math.PI);
}

export const STROKES = [
  { name: 'Usaha', key: 'power', color: '#ff8a3d' },
  { name: 'Buang', key: 'exhaust', color: '#a0a7b0' },
  { name: 'Isap', key: 'intake', color: '#4da3ff' },
  { name: 'Kompresi', key: 'compression', color: '#f2c94c' },
] as const;

export const strokeIndex = (thetaDeg: number) => Math.floor(wrap720(thetaDeg) / 180);

/** Tekanan di silinder (Pa), model sederhana: politropik + pembakaran seketika di TMA. */
export function pressure(thetaDeg: number, p: Params) {
  const p0 = 1.0e5;
  const n = p.polyN;
  const t = wrap720(thetaDeg);
  const e = valveEvents(p);
  const vIvc = volume(e.ivc);
  const pin = p0 * fillFactor(p); // tekanan awal kompresi, turun kalau klep isap tersedak (Mach index tinggi)
  const p2 = pin * Math.pow(vIvc / Vc, n);
  const p3 = p2 * p.pressureRise;
  if (t >= e.ivc) return pin * Math.pow(vIvc / volume(t), n);
  if (t < e.evo) return p3 * Math.pow(Vc / volume(t), n);
  if (t < 180) {
    const pe = p3 * Math.pow(Vc / volume(e.evo), n);
    const k = (t - e.evo) / (180 - e.evo);
    return pe + (p0 - pe) * k;
  }
  return p0;
}

/** Kerja satu siklus W = ∮ p dV (joule). */
export function cycleWork(p: Params) {
  const step = 0.5;
  let W = 0;
  for (let t = 0; t < 720; t += step) {
    const pa = pressure(t, p);
    const pb = pressure(t + step, p);
    const dV = (volume(t + step) - volume(t)) * 1e-9;
    W += ((pa + pb) / 2) * dV;
  }
  return W;
}

export function summary(p: Params) {
  const e = valveEvents(p);
  const W = cycleWork(p);
  const power = (W * p.rpm) / 120; // watt
  return {
    W,
    powerW: power,
    hp: power / 745.7,
    crDyn: volume(e.ivc) / Vc,
    accMax: valveAccMax(p),
    forceNeeded: valveAccMax(p) * p.valveMass,
    floatRpm: floatRpm(p),
    meanPistonSpeed: (2 * SPEC.stroke * p.rpm) / 60 / 1000,
    overlap: e.evc - 360 - (e.ivo - 360),
    events: e,
  };
}
