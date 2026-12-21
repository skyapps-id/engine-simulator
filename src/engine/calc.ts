// Hitungan langsung: setiap rumus diisi angka saat ini (θ, rpm, parameter) lalu ditampilkan hasilnya.
// Urutan baris di PART_CALC sama dengan urutan PART_INFO[id].formulas; null = rumus itu tidak dihitung.
import {
  D2R, SPEC, VALVE, CRANK, GEARS, PRIMARY, CAM_DRIVE, FINAL, WHEEL_D, PULSER, IGN_RPM, ignAdvance, roadSpeed, drumAngle,
  Vc, Vd, area, r, l, pinY, pistonFromTdc, pistonVel, rodAngle, volume, lifts, pressure, valveEvents, summary, wrap720, flowCoef, machIndex, fillFactor, MACH,
  type Params,
} from './physics';
import type { PartId } from './model';

export const R = String.raw;

/** Angka gaya Indonesia untuk TeX: koma desimal, spasi tipis pemisah ribuan. */
export function N(n: number, d = 1) {
  const v = Math.abs(n) < 0.5 * 10 ** -d ? 0 : n;
  return v
    .toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d })
    .replace(/,/g, '{,}')
    .replace(/\./g, '\\,');
}
/** Angka sebagai operand: negatif diberi kurung. */
export const Q = (n: number, d = 1) => (n < -0.5 * 10 ** -d ? `(${N(n, d)})` : N(n, d));
/** Notasi ilmiah a·10^b. */
export function S(n: number, d = 2) {
  if (n === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(n)));
  return `${N(n / 10 ** e, d)}\\cdot 10^{${e}}`;
}
export const u = (s: string) => `\\,\\text{${s}}`;
export const deg = (n: number, d = 0) => `${N(n, d)}^\\circ`;

export type Calc = (t: number, p: Params) => (string | null)[];

// ---------- besaran bersama ----------
export const P0 = 1e5;
export const omega = (p: Params) => (2 * Math.PI * p.rpm) / 60;
export const gasForce = (t: number, p: Params) => (pressure(t, p) - P0) * area * 1e-6; // N
export const torqueAt = (t: number, p: Params) => {
  const b = rodAngle(t);
  return (gasForce(t, p) * (r / 1000) * Math.sin(t * D2R + b)) / Math.cos(b);
};
/** Massa satu bandul piringan baja (kg) dan momen inersia dua bandul (kg·m²). */
export const webMass = () => Math.PI * (CRANK.webR / 1000) ** 2 * (CRANK.webT / 1000) * 7850;
export const crankI = () => 2 * 0.5 * webMass() * (CRANK.webR / 1000) ** 2;
const VE = 0.85;
const airQ = (p: Params) => ((Vd * 1e-9 * p.rpm) / 120) * VE; // m³/s
const iP = PRIMARY.clutch / PRIMARY.crank;
const iF = FINAL.rear / FINAL.front;
const CHAIN_P = 6.35;
const sprR = (z: number) => CHAIN_P / (2 * Math.sin(Math.PI / z));

/** Jari-jari gir noken (mm), dipakai penegang. */
export const CAM_SPR_R = sprR(CAM_DRIVE.cam);

const thetaLine = (t: number) => R`\theta = ${deg(wrap720(t))}`;

const valveCalc = (d: number, lift: number, p: Params) => {
  const cm = (2 * SPEC.stroke * p.rpm) / 60000;
  const D = N(d, Number.isInteger(d) ? 0 : 1); // 31,5 tetap 31,5; 27 tetap 27
  return [
    R`A_{tirai} = \pi\cdot ${D}\cdot ${N(lift, 2)} = ${N(Math.PI * d * lift, 0)}${u('mm')}^2 \qquad A_{kepala} = \tfrac{\pi}{4}\cdot ${D}^2 = ${N((Math.PI / 4) * d * d, 0)}${u('mm')}^2`,
    R`v_{gas} \approx \left(\dfrac{${N(SPEC.bore, 1)}}{${D}}\right)^{2}\cdot ${N(cm, 2)} = ${N((SPEC.bore / d) ** 2, 2)}\cdot ${N(cm, 2)} = ${N((SPEC.bore / d) ** 2 * cm, 1)}${u('m/s')}`,
  ];
};

