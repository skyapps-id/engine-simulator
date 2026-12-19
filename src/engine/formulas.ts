// Kumpulan semua rumus mesin, dikelompokkan dari geometri sampai roda belakang.
// Setiap rumus punya nilai hidup yang dihitung dari sudut kruk θ dan parameter saat ini.
import {
  D2R, SPEC, GEARS, PRIMARY, FINAL, WHEEL_D, CAM_DRIVE, PULSER, IGN_RPM, ignAdvance, roadSpeed,
  Vc, Vd, area, r, l, pinY, pistonFromTdc, pistonVel, rodAngle, volume, lifts, pressure, valveEvents,
  summary, wrap720, type Params,
} from './physics';
import { PART_INFO } from './info';
import { PART_CALC, R, N, Q, S, u, deg, omega as omg, torqueAt as tq, gasForce } from './calc';
import { LABEL_NAMES, type PartId } from './model';

export interface FormulaItem {
  name: string;
  tex: string;
  value?: (t: number, p: Params) => string;
  /** Rumus yang sudah diisi angka saat ini (TeX). */
  calc?: (t: number, p: Params) => string | null;
}
export interface FormulaGroup {
  title: string;
  intro: string;
  items: FormulaItem[];
}

const f = (n: number, d = 1) =>
  (Math.abs(n) < 0.5 * 10 ** -d ? 0 : n).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

const omega = (p: Params) => (2 * Math.PI * p.rpm) / 60;
const lam = () => r / l;
const P0 = 1e5;
const GAMMA = 1.4;
const VE = 0.85; // efisiensi volumetrik, perkiraan
const AFR = 14.7;
const iPrimary = PRIMARY.clutch / PRIMARY.crank;
const iFinal = FINAL.rear / FINAL.front;

const torqueAt = tq;

/** Percepatan piston (m/s²), pendekatan dua suku. */
const pistonAcc = (t: number, p: Params) => {
  const th = t * D2R;
  return omega(p) ** 2 * (r / 1000) * (Math.cos(th) + lam() * Math.cos(2 * th));
};