const fluxTime = (p: Params) =>
  R`\Delta t_{magnet} = \dfrac{60}{6\,n} = \dfrac{60}{6\cdot ${N(p.rpm, 0)}} = ${N((60 / (6 * p.rpm)) * 1000, 2)}${u('ms')}\ \ (\text{makin cepat, } e \text{ makin besar})`;

export const PART_CALC: Partial<Record<PartId, Calc>> = {
  silinder: () => [R`V_d = \dfrac{\pi}{4}\cdot ${N(SPEC.bore)}^2\cdot ${N(SPEC.stroke)} = ${N(Vd, 0)}${u('mm')}^3 = ${N(Vd / 1000)}${u('cc')}`],
  kepala: () => [
    R`CR = \dfrac{${N(Vd / 1000)} + ${N(Vc / 1000, 2)}}{${N(Vc / 1000, 2)}} = ${N(SPEC.cr)}`,
    R`V_c = \dfrac{${N(Vd / 1000)}}{${N(SPEC.cr)} - 1} = ${N(Vc / 1000, 2)}${u('cc')}`,
  ],
  knalpot: (t, p) => {
    const mAir = 1.2 * airQ(p);
    const mFuel = mAir / 14.7;
    const rho = 101325 / (287 * 900);
    const aH = Math.PI * 0.013 * 0.013;
    const open = lifts(t, p).exhaust > 0.05;
    return [
      R`\rho_{buang} = \dfrac{101\,325}{287\cdot 900} = ${N(rho, 3)}${u('kg/m')}^3`,
      R`v = \dfrac{${S(mAir)} + ${S(mFuel)}}{${N(rho, 3)}\cdot ${S(aH)}} = ${N((mAir + mFuel) / (rho * aH), 0)}${u('m/s')}` +
        (open ? '' : R`\ \ (\text{klep tutup: } 0)`),
    ];
  },
  karburator: (t, p) => {
    const aV = (Math.PI / 4) * 28 * 28;
    const vp = Math.max(0, pistonVel(t, p.rpm));
    const open = lifts(t, p).intake > 0.05;
    const vMean = airQ(p) / (aV * 1e-6);
    const mAir = 1.2 * airQ(p) * 1000;
    return [
      open
        ? R`v_2 = v_p\dfrac{A_p}{A_v} = ${N(vp, 2)}\cdot\dfrac{${N(area, 0)}}{${N(aV, 0)}} = ${N(vp * (area / aV), 1)}${u('m/s')}`
        : R`\text{klep isap tertutup} \Rightarrow v_2 = 0`,
      R`\Delta p = \tfrac12\cdot 1{,}2\cdot ${N(vMean, 1)}^2 = ${N(0.5 * 1.2 * vMean * vMean, 0)}${u('Pa')}\ \ (\bar v_{venturi})`,
      R`\dot m_{bensin} = \dfrac{${N(mAir, 2)}}{14{,}7} = ${N(mAir / 14.7, 3)}${u('g/s')}`,
    ];
  },
  piston: (t, p) => {
    const T = wrap720(t);
    const s = Math.sin(T * D2R), c = Math.cos(T * D2R);
    const w = omega(p);
    const dx = (pistonVel(t, p.rpm) * 1000) / w;
    return [
      R`x = ${N(r)}\cdot ${Q(c, 3)} + \sqrt{${N(l)}^2 - ${N(r)}^2\cdot ${Q(s, 3)}^2} = ${N(pinY(t))}${u('mm')}\quad(${thetaLine(t)})`,
      R`v = ${N(dx)}${u('mm/rad')}\cdot ${N(w)}${u('rad/s')} = ${N(pistonVel(t, p.rpm), 2)}${u('m/s')}`,
      R`\bar v = \dfrac{2\cdot ${N(SPEC.stroke)}\cdot ${N(p.rpm, 0)}}{60} = ${N((2 * SPEC.stroke * p.rpm) / 60, 0)}${u('mm/s')} = ${N((2 * SPEC.stroke * p.rpm) / 60000, 2)}${u('m/s')}`,
    ];
  },
  stang: (t, p) => {
    const T = wrap720(t);
    const phi = rodAngle(t);
    return [
      R`\sin\varphi = \dfrac{${N(r)}\cdot ${Q(Math.sin(T * D2R), 3)}}{${N(l)}} = ${N(Math.sin(phi), 3)} \Rightarrow \varphi = ${deg(phi / D2R, 1)}`,
      R`F_{samping} = ${Q(gasForce(t, p), 0)}\cdot ${Q(Math.tan(phi), 3)} = ${N(gasForce(t, p) * Math.tan(phi), 0)}${u('N')}`,
    ];
  },
  kruk: (t, p) => {
    const w = omega(p);
    const phi = rodAngle(t);
    const T = wrap720(t);
    const I = crankI();
    return [
      R`\omega = \dfrac{2\pi\cdot ${N(p.rpm, 0)}}{60} = ${N(w)}${u('rad/s')}`,
      R`T = ${Q(gasForce(t, p), 0)}\cdot ${N(r / 1000, 4)}\cdot\dfrac{\sin(${deg(T)} + ${deg(phi / D2R, 1)})}{\cos ${deg(phi / D2R, 1)}} = ${N(torqueAt(t, p))}${u('N')}\cdot\text{m}`,
      R`I \approx 2\cdot\tfrac12\cdot ${N(webMass(), 2)}\cdot ${N(CRANK.webR / 1000, 3)}^2 = ${N(I * 1e4, 1)}${u('kg')}\cdot\text{cm}^2`,
      R`E_k = \tfrac12\cdot ${N(I, 5)}\cdot ${N(w)}^2 = ${N(0.5 * I * w * w, 0)}${u('J')}`,
    ];
  },
  generator: (t, p) => {
    const a = ((t % 360) + 360) % 360;
    const toTMA = a === 0 ? 0 : 360 - a;
    return [fluxTime(p), R`s_{tanda} = 48{,}7\cdot ${N(toTMA * D2R, 3)}${u('rad')} = ${N(48.7 * toTMA * D2R)}${u('mm')}\ \ (\text{ke TMA})`];
  },
  noken: (t, p) => {
    const e = valveEvents(p);
    const lf = lifts(t, p);
    const which = lf.intake > 0 ? { n: 'isap', o: e.ivo, L: lf.intake } : lf.exhaust > 0 ? { n: 'buang', o: e.evo, L: lf.exhaust } : null;
    const phi = which ? wrap720(t - which.o) : 0;
    return [
      R`n_{noken} = \dfrac{${N(p.rpm, 0)}}{2} = ${N(p.rpm / 2, 0)}${u('rpm')}`,
      // bentuk rumus selalu sama (juga saat klep tertutup) supaya tinggi barisnya tidak naik-turun
      R`L = \dfrac{${N(p.liftMax)}}{2}\left(1 - \cos\dfrac{2\pi\cdot ${N(phi, 0)}}{${N(p.camDur, 0)}}\right) = ${N(which ? which.L : 0, 2)}${u('mm')}\ \ (\text{${which ? which.n : 'tertutup'}})`,
      R`C_i = 0{,}35\cdot\min\left(1, \dfrac{${N(p.liftMax)}/${N(VALVE.intake)}}{0{,}25}\right)\cdot\dfrac{${N(p.camDur, 0)}}{240} = ${N(flowCoef(p), 3)}`,
      R`Z = \left(\dfrac{${N(SPEC.bore, 2)}}{${N(VALVE.intake)}}\right)^2\dfrac{${N((2 * SPEC.stroke * p.rpm) / 60000, 2)}}{${N(flowCoef(p), 3)}\cdot ${MACH.a}} = ${N(machIndex(p), 3)} \Rightarrow \text{pengisian } ${N(fillFactor(p) * 100, 0)}\,\%`,
    ];
  },
  klepIsap: (t, p) => {
    const ivc = valveEvents(p).ivc;
    return [
      ...valveCalc(VALVE.intake, lifts(t, p).intake, p),
      R`CR_{dinamis} = \dfrac{${N(volume(ivc) / 1000, 1)}}{${N(Vc / 1000, 2)}} = ${N(volume(ivc) / Vc, 2)}`,
    ];
  },
  klepBuang: (t, p) => {
    const e = valveEvents(p);
    return [
      ...valveCalc(VALVE.exhaust, lifts(t, p).exhaust, p),
      R`\text{overlap} = ${deg(e.evc)} - ${deg(e.ivo)} = ${deg(e.evc - e.ivo)}`,
    ];
  },
  perKlep: (_t, p) => {
    const w = omega(p);
    const D = p.camDur * D2R;
    const a = (p.liftMax / 2000) * ((2 * Math.PI) / D) ** 2 * w * w;
    return [
      R`a = \dfrac{${N(p.liftMax / 1000, 4)}}{2}\left(\dfrac{2\pi}{${N(D, 3)}}\right)^2\cdot ${N(w)}^2 = ${N(a, 0)}${u('m/s')}^2`,
      R`F = ${N(p.valveMass, 3)}\cdot ${N(a, 0)} = ${N(a * p.valveMass, 0)}${u('N')} ${a * p.valveMass <= p.springForce ? '\\le' : '>'} ${N(p.springForce, 0)}${u('N')}\ (\text{per})`,
    ];
  },
  rantai: (_t, p) => [R`n_{noken} = ${N(p.rpm, 0)}\cdot\dfrac{${CAM_DRIVE.crank}}{${CAM_DRIVE.cam}} = ${N((p.rpm * CAM_DRIVE.crank) / CAM_DRIVE.cam, 0)}${u('rpm')}`],
  girKeteng: (_t, p) => {
    const z = CAM_DRIVE.crank, zc = CAM_DRIVE.cam;
    return [
      R`r_{17} = \dfrac{6{,}35}{2\sin(180^\circ/${z})} = ${N(sprR(z))}${u('mm')},\quad r_{34} = ${N(sprR(zc))}${u('mm')}`,
      R`v_{rantai} = \dfrac{${z}\cdot 6{,}35\cdot ${N(p.rpm, 0)}}{60} = ${N((z * CHAIN_P * p.rpm) / 60, 0)}${u('mm/s')} = ${N((z * CHAIN_P * p.rpm) / 60000, 2)}${u('m/s')}`,
      R`n_{noken} = ${N(p.rpm, 0)}\cdot\dfrac{${z}}{${zc}} = ${N((p.rpm * z) / zc, 0)}${u('rpm')}`,
    ];
  },
  bearing: (_t, p) => {
    const L = (22.5 / 2.5) ** 3;
    return [
      R`L_{10} = \left(\dfrac{22{,}5}{2{,}5}\right)^3\cdot 10^6 = ${N(L, 0)}\cdot 10^6\ \text{putaran}`,
      R`L_{10h} = \dfrac{10^6}{60\cdot ${N(p.rpm, 0)}}\cdot ${N(L, 0)} = ${N((L * 1e6) / (60 * p.rpm), 0)}${u('jam')}`,
    ];
  },
  gas: (t, p) => {
    const V = volume(t) / 1000;
    const pb = pressure(t, p) / 1e5;
    const sm = summary(p);
    return [
      R`V = ${N(Vc / 1000, 2)} + ${N(area / 100, 2)}\cdot ${N(pistonFromTdc(t) / 10, 2)} = ${N(V)}${u('cc')}`,
      R`${N(pb, 2)}${u('bar')}\cdot ${N(V)}^{${N(p.polyN, 2)}} = ${N(pb * V ** p.polyN, 0)}`,
      R`W = ${N(sm.W, 0)}${u('J')},\quad P = \dfrac{${N(sm.W, 0)}\cdot ${N(p.rpm, 0)}}{120} = ${N(sm.powerW, 0)}${u('W')}`,
    ];
  },
  busi: (_t, p) => {
    const pc = pressure(360 - ignAdvance(p.rpm), p) / 1e5;
    return [
      R`U \approx 3 + 3\cdot 0{,}7\cdot ${N(pc)} = ${N(3 + 2.1 * pc)}${u('kV')}`,
      R`f = \dfrac{${N(p.rpm, 0)}}{60} = ${N(p.rpm / 60)}${u('/s')}`,
    ];
  },
  spul: (_t, p) => [
    fluxTime(p),
    R`f = \dfrac{6}{2}\cdot\dfrac{${N(p.rpm, 0)}}{60} = ${N((3 * p.rpm) / 60, 0)}${u('Hz')}`,
    R`V_{puncak} \approx 100\cdot\dfrac{${N(p.rpm, 0)}}{1\,400} = ${N(Math.min(400, (100 * p.rpm) / 1400), 0)}${u('V')}\ (\text{eksiter, perkiraan})`,
  ],
  pulser: (_t, p) => [
    R`\Delta t_{tonjolan} = \dfrac{${PULSER.lead}^\circ - ${PULSER.trail}^\circ}{6\cdot ${N(p.rpm, 0)}} = ${N(((PULSER.lead - PULSER.trail) / (6 * p.rpm)) * 1000, 2)}${u('ms')}`,
    R`\omega = \dfrac{2\pi\cdot ${N(p.rpm, 0)}}{60} = ${N(omega(p))}${u('rad/s')}`,
  ],
  cdi: (_t, p) => {
    const raw = PULSER.trail + ((PULSER.lead - PULSER.trail) * (p.rpm - IGN_RPM.idle)) / (IGN_RPM.full - IGN_RPM.idle);
    const adv = ignAdvance(p.rpm);
    return [
      R`E = \tfrac12\cdot 10^{-6}\cdot 300^2 = 0{,}045${u('J')} = 45${u('mJ')}`,
      R`\theta = 10 + 20\cdot\dfrac{${N(p.rpm, 0)} - 1\,700}{1\,650} = ${N(raw)}` + (Math.abs(raw - adv) > 0.01 ? R` \Rightarrow ${deg(adv, 1)}\ (\text{batas})` : R`^\circ`),
      R`\Delta t = \dfrac{${PULSER.lead} - ${N(adv)}}{6\cdot ${N(p.rpm, 0)}} = ${N(((PULSER.lead - adv) / (6 * p.rpm)) * 1000, 2)}${u('ms')}`,
      R`t = \dfrac{${N(adv)}}{6\cdot ${N(p.rpm, 0)}} = ${N((adv / (6 * p.rpm)) * 1000, 2)}${u('ms')}`,
    ];
  },
  koil: () => [R`U_2 \approx 300\cdot 80 = 24\,000${u('V')}`, null],
  transmisi: (_t, p) => {
    if (!p.gear) return [R`\text{netral: tidak ada gigi terkunci}`, null, R`n_{gir\,depan} = 0`, R`v = 0`];
    const [zm, zc] = GEARS[p.gear - 1];
    const ig = zc / zm;
    const it = iP * ig;
    return [
      R`i_{${p.gear}} = \dfrac{${zc}}{${zm}} = ${N(ig, 3)}`,
      R`i_{total} = \dfrac{${PRIMARY.clutch}}{${PRIMARY.crank}}\cdot ${N(ig, 3)} = ${N(it, 3)}`,
      R`n_{gir\,depan} = \dfrac{${N(p.rpm, 0)}}{${N(it, 3)}} = ${N(p.rpm / it, 0)}${u('rpm')}`,
      R`v = \dfrac{${N(p.rpm, 0)}}{${N(iP, 3)}\cdot ${N(ig, 3)}\cdot ${N(iF, 3)}}\cdot\pi\cdot ${N(WHEEL_D / 1000, 3)}\cdot\dfrac{60}{1000} = ${N(roadSpeed(p.rpm, p.gear), 1)}${u('km/jam')}`,
    ];
  },
  kopling: () => [R`i_{primer} = \dfrac{${PRIMARY.clutch}}{${PRIMARY.crank}} = ${N(iP, 3)}`],
  penegang: () => [R`\Delta\theta \approx \dfrac{1}{${N(CAM_SPR_R)}}${u('rad')} = ${deg(1 / CAM_SPR_R / D2R, 2)}\ \ (\text{kendor } 1\,\text{mm})`],
  pompaOli: (_t, p) => [R`n_{pompa} = ${N(p.rpm, 0)}\cdot\dfrac{14}{26} = ${N((p.rpm * 14) / 26, 0)}${u('rpm')}`],
  starter: () => [R`i_{starter} = \dfrac{56}{9}\cdot\dfrac{62}{20} = ${N((56 / 9) * (62 / 20), 1)}`],
  operGigi: (_t, p) => [p.gear === 0 ? R`\phi_N = 30^\circ\ (\text{netral})` : R`\phi_{drum} = (${p.gear} - 1)\cdot 60^\circ = ${deg(drumAngle(p.gear))}`],
  kickStarter: () => [R`T = 400${u('N')}\cdot 0{,}15${u('m')} = 60${u('N')}\cdot\text{m}`],
};