export const FORMULA_GROUPS: FormulaGroup[] = [
  {
    title: '1. Geometri silinder',
    intro: 'Ukuran dasar dari diameter silinder D = 63,5 mm, langkah S = 62,2 mm dan rasio kompresi 9,0 (spesifikasi resmi).',
    items: [
      { name: 'Volume langkah', calc: () => R`\tfrac{\pi}{4}\cdot ${N(SPEC.bore)}^2\cdot ${N(SPEC.stroke)} = ${N(Vd, 0)}${u('mm')}^3`, tex: String.raw`V_d = \dfrac{\pi}{4} D^2 S`, value: () => `${f(Vd / 1000, 1)} cc` },
      { name: 'Volume ruang bakar', calc: () => R`\dfrac{${N(Vd / 1000)}}{${N(SPEC.cr)} - 1} = ${N(Vc / 1000, 2)}${u('cc')}`, tex: String.raw`V_c = \dfrac{V_d}{\varepsilon - 1}`, value: () => `${f(Vc / 1000, 2)} cc` },
      { name: 'Rasio kompresi', calc: () => R`\dfrac{${N(Vd / 1000)} + ${N(Vc / 1000, 2)}}{${N(Vc / 1000, 2)}} = ${N(SPEC.cr)}`, tex: String.raw`\varepsilon = \dfrac{V_d + V_c}{V_c}`, value: () => `${f(SPEC.cr, 1)} : 1` },
      { name: 'Luas piston', calc: () => R`\tfrac{\pi}{4}\cdot ${N(SPEC.bore)}^2 = ${N(area, 0)}${u('mm')}^2`, tex: String.raw`A = \dfrac{\pi}{4} D^2`, value: () => `${f(area / 100, 2)} cm²` },
      { name: 'Jari-jari engkol & rasio stang', calc: () => R`r = \dfrac{${N(SPEC.stroke)}}{2} = ${N(r)},\ \lambda = \dfrac{${N(r)}}{${N(l)}} = ${N(lam(), 3)}`, tex: String.raw`r = \dfrac{S}{2},\quad \lambda = \dfrac{r}{l}`, value: () => `r = ${f(r, 1)} mm, λ = ${f(lam(), 3)}` },
      { name: 'Volume di atas piston', calc: (t) => R`${N(Vc / 1000, 2)} + ${N(area / 100, 2)}\cdot ${N(pistonFromTdc(t) / 10, 2)} = ${N(volume(t) / 1000)}${u('cc')}`, tex: String.raw`V(\theta) = V_c + A\,s(\theta)`, value: (t) => `${f(volume(t) / 1000, 1)} cc` },
    ],
  },
  {
    title: '2. Gerak piston & stang (kinematika)',
    intro: 'Mekanisme engkol mengubah putaran kruk as menjadi gerak naik-turun piston.',
    items: [
      { name: 'Kecepatan sudut kruk', calc: (_t, p) => R`\dfrac{2\pi\cdot ${N(p.rpm, 0)}}{60} = ${N(omg(p))}${u('rad/s')}`, tex: String.raw`\omega = \dfrac{2\pi n}{60}`, value: (_t, p) => `${f(omega(p), 0)} rad/s` },
      { name: 'Tinggi pena piston', calc: (t) => { const T = wrap720(t) * D2R; return R`${N(r)}\cdot ${Q(Math.cos(T), 3)} + \sqrt{${N(l)}^2 - ${N(r)}^2\cdot ${Q(Math.sin(T), 3)}^2} = ${N(pinY(t))}${u('mm')}`; }, tex: String.raw`x(\theta) = r\cos\theta + \sqrt{l^2 - r^2\sin^2\theta}`, value: (t) => `${f(pinY(t), 1)} mm` },
      { name: 'Jarak piston dari TMA', calc: (t) => R`${N(r)} + ${N(l)} - ${N(pinY(t))} = ${N(pistonFromTdc(t))}${u('mm')}`, tex: String.raw`s(\theta) = r + l - x(\theta)`, value: (t) => `${f(pistonFromTdc(t), 1)} mm` },
      { name: 'Sudut stang', calc: (t) => R`\arcsin(${N(lam(), 3)}\cdot ${Q(Math.sin(t * D2R), 3)}) = ${deg(rodAngle(t) / D2R, 1)}`, tex: String.raw`\beta = \arcsin(\lambda \sin\theta)`, value: (t) => `${f(rodAngle(t) / D2R, 1)}°` },
      {
        name: 'Kecepatan piston', calc: (t, p) => R`${N(omg(p))}\cdot ${N(r / 1000, 4)}\cdot(\ldots) = ${N(pistonVel(t, p.rpm), 2)}${u('m/s')}\quad (\theta = ${deg(wrap720(t))})`,
        tex: String.raw`v = \omega r\left(\sin\theta + \dfrac{\lambda \sin 2\theta}{2\sqrt{1-\lambda^2\sin^2\theta}}\right)`,
        value: (t, p) => `${f(pistonVel(t, p.rpm), 1)} m/s`,
      },
      { name: 'Percepatan piston', calc: (t, p) => { const T = t * D2R; return R`${N(omg(p))}^2\cdot ${N(r / 1000, 4)}\,(${Q(Math.cos(T), 3)} + ${N(lam(), 3)}\cdot ${Q(Math.cos(2 * T), 3)}) = ${N(pistonAcc(t, p), 0)}${u('m/s')}^2`; }, tex: String.raw`a \approx \omega^2 r\,(\cos\theta + \lambda\cos 2\theta)`, value: (t, p) => `${f(pistonAcc(t, p) / 9.81, 0)} g` },
      { name: 'Kecepatan rata-rata', calc: (_t, p) => R`\dfrac{2\cdot ${N(SPEC.stroke / 1000, 4)}\cdot ${N(p.rpm, 0)}}{60} = ${N((2 * SPEC.stroke * p.rpm) / 60000, 2)}${u('m/s')}`, tex: String.raw`\bar v = \dfrac{2\,S\,n}{60}`, value: (_t, p) => `${f((2 * SPEC.stroke * p.rpm) / 60000, 1)} m/s` },
      { name: 'Gaya inersia piston (massa ±0,25 kg, perkiraan)', calc: (t, p) => R`0{,}25\cdot ${Q(pistonAcc(t, p), 0)} = ${N(0.25 * pistonAcc(t, p), 0)}${u('N')}`, tex: String.raw`F_i = m\,a`, value: (t, p) => `${f(0.25 * pistonAcc(t, p), 0)} N` },
    ],
  },
  {
    title: '3. Termodinamika siklus Otto',
    intro: 'Model politropik pV^n = konstan, pembakaran dianggap seketika di TMA. Angka daya adalah daya indikatif (sebelum gesekan).',
    items: [
      { name: 'Proses politropik', calc: (t, p) => { const V = volume(t) / 1000, pb = pressure(t, p) / 1e5; return R`${N(pb, 2)}\cdot ${N(V)}^{${N(p.polyN, 2)}} = ${N(pb * V ** p.polyN, 0)}\ (\text{bar, cc})`; }, tex: String.raw`p V^{\,n} = \text{konstan}`, value: (_t, p) => `n = ${f(p.polyN, 2)}` },
      {
        name: 'Tekanan akhir kompresi', calc: (_t, p) => { const vi = volume(valveEvents(p).ivc); return R`1\cdot\left(\dfrac{${N(vi / 1000)}}{${N(Vc / 1000, 2)}}\right)^{${N(p.polyN, 2)}} = ${N(Math.pow(vi / Vc, p.polyN), 1)}${u('bar')}`; },
        tex: String.raw`p_2 = p_1 \left(\dfrac{V_{IVC}}{V_c}\right)^{n}`,
        value: (_t, p) => `${f((P0 * Math.pow(volume(valveEvents(p).ivc) / Vc, p.polyN)) / 1e5, 1)} bar`,
      },
      {
        name: 'Tekanan puncak pembakaran', calc: (_t, p) => { const p2 = Math.pow(volume(valveEvents(p).ivc) / Vc, p.polyN); return R`${N(p.pressureRise)}\cdot ${N(p2, 1)} = ${N(p2 * p.pressureRise, 1)}${u('bar')}`; },
        tex: String.raw`p_3 = k\,p_2`,
        value: (_t, p) => `${f((P0 * Math.pow(volume(valveEvents(p).ivc) / Vc, p.polyN) * p.pressureRise) / 1e5, 1)} bar`,
      },
      { name: 'Tekanan sekarang', calc: (t, p) => R`p(${deg(wrap720(t))}) = ${N(pressure(t, p) / 1e5, 2)}${u('bar')},\ V = ${N(volume(t) / 1000)}${u('cc')}`, tex: String.raw`p(\theta) = p_3\left(\dfrac{V_c}{V(\theta)}\right)^{n}\ \text{(usaha)}`, value: (t, p) => `${f(pressure(t, p) / 1e5, 1)} bar` },
      { name: 'Kompresi dinamis', calc: (_t, p) => { const vi = volume(valveEvents(p).ivc); return R`\dfrac{${N(vi / 1000)}}{${N(Vc / 1000, 2)}} = ${N(vi / Vc, 2)}`; }, tex: String.raw`\varepsilon_{dyn} = \dfrac{V(\theta_{IVC})}{V_c}`, value: (_t, p) => `${f(summary(p).crDyn, 2)} : 1` },
      { name: 'Efisiensi Otto ideal', calc: () => R`1 - \dfrac{1}{${N(SPEC.cr)}^{0{,}4}} = ${N(1 - 1 / Math.pow(SPEC.cr, GAMMA - 1), 3)}`, tex: String.raw`\eta_{Otto} = 1 - \dfrac{1}{\varepsilon^{\gamma - 1}}`, value: () => `${f((1 - 1 / Math.pow(SPEC.cr, GAMMA - 1)) * 100, 1)} %` },
      { name: 'Kerja per siklus', calc: (_t, p) => R`\textstyle\sum p\,\Delta V\ (\Delta\theta = 0{,}5^\circ) = ${N(summary(p).W, 1)}${u('J')}`, tex: String.raw`W = \oint p\,dV`, value: (_t, p) => `${f(summary(p).W, 0)} J` },
      { name: 'Tekanan efektif rata-rata', calc: (_t, p) => R`\dfrac{${N(summary(p).W, 1)}}{${S(Vd * 1e-9)}} = ${S(summary(p).W / (Vd * 1e-9))}${u('Pa')}`, tex: String.raw`p_{me} = \dfrac{W}{V_d}`, value: (_t, p) => `${f(summary(p).W / (Vd * 1e-9) / 1e5, 1)} bar` },
      { name: 'Daya (4 langkah: 1 usaha tiap 2 putaran)', calc: (_t, p) => R`\dfrac{${N(summary(p).W, 1)}\cdot ${N(p.rpm, 0)}}{120} = ${N(summary(p).powerW, 0)}${u('W')}`, tex: String.raw`P = \dfrac{W\,n}{120}`, value: (_t, p) => `${f(summary(p).powerW / 1000, 1)} kW = ${f(summary(p).hp, 1)} hp` },
      { name: 'Torsi rata-rata', calc: (_t, p) => R`\dfrac{${N(summary(p).W, 1)}}{4\pi} = ${N(summary(p).W / (4 * Math.PI), 2)}${u('N')}\cdot\text{m}`, tex: String.raw`T = \dfrac{P}{\omega} = \dfrac{W}{4\pi}`, value: (_t, p) => `${f(summary(p).W / (4 * Math.PI), 1)} N·m` },
    ],
  },
  {
    title: '4. Gaya & torsi di kruk as',
    intro: 'Tekanan gas mendorong piston; stang mengubah gaya itu menjadi torsi di pena kruk.',
    items: [
      { name: 'Gaya gas di piston', calc: (t, p) => R`(${S(pressure(t, p))} - 10^5)\cdot ${S(area * 1e-6)} = ${N(gasForce(t, p), 0)}${u('N')}`, tex: String.raw`F_g = (p - p_0)\,A`, value: (t, p) => `${f((pressure(t, p) - P0) * area * 1e-6, 0)} N` },
      { name: 'Gaya di stang', calc: (t, p) => R`\dfrac{${Q(gasForce(t, p), 0)}}{\cos ${deg(rodAngle(t) / D2R, 1)}} = ${N(gasForce(t, p) / Math.cos(rodAngle(t)), 0)}${u('N')}`, tex: String.raw`F_s = \dfrac{F_g}{\cos\beta}`, value: (t, p) => `${f(((pressure(t, p) - P0) * area * 1e-6) / Math.cos(rodAngle(t)), 0)} N` },
      { name: 'Gaya samping ke dinding silinder', calc: (t, p) => R`${Q(gasForce(t, p), 0)}\cdot\tan ${deg(rodAngle(t) / D2R, 1)} = ${N(gasForce(t, p) * Math.tan(rodAngle(t)), 0)}${u('N')}`, tex: String.raw`F_n = F_g \tan\beta`, value: (t, p) => `${f((pressure(t, p) - P0) * area * 1e-6 * Math.tan(rodAngle(t)), 0)} N` },
      { name: 'Torsi sesaat', calc: (t, p) => { const b = rodAngle(t) / D2R; return R`${Q(gasForce(t, p), 0)}\cdot ${N(r / 1000, 4)}\cdot\dfrac{\sin(${deg(wrap720(t))} + ${deg(b, 1)})}{\cos ${deg(b, 1)}} = ${N(tq(t, p), 1)}${u('N')}\cdot\text{m}`; }, tex: String.raw`T(\theta) = F_g\, r\,\dfrac{\sin(\theta + \beta)}{\cos\beta}`, value: (t, p) => `${f(torqueAt(t, p), 1)} N·m` },
    ],
  },
  {
    title: '5. Klep & noken as',
    intro: `Noken as diputar rantai keteng dari gir kruk ${CAM_DRIVE.crank}T ke gir noken ${CAM_DRIVE.cam}T (katalog), jadi satu putaran noken = dua putaran kruk.`,
    items: [
      { name: 'Putaran noken as', calc: (_t, p) => R`${N(p.rpm, 0)}\cdot\dfrac{${CAM_DRIVE.crank}}{${CAM_DRIVE.cam}} = ${N((p.rpm * CAM_DRIVE.crank) / CAM_DRIVE.cam, 0)}${u('rpm')}`, tex: String.raw`n_{noken} = n\,\dfrac{z_{kruk}}{z_{noken}} = \dfrac{n}{2}`, value: (_t, p) => `${f((p.rpm * CAM_DRIVE.crank) / CAM_DRIVE.cam, 0)} rpm` },
      { name: 'Saat klep isap buka', calc: (_t, p) => { const e = valveEvents(p); return R`${deg(e.ivc)} - ${deg(p.camDur)} = ${deg(e.ivo)}`; }, tex: String.raw`\theta_{IVO} = \theta_{IVC} - D`, value: (_t, p) => `${f(wrap720(valveEvents(p).ivo) - 360, 0)}° setelah TMA buang` },
      { name: 'Profil angkat (kosinus)', calc: (t, p) => PART_CALC.noken!(t, p)[1], tex: String.raw`L(\varphi) = \dfrac{L_{maks}}{2}\left(1 - \cos\dfrac{2\pi\varphi}{D}\right)`, value: (t, p) => { const lf = lifts(t, p); return `isap ${f(lf.intake, 2)} mm, buang ${f(lf.exhaust, 2)} mm`; } },
      { name: 'Percepatan klep maksimum', calc: (_t, p) => PART_CALC.perKlep!(0, p)[0], tex: String.raw`a_{maks} = \dfrac{L}{2}\left(\dfrac{2\pi}{D}\right)^2 \omega^2`, value: (_t, p) => `${f(summary(p).accMax / 9.81, 0)} g` },
      { name: 'Gaya per yang dibutuhkan', calc: (_t, p) => PART_CALC.perKlep!(0, p)[1], tex: String.raw`F_{per} \ge m_{klep}\, a_{maks}`, value: (_t, p) => `${f(summary(p).forceNeeded, 0)} N (per: ${p.springForce} N)` },
      { name: 'Batas klep melayang', calc: (_t, p) => { const D = p.camDur * D2R; const k = (p.liftMax / 2000) * ((2 * Math.PI) / D) ** 2 * p.valveMass; return R`\dfrac{60}{2\pi}\sqrt{\dfrac{${N(p.springForce, 0)}}{${N(k, 6)}}} = ${N(summary(p).floatRpm, 0)}${u('rpm')}`; }, tex: String.raw`n_{float} = \dfrac{60}{2\pi}\sqrt{\dfrac{F_{per}}{m\,\frac{L}{2}\left(\frac{2\pi}{D}\right)^2}}`, value: (_t, p) => `${f(summary(p).floatRpm, 0)} rpm` },
      { name: 'Overlap klep', calc: (_t, p) => { const e = valveEvents(p); return R`${deg(e.evc)} - ${deg(e.ivo)} = ${deg(e.evc - e.ivo)}`; }, tex: String.raw`\theta_{overlap} = \theta_{EVC} - \theta_{IVO}`, value: (_t, p) => `${f(summary(p).overlap, 0)}°` },
    ],
  },
  {
    title: '6. Aliran isap, karburator & bensin',
    intro: 'Piston yang turun menyedot udara; venturi karburator mempercepat udara sehingga bensin ikut tersedot.',
    items: [
      { name: 'Debit udara rata-rata', calc: (_t, p) => R`0{,}85\cdot\dfrac{${S(Vd * 1e-9)}\cdot ${N(p.rpm, 0)}}{120} = ${S((VE * Vd * 1e-9 * p.rpm) / 120)}${u('m')}^3/\text{s}`, tex: String.raw`Q = \eta_v\,\dfrac{V_d\, n}{120}`, value: (_t, p) => `${f(VE * (Vd * 1e-9 * p.rpm) / 120 * 1000, 2)} L/s (η_v 0,85)` },
      { name: 'Kontinuitas', calc: (t, p) => PART_CALC.karburator!(t, p)[0], tex: String.raw`A_1 v_1 = A_2 v_2` },
      { name: 'Bernoulli', calc: (t, p) => PART_CALC.karburator!(t, p)[1], tex: String.raw`p_1 - p_2 = \tfrac12 \rho\,(v_2^2 - v_1^2)` },
      { name: 'Massa udara', calc: (_t, p) => R`1{,}2\cdot ${S((VE * Vd * 1e-9 * p.rpm) / 120)} = ${N(1.2 * VE * (Vd * 1e-9 * p.rpm) / 120 * 1000, 2)}${u('g/s')}`, tex: String.raw`\dot m_{udara} = \rho\,Q`, value: (_t, p) => `${f(1.2 * VE * (Vd * 1e-9 * p.rpm) / 120 * 1000, 1)} g/s` },
      { name: 'Massa bensin', calc: (t, p) => PART_CALC.karburator!(t, p)[2], tex: String.raw`\dot m_{bensin} = \dfrac{\dot m_{udara}}{AFR},\ AFR \approx 14{,}7`, value: (_t, p) => `${f(((1.2 * VE * (Vd * 1e-9 * p.rpm) / 120) / AFR) * 3600 / 0.74, 1)} L/jam` },
      { name: 'Energi bensin masuk', calc: (_t, p) => { const mf = (1.2 * VE * (Vd * 1e-9 * p.rpm) / 120) / AFR; return R`${S(mf)}\cdot 44\cdot 10^6 = ${N(mf * 44e6, 0)}${u('W')}`; }, tex: String.raw`\dot Q_{in} = \dot m_{bensin}\, H_u,\ H_u \approx 44\ \text{MJ/kg}`, value: (_t, p) => `${f(((1.2 * VE * (Vd * 1e-9 * p.rpm) / 120) / AFR) * 44e6 / 1000, 1)} kW` },
    ],
  },
  {
    title: '7. Pengapian CDI',
    intro: `Derajat Tiger resmi tidak ditemukan; dipakai acuan Honda ATC200: ${PULSER.trail}° langsam sampai ${PULSER.lead}° penuh di ${IGN_RPM.full} rpm.`,
    items: [
      { name: 'Derajat maju', calc: (t, p) => PART_CALC.cdi!(t, p)[1], tex: String.raw`\theta_{maju} = 10^\circ + 20^\circ\cdot\dfrac{n - 1700}{1650}`, value: (_t, p) => `${f(ignAdvance(p.rpm), 1)}° sebelum TMA` },
      { name: 'Waktu percik sebelum TMA', calc: (t, p) => PART_CALC.cdi!(t, p)[3], tex: String.raw`t = \dfrac{\theta_{maju}}{6\,n}`, value: (_t, p) => `${f((ignAdvance(p.rpm) / (6 * p.rpm)) * 1000, 2)} ms` },
      { name: 'Tegangan pulser (induksi Faraday)', calc: (t, p) => PART_CALC.pulser!(t, p)[0], tex: String.raw`e = -N\dfrac{d\Phi}{dt}` },
      { name: 'Energi kapasitor CDI', calc: (t, p) => PART_CALC.cdi!(t, p)[0], tex: String.raw`E = \tfrac12 C U^2`, value: () => '1 µF, 300 V → 45 mJ' },
      { name: 'Koil (trafo)', calc: () => R`U_2 \approx 300\cdot 80 = 24\,000${u('V')}`, tex: String.raw`\dfrac{U_2}{U_1} \approx \dfrac{N_2}{N_1}`, value: () => '300 V × 80 ≈ 24 kV' },
      { name: 'Percikan per detik', calc: (_t, p) => R`\dfrac{${N(p.rpm, 0)}}{60} = ${N(p.rpm / 60)}${u('/s')}`, tex: String.raw`f = \dfrac{n}{60}`, value: (_t, p) => `${f(p.rpm / 60, 0)} /s` },
    ],
  },
  {
    title: '8. Penggerak: primer, transmisi, gir roda',
    intro: `Primer ${PRIMARY.crank}T/${PRIMARY.clutch}T, gigi 2–6 dari katalog E-14, gigi 1 dan gir ${FINAL.front}T/${FINAL.rear}T dari tabel spesifikasi Tiger.`,
    items: [
      { name: 'Rasio primer', calc: () => R`\dfrac{${PRIMARY.clutch}}{${PRIMARY.crank}} = ${N(iPrimary, 3)}`, tex: String.raw`i_p = \dfrac{z_{kopling}}{z_{kruk}}`, value: () => `${PRIMARY.clutch}/${PRIMARY.crank} = ${f(iPrimary, 3)}` },
      ...GEARS.map(([zm, zc], i) => ({
        name: `Gigi ${i + 1}`,
        tex: String.raw`i_{${i + 1}} = \dfrac{${zc}}{${zm}}`,
        calc: (_t: number, p: Params) => R`\dfrac{${zc}}{${zm}} = ${N(zc / zm, 3)} \Rightarrow v = ${N(roadSpeed(p.rpm, i + 1), 1)}${u('km/jam')}`,
        value: (_t: number, p: Params) => `${f(zc / zm, 3)} → ${f(roadSpeed(p.rpm, i + 1), 0)} km/jam`,
      })),
      { name: 'Rasio akhir (gir rantai roda)', calc: () => R`\dfrac{${FINAL.rear}}{${FINAL.front}} = ${N(iFinal, 3)}`, tex: String.raw`i_a = \dfrac{z_{belakang}}{z_{depan}}`, value: () => `${FINAL.rear}/${FINAL.front} = ${f(iFinal, 3)}` },
      { name: 'Rasio total', calc: (_t, p) => { if (!p.gear) return R`\text{netral}`; const [zm, zc] = GEARS[p.gear - 1]; return R`${N(iPrimary, 3)}\cdot\dfrac{${zc}}{${zm}}\cdot ${N(iFinal, 3)} = ${N(iPrimary * (zc / zm) * iFinal, 2)}`; }, tex: String.raw`i_{tot} = i_p\, i_g\, i_a`, value: (_t, p) => (p.gear ? f(iPrimary * (GEARS[p.gear - 1][1] / GEARS[p.gear - 1][0]) * iFinal, 2) : 'netral') },
      {
        name: 'Kecepatan motor', calc: (t, p) => PART_CALC.transmisi!(t, p)[3],
        tex: String.raw`v = \dfrac{n}{i_{tot}}\,\pi D_{roda}\,\dfrac{60}{1000}`,
        value: (_t, p) => `${f(roadSpeed(p.rpm, p.gear), 0)} km/jam (Ø${f(WHEEL_D, 0)} mm)`,
      },
      {
        name: 'Torsi & gaya dorong di roda', calc: (_t, p) => { if (!p.gear) return R`\text{netral}`; const T = summary(p).W / (4 * Math.PI); const [zm, zc] = GEARS[p.gear - 1]; const it = iPrimary * (zc / zm) * iFinal; return R`${N(T, 2)}\cdot ${N(it, 2)}\cdot 0{,}9 = ${N(T * it * 0.9, 0)}${u('N')}\cdot\text{m},\ F = \dfrac{${N(T * it * 0.9, 0)}}{${N(WHEEL_D / 2000, 3)}} = ${N((T * it * 0.9) / (WHEEL_D / 2000), 0)}${u('N')}`; },
        tex: String.raw`T_{roda} = T\, i_{tot}\,\eta_{tr},\quad F = \dfrac{T_{roda}}{r_{roda}}`,
        value: (_t, p) => {
          if (!p.gear) return 'netral';
          const T = summary(p).W / (4 * Math.PI);
          const it = iPrimary * (GEARS[p.gear - 1][1] / GEARS[p.gear - 1][0]) * iFinal;
          const Tw = T * it * 0.9;
          return `${f(Tw, 0)} N·m, ${f(Tw / (WHEEL_D / 2000), 0)} N (η 0,9)`;
        },
      },
    ],
  },
];

/** Rumus tambahan dari panel tiap komponen yang belum masuk kelompok di atas. */
export function partFormulaGroup(): FormulaGroup {
  const seen = new Set(FORMULA_GROUPS.flatMap((g) => g.items.map((i) => i.tex.replace(/\s/g, ''))));
  const items: FormulaItem[] = [];
  for (const id of Object.keys(PART_INFO) as PartId[]) {
    PART_INFO[id].formulas.forEach((tex, idx) => {
      const key = tex.replace(/\s/g, '');
      if (seen.has(key)) return;
      seen.add(key);
      const pc = PART_CALC[id];
      items.push({ name: LABEL_NAMES[id], tex, calc: pc ? (t, p) => pc(t, p)[idx] ?? null : undefined });
    });
  }
  return { title: '9. Rumus per komponen lainnya', intro: 'Rumus dari panel info setiap part (pompa oli, starter, kopling, penegang, dll.).', items };
}
