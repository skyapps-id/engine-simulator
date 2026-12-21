// Penjelasan tiap komponen: apa fungsinya, rumusnya, dan angka saat ini.
import {
  D2R, SPEC, VALVE, CRANK, GEARS, PRIMARY, CAM_DRIVE, FINAL, WHEEL_D, roadSpeed, IGN_RPM, drumAngle, PULSER, ignAdvance, Vc, Vd, area, r, l, pistonFromTdc, pistonVel, rodAngle, volume, lifts,
  pressure, wrap720, machIndex, fillFactor, type Params,
} from './physics';
import type { PartId } from './model';
import { CAM_SPR_R } from './calc';

export interface Live { label: string; value: string }
export interface PartInfo {
  title: string;
  text: string;
  formulas: string[];
  live?: (theta: number, p: Params) => Live[];
}

const f = (n: number, d = 1) => (Math.abs(n) < 0.5 * 10 ** -d ? 0 : n).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Ukuran klep + luas bukaan & kecepatan gas rata-rata (d = diameter kepala, lift = bukaan saat ini, mm). */
const valveSize = (d: number, lift: number, p: Params): Live[] => {
  const cm = (2 * SPEC.stroke * p.rpm) / 60 / 1000; // kecepatan piston rata-rata, m/s
  return [
    { label: 'Diameter kepala / batang', value: `${f(d, 1)} mm / ${f(VALVE.stem, 1)} mm` },
    { label: 'Perbandingan isap : buang', value: `${f(VALVE.intake, 1)} / ${f(VALVE.exhaust, 1)} mm` },
    { label: 'Lift sekarang', value: `${f(lift, 2)} mm` },
    { label: 'Luas tirai π·d·L', value: `${f(Math.PI * d * lift, 0)} mm²` },
    { label: 'Luas kepala π/4·d²', value: `${f((Math.PI / 4) * d * d, 0)} mm²` },
    { label: 'L/d maks', value: `${f(p.liftMax / d, 2)} (ideal ≈ 0,25)` },
    { label: 'Kecepatan gas rata-rata', value: `${f((SPEC.bore / d) ** 2 * cm, 1)} m/s` },
  ];
};

/** Momen inersia 2 bandul piringan baja (kg·m²), massa dari volume × 7850 kg/m³. */
const inertia = () => {
  const Rm = CRANK.webR / 1000, Tm = CRANK.webT / 1000;
  const m1 = Math.PI * Rm * Rm * Tm * 7850;
  return 2 * 0.5 * m1 * Rm * Rm;
};

const gasForce = (theta: number, p: Params) => (pressure(theta, p) - 1e5) * area * 1e-6; // N

export const PART_INFO: Record<PartId, PartInfo> = {
  bak: {
    title: 'Bak mesin (crankcase)',
    text: 'Rumah untuk kruk as, transmisi, dan oli. Bak dibelah kiri-kanan (katalog E-12), ditutup tutup kiri (generator) dan tutup kanan (kopling).',
    formulas: [],
  },
  silinder: {
    title: 'Blok silinder',
    text: 'Tabung tempat piston naik-turun. Sirip-siripnya memperluas permukaan agar panas cepat dibuang ke udara (mesin berpendingin udara). Lorong di sisi kiri dilewati rantai keteng.',
    formulas: ['V_d = \\dfrac{\\pi}{4} B^2 S'],
    live: () => [
      { label: 'Diameter B (resmi)', value: `${f(SPEC.bore)} mm` },
      { label: 'Langkah S (resmi)', value: `${f(SPEC.stroke)} mm` },
      { label: 'Volume langkah', value: `${f(Vd / 1000)} cc` },
    ],
  },
  kepala: {
    title: 'Kepala silinder',
    text: 'Tempat ruang bakar, dudukan klep, busi, dan noken as (SOHC: satu noken as di kepala). Lubang belakang untuk isap, lubang depan untuk buang.',
    formulas: ['CR = \\dfrac{V_d + V_c}{V_c}', 'V_c = \\dfrac{V_d}{CR - 1}'],
    live: () => [
      { label: 'Rasio kompresi (resmi)', value: `${f(SPEC.cr)} : 1` },
      { label: 'Volume ruang bakar V_c', value: `${f(Vc / 1000)} cc` },
    ],
  },
  tutupKepala: {
    title: 'Tutup kepala silinder',
    text: 'Menutup rocker arm dan noken as. Dua tutup segi enam di depan dan belakang dibuka untuk menyetel celah klep (katalog E-1 nomor 9).',
    formulas: [],
  },
  knalpot: {
    title: 'Leher knalpot & aliran buang',
    text: 'Saat klep buang terbuka, gas sisa pembakaran (titik oranye) didorong keluar lewat port buang di depan kepala silinder lalu turun lewat leher knalpot. Awal bukaan paling deras karena tekanan di silinder masih tinggi (blowdown), sisanya didorong piston yang naik. Makin jauh dari klep, gas makin dingin (warna berubah ke abu-abu). Saat klep buang tertutup, aliran berhenti. Pakai mode Tembus pandang untuk melihat alirannya.',
    formulas: [
      '\\rho_{buang} = \\dfrac{p}{R\\,T}',
      'v = \\dfrac{\\dot m_{udara} + \\dot m_{bensin}}{\\rho_{buang}\\,A_{leher}}',
    ],
    live: (t, p) => {
      const open = lifts(t, p).exhaust > 0.05;
      const q = (Vd * 1e-9 * p.rpm) / 120 * 0.85; // m³/s udara masuk
      const mAir = 1.2 * q;
      const mTot = mAir * (1 + 1 / 14.7);
      const T = 900; // K, suhu gas di leher knalpot (perkiraan)
      const rho = 101325 / (287 * T);
      const aH = Math.PI * 0.013 * 0.013; // leher Ø26 mm
      return [
        { label: 'Klep buang', value: open ? 'terbuka, gas mengalir' : 'tertutup, aliran berhenti' },
        { label: 'Tekanan silinder sekarang', value: `${f(pressure(t, p) / 1e5)} bar` },
        { label: 'Kecepatan gas rata-rata di leher', value: `${f(mTot / (rho * aH), 0)} m/s` },
        { label: 'Suhu gas (perkiraan)', value: `${T - 273} °C` },
      ];
    },
  },
  karburator: {
    title: 'Karburator Keihin PE28 & aliran isap',
    text: 'Karbu Keihin PE28 (bentuk mengikuti foto resmi Keihin): venturi Ø28 mm (lebih besar dari karbu standar Tiger), menara skep bulat dengan tutup ulir dan karet kabel gas, choke plunger berkenop jamur, kenop stelan langsam bergerigi, nipel bensin kuningan, sekrup udara di bawah corong, dan mangkuk pelampung bulat. Saat klep isap terbuka, piston turun dan menyedot udara (titik biru) lewat selang karet. Di venturi saluran menyempit, jadi udara makin cepat dan tekanannya turun. Tekanan rendah ini menyedot bensin (titik oranye) dari mangkuk pelampung lewat main jet dan nozzle. Udara dan bensin bercampur (titik hijau kekuningan) lalu masuk lewat insulator ke port isap. Saat klep isap tertutup, aliran berhenti. Pakai mode Tembus pandang untuk melihat alirannya.',
    formulas: [
      'A_1 v_1 = A_2 v_2',
      'p_1 - p_2 = \\tfrac12 \\rho \\left(v_2^2 - v_1^2\\right)',
      '\\dot m_{bensin} = \\dfrac{\\dot m_{udara}}{AFR},\\quad AFR \\approx 14{,}7',
    ],
    live: (t, p) => {
      const D_V = 28; // diameter venturi PE28, mm
      const aV = (Math.PI / 4) * D_V * D_V;
      const VE = 0.85;
      const q = (Vd * 1e-9 * p.rpm) / 120 * VE; // m³/s rata-rata
      const vMean = q / (aV * 1e-6);
      const vp = Math.max(0, pistonVel(t, p.rpm));
      const open = lifts(t, p).intake > 0.05;
      const vNow = open ? vp * (area / aV) : 0;
      const mAir = 1.2 * q; // kg/s
      const fuelLph = ((mAir / 14.7) * 3600) / 0.74; // liter/jam (ρ bensin 0,74 kg/L)
      return [
        { label: 'Klep isap', value: open ? 'terbuka, udara mengalir' : 'tertutup, aliran berhenti' },
        { label: 'Kecepatan di venturi sekarang (ideal)', value: `${f(vNow, 0)} m/s` },
        { label: 'Kecepatan rata-rata di venturi', value: `${f(vMean, 0)} m/s` },
        { label: 'Beda tekanan venturi (rata-rata)', value: `${f(0.5 * 1.2 * vMean * vMean, 0)} Pa` },
        { label: 'Konsumsi bensin gas penuh', value: `${f(fuelLph, 1)} L/jam` },
      ];
    },
  },
  piston: {
    title: 'Piston',
    text: 'Didorong gas yang terbakar, lalu meneruskan gaya ke stang. Posisinya ditentukan sudut kruk θ.',
    formulas: [
      'x(\\theta) = r\\cos\\theta + \\sqrt{l^2 - r^2\\sin^2\\theta}',
      'v = \\dfrac{dx}{dt} = \\dfrac{dx}{d\\theta}\\,\\omega',
      '\\bar v = \\dfrac{2\\,S\\,n}{60}',
    ],
    live: (t, p) => [
      { label: 'Jarak dari TMA', value: `${f(pistonFromTdc(t))} mm` },
      { label: 'Kecepatan piston', value: `${f(pistonVel(t, p.rpm))} m/s` },
      { label: 'Kecepatan rata-rata', value: `${f((2 * SPEC.stroke * p.rpm) / 60000)} m/s` },
      { label: 'Gaya gas di piston', value: `${f(gasForce(t, p), 0)} N` },
    ],
  },
  stang: {
    title: 'Stang piston',
    text: 'Menghubungkan piston dan kruk as. Panjang Tiger 105,5 mm sumbu ke sumbu, pen piston Ø15 mm, pen kruk Ø30 mm dengan bearing jarum di mata besar. Profilnya I-beam supaya kaku tapi ringan. Stang yang miring membuat piston menekan dinding silinder ke samping.',
    formulas: ['\\sin\\varphi = \\dfrac{r\\sin\\theta}{l}', 'F_{samping} = F_{gas}\\tan\\varphi'],
    live: (t, p) => [
      { label: 'Panjang l', value: `${f(l, 1)} mm` },
      { label: 'Rasio l / S', value: f(l / SPEC.stroke, 2) },
      { label: 'Sudut stang φ', value: `${f(rodAngle(t) / D2R)}°` },
      { label: 'Gaya samping', value: `${f(gasForce(t, p) * Math.tan(rodAngle(t)), 0)} N` },
    ],
  },
  kruk: {
    title: 'Kruk as',
    text: 'Mengubah gerak naik-turun menjadi putaran. Rakitan kruk as Tiger Revolution (13000-KCN-D10) beratnya sekitar 4 kg: 2 bandul piringan bulat yang tebal, pen kruk Ø30 mm, as kiri tirus untuk rotor magnet, as kanan bergerigi untuk gigi primer. Ceruk setengah bulan di sisi pen kruk membuat sisi seberangnya lebih berat, jadi bandul ikut menyeimbangkan piston dan stang. Ukuran bandul (Ø110 × 20 mm) perkiraan dari foto, dan cocok dengan bobot 4 kg.',
    formulas: [
      '\\omega = \\dfrac{2\\pi n}{60}',
      'T = F_{gas}\\, r\\, \\dfrac{\\sin(\\theta + \\varphi)}{\\cos\\varphi}',
      'I \\approx 2\\cdot\\tfrac{1}{2} m_{bandul} R^2',
      'E_k = \\tfrac{1}{2} I \\omega^2',
    ],
    live: (t, p) => {
      const phi = rodAngle(t);
      const T = (gasForce(t, p) * (r / 1000) * Math.sin(t * D2R + phi)) / Math.cos(phi);
      return [
        { label: 'Sudut kruk θ', value: `${f(wrap720(t), 0)}°` },
        { label: 'ω', value: `${f((2 * Math.PI * p.rpm) / 60, 0)} rad/s` },
        { label: 'Torsi sesaat dari gas', value: `${f(T)} Nm` },
        { label: 'Bobot rakitan', value: `${f(CRANK.mass, 1)} kg` },
        { label: 'Bandul Ø × tebal', value: `${CRANK.webR * 2} × ${CRANK.webT} mm` },
        { label: 'Momen inersia I', value: `${f(inertia() * 1e4, 1)} kg·cm²` },
        { label: 'Energi putar E_k', value: `${f(0.5 * inertia() * ((2 * Math.PI * p.rpm) / 60) ** 2, 0)} J` },
      ];
    },
  },
  generator: {
    title: 'Rotor magnet (flywheel)',
    text: 'Rotor berbentuk mangkuk di ujung kiri kruk as, di dinding dalamnya menempel 6 magnet permanen (merah = kutub U, biru = kutub S). Rotor berputar mengelilingi spul yang diam, dan perubahan medan magnetnya menghasilkan listrik untuk aki, lampu, dan pengapian. Massanya juga jadi roda gila yang menghaluskan putaran mesin. Di kulit rotor ada tanda TMA (titik mati atas), TMB (titik mati bawah), dan F (saat pengapian langsam, 10° sebelum TMA). Saat setel klep, putar kruk sampai tanda TMA lurus dengan penunjuk di lubang intip tutup magnet pada langkah kompresi.',
    formulas: ['\\varepsilon = -N\\dfrac{d\\Phi}{dt}', 's_{tanda} = r_{rotor}\\,\\theta_{rad}'],
    live: (t) => {
      const a = ((t % 360) + 360) % 360;
      const toTMA = a === 0 ? 0 : 360 - a;
      return [
        { label: 'Sudut kruk', value: `${f(a, 0)}°` },
        { label: 'Menuju TMA', value: `${f(toTMA, 0)}° lagi` },
        { label: 'Jarak busur tanda ke penunjuk', value: `${f(48.7 * toTMA * Math.PI / 180, 1)} mm` },
        { label: 'Di bawah penunjuk', value: a < 3 || a > 357 ? 'TMA' : Math.abs(a - 180) < 3 ? 'TMB' : Math.abs(a - 350) < 3 ? 'F (pengapian)' : '—' },
      ];
    },
  },
  noken: {
    title: 'Noken as',
    text: 'Berputar setengah kecepatan kruk as (digerakkan rantai keteng). Tonjolan nok mendorong rocker arm, lalu rocker menekan klep.',
    formulas: [
      'n_{noken} = \\dfrac{n}{2}',
      'L(\\phi) = \\dfrac{L_{maks}}{2}\\left(1 - \\cos\\dfrac{2\\pi\\phi}{D}\\right)',
      'C_i = 0{,}35\\cdot\\min\\left(1, \\dfrac{L/d}{0{,}25}\\right)\\cdot\\dfrac{D}{240^\\circ}',
      'Z = \\left(\\dfrac{B}{d_{isap}}\\right)^2 \\dfrac{c_m}{C_i\\,a}\\quad(Z > 0{,}5 \\Rightarrow \\text{pengisian turun})',
    ],
    live: (t, p) => {
      const lf = lifts(t, p);
      return [
        { label: 'Sudut noken (θ/2)', value: `${f(wrap720(t) / 2, 0)}°` },
        { label: 'Nok sedang menekan', value: lf.intake > 0.05 ? 'klep isap' : lf.exhaust > 0.05 ? 'klep buang' : 'tidak ada (lingkar dasar)' },
        { label: 'Mach index Z', value: f(machIndex(p), 3) },
        { label: 'Pengisian silinder', value: `${f(fillFactor(p) * 100, 0)} %` },
        { label: 'Putaran noken as', value: `${f(p.rpm / 2, 0)} RPM` },
        { label: 'Durasi D (perkiraan)', value: `${p.camDur}°` },
        { label: 'Lift isap', value: `${f(lf.intake, 2)} mm` },
        { label: 'Lift buang', value: `${f(lf.exhaust, 2)} mm` },
      ];
    },
  },
  rocker: {
    title: 'Rocker arm',
    text: 'Tuas dengan poros di tengah. Satu ujung ditekan nok, ujung lain menekan batang klep lewat sekrup penyetel celah klep.',
    formulas: ['\\dfrac{L_{klep}}{L_{nok}} = \\dfrac{a_{klep}}{a_{nok}}'],
  },
  klepIsap: {
    title: 'Klep isap',
    text: 'Kepala klep Ø31,5 mm, batang Ø5,5 mm. Membuka saat langkah isap agar campuran bahan bakar masuk. Menutup setelah TMB, dan saat itulah kompresi sebenarnya dimulai. Klep isap dibuat lebih besar dari klep buang karena yang mendorong campuran masuk hanya tekanan udara luar, sedangkan gas buang didorong keluar oleh piston dan tekanan sisa pembakaran.',
    formulas: [
      'A_{tirai} = \\pi\\,d\\,L \\qquad A_{kepala} = \\dfrac{\\pi}{4}d^2',
      'v_{gas} \\approx \\left(\\dfrac{B}{d}\\right)^{2} c_m',
      'CR_{dinamis} = \\dfrac{V(\\theta_{IVC})}{V_c}',
    ],
    live: (t, p) => [
      ...valveSize(VALVE.intake, lifts(t, p).intake, p),
      { label: 'Menutup', value: `${p.ivcAbdc}° setelah TMB` },
      { label: 'Kompresi dinamis', value: `${f(volume(540 + p.ivcAbdc) / Vc, 2)} : 1` },
    ],
  },
  klepBuang: {
    title: 'Klep buang',
    text: 'Kepala klep Ø27 mm, batang Ø5,5 mm. Membuka sebelum TMB di akhir langkah usaha agar tekanan sisa keluar, lalu menutup sedikit setelah TMA. Klep buang paling panas (bisa di atas 700 °C) karena dilewati gas buang.',
    formulas: [
      'A_{tirai} = \\pi\\,d\\,L \\qquad A_{kepala} = \\dfrac{\\pi}{4}d^2',
      'v_{gas} \\approx \\left(\\dfrac{B}{d}\\right)^{2} c_m',
      '\\text{overlap} = \\theta_{EVC} - \\theta_{IVO}',
    ],
    live: (t, p) => [
      ...valveSize(VALVE.exhaust, lifts(t, p).exhaust, p),
      { label: 'Membuka', value: `${p.evoBbdc}° sebelum TMB` },
    ],
  },
  perKlep: {
    title: 'Per klep (ganda)',
    text: 'Per luar dan per dalam menarik klep kembali menutup. Kalau RPM terlalu tinggi, per tidak sanggup mengejar nok dan klep melayang.',
    formulas: [
      'a_{maks} = \\dfrac{L_{maks}}{2}\\left(\\dfrac{2\\pi}{D}\\right)^2\\omega^2',
      'F_{per} \\ge m\\,a_{maks}',
    ],
    live: (_t, p) => {
      const omega = (2 * Math.PI * p.rpm) / 60;
      const a = (p.liftMax / 2000) * Math.pow((2 * Math.PI) / (p.camDur * D2R), 2) * omega * omega;
      const need = a * p.valveMass;
      const k = (p.liftMax / 2000) * Math.pow((2 * Math.PI) / (p.camDur * D2R), 2) * p.valveMass;
      const nFloat = (Math.sqrt(p.springForce / k) * 60) / (2 * Math.PI);
      return [
        { label: 'Percepatan maks klep', value: `${f(a, 0)} m/s²` },
        { label: 'Gaya yang dibutuhkan', value: `${f(need, 0)} N` },
        { label: 'Gaya per (perkiraan)', value: `${f(p.springForce, 0)} N` },
        { label: 'Klep melayang mulai', value: `${f(nFloat, 0)} RPM` },
      ];
    },
  },
  rantai: {
    title: 'Rantai keteng',
    text: 'Memutar noken as dari kruk as. Gir noken as (34T) punya gigi dua kali gir kruk (17T), jadi noken as berputar setengahnya.',
    formulas: ['\\dfrac{n_{noken}}{n_{kruk}} = \\dfrac{z_{kruk}}{z_{noken}} = \\dfrac{17}{34} = \\dfrac{1}{2}'],
  },
  girKeteng: {
    title: 'Gir keteng (gir timing) 17T & 34T',
    text: 'Sepasang gir timing. Gir kecil 17T di as kiri kruk as (di antara bandul dan magnet) menarik rantai keteng 25H (jarak bagi 6,35 mm), lalu rantai memutar gir besar 34T di noken as. Perbandingan 17:34 membuat noken as berputar setengah putaran kruk, jadi tiap klep membuka sekali tiap 2 putaran kruk. Kalau giginya aus atau rantainya molor, timing klep bergeser dan mesin berisik "kletek-kletek".',
    formulas: [
      'r = \\dfrac{p}{2\\sin(180^\\circ/z)}',
      'v_{rantai} = \\dfrac{z\\,p\\,n}{60}',
      'n_{noken} = n\\,\\dfrac{z_{kruk}}{z_{noken}}',
    ],
    live: (_t, p) => {
      const pitch = 6.35, z = CAM_DRIVE.crank;
      const rr = pitch / (2 * Math.sin(Math.PI / z));
      return [
        { label: 'Jumlah gigi kruk / noken', value: `${z}T / ${CAM_DRIVE.cam}T` },
        { label: 'Jari-jari jarak bagi', value: `${f(rr, 1)} mm` },
        { label: 'Kecepatan rantai', value: `${f((z * pitch * p.rpm) / 60 / 1000, 2)} m/s` },
        { label: 'Putaran noken as', value: `${f((p.rpm * z) / CAM_DRIVE.cam, 0)} RPM` },
      ];
    },
  },
  bearing: {
    title: 'Bearing bola (laher)',
    text: 'Menopang poros yang berputar supaya gesekannya kecil. Kruk as memakai 2 bearing 6305 (Ø62 × Ø25 × 17 mm) di kiri dan kanan. As utama dan as counter transmisi masing-masing ditopang 2 bearing (6204 dan 6205). Ukuran bearing transmisi masih perkiraan. Umurnya dihitung dengan rumus L10, yaitu jumlah putaran sampai 10% bearing mulai rusak.',
    formulas: [
      'L_{10} = \\left(\\dfrac{C}{P}\\right)^{3} \\times 10^{6}\\ \\text{putaran}',
      'L_{10h} = \\dfrac{10^{6}}{60\\,n}\\left(\\dfrac{C}{P}\\right)^{3}',
    ],
    live: (_t, p) => {
      const C = 22.5; // kN, beban dinamis 6305 (katalog bearing umum)
      const P = 2.5; // kN, beban rata-rata perkiraan pada bearing kruk
      const L10 = (C / P) ** 3; // juta putaran
      return [
        { label: 'C (6305)', value: `${f(C, 1)} kN` },
        { label: 'P rata-rata (perkiraan)', value: `${f(P, 1)} kN` },
        { label: 'L10', value: `${f(L10, 0)} juta putaran` },
        { label: 'L10h pada putaran ini', value: `${f((L10 * 1e6) / (60 * p.rpm), 0)} jam` },
      ];
    },
  },
  gas: {
    title: 'Ruang bakar dan gas',
    text: 'Warna gas mengikuti langkah: biru isap, kuning kompresi, oranye pembakaran, abu-abu buang. Tekanan dihitung dengan model politropik sederhana.',
    formulas: [
      'V(\\theta) = V_c + \\dfrac{\\pi}{4}B^2\\,x_{TMA}(\\theta)',
      'p\\,V^{n} = \\text{konstan}',
      'W = \\oint p\\,dV \\qquad P = \\dfrac{W\\,n}{120}',
    ],
    live: (t, p) => [
      { label: 'Volume', value: `${f(volume(t) / 1000)} cc` },
      { label: 'Tekanan', value: `${f(pressure(t, p) / 1e5)} bar` },
    ],
  },
  busi: {
    title: 'Busi',
    text: 'Tegangan tinggi dari koil meloncat di celah elektroda busi dan menyalakan campuran. Pengapian terjadi sebelum TMA (lihat CDI) karena api butuh waktu untuk merambat. Busi juga memercik di TMA buang (percikan terbuang) karena CDI menyala setiap putaran kruk. Di hitungan tekanan, pembakaran tetap dianggap seketika di TMA.',
    formulas: [
      'U_{loncat} \\approx 3\\,\\text{kV} + 3\\,\\text{kV/mm}\\cdot g \\cdot \\dfrac{p}{1\\,\\text{bar}}',
      'f_{percik} = \\dfrac{n}{60}',
    ],
    live: (t, p) => {
      const pc = pressure(360 - ignAdvance(p.rpm), p) / 1e5;
      return [
        { label: 'Celah busi', value: '0,7 mm' },
        { label: 'Tekanan saat memercik', value: `${f(pc)} bar` },
        { label: 'Tegangan loncat (perkiraan)', value: `${f(3 + 3 * 0.7 * pc, 0)} kV` },
        { label: 'Percikan per detik', value: f(p.rpm / 60, 0) },
      ];
    },
  },
  spul: {
    title: 'Spul / stator',
    text: 'Bagian generator yang DIAM, dibaut ke tutup magnet dan dikelilingi rotor magnet. Inti besi berlapis bercabang 12 kutub, tiap kutub dililit kawat tembaga. 11 lilitan untuk pengisian (lampu dan aki, lewat kiprok/regulator), 1 lilitan eksiter (warna lebih gelap) berkawat halus dengan lilitan banyak untuk mengisi kapasitor CDI. Setiap magnet rotor lewat, fluks di kutub berbalik arah, jadi keluarannya listrik bolak-balik (AC). Jumlah kutub dan kutub per lilitan di sini perkiraan.',
    formulas: [
      'e = -N\\,\\dfrac{d\\Phi}{dt}',
      'f = \\dfrac{p}{2}\\cdot\\dfrac{n}{60}',
      'V_{puncak} \\propto N\\,\\Phi_{maks}\\,\\omega',
    ],
    live: (_t, p) => {
      const poles = 6; // magnet rotor
      const fHz = (poles / 2) * (p.rpm / 60);
      const omega = (2 * Math.PI * p.rpm) / 60;
      return [
        { label: 'Frekuensi AC', value: `${f(fHz, 0)} Hz` },
        { label: 'Kecepatan sudut ω', value: `${f(omega, 0)} rad/s` },
        { label: 'Eksiter, puncak (perkiraan)', value: `${f(Math.min(400, (100 * p.rpm) / 1400), 0)} V` },
        { label: 'Pengisian sesudah kiprok', value: '≈ 14 V DC' },
      ];
    },
  },
  pulser: {
    title: 'Pulser / ignition pulse generator (E-9 no. 2)',
    text: 'Kumparan dengan inti magnet di dekat rotor magnet. Pada Tiger pulser terpasang di depan titik mati (TMA) rotor, di sisi depan-atas magnet. Saat tonjolan pemicu di kulit rotor lewat, fluks magnet di inti berubah cepat dan pulser mengeluarkan pulsa tegangan kecil ke CDI: positif di tepi depan tonjolan (30° sebelum TMA), negatif di tepi belakang (10° sebelum TMA). Derajat Tiger resmi tidak ditemukan; dipakai acuan Honda ATC200 (10° langsam, 30° penuh di 3350 rpm). Pulsa inilah "jam" pengapian.',
    formulas: [
      'e = -N\\,\\dfrac{d\\Phi}{dt} = -N\\,\\dfrac{d\\Phi}{d\\theta}\\,\\omega',
      '\\omega = \\dfrac{2\\pi n}{60}',
    ],
    live: (t, p) => {
      const t360 = ((t % 360) + 360) % 360;
      const onBump = t360 >= 360 - PULSER.lead && t360 <= 360 - PULSER.trail;
      return [
        { label: 'Tonjolan pemicu', value: onBump ? 'sedang lewat pulser' : 'jauh dari pulser' },
        { label: 'Tepi depan / belakang', value: `${PULSER.lead}° / ${PULSER.trail}° sebelum TMA` },
        { label: 'Tegangan puncak (perkiraan)', value: `${f(0.7 * p.rpm / 1000, 1)} V` },
        { label: 'Jarak antar pulsa', value: `${f(60000 / p.rpm, 1)} ms` },
      ];
    },
  },
  cdi: {
    title: 'CDI unit (F-30, 30410-KCJ-660)',
    text: 'Capacitor Discharge Ignition. Spul pengisi di generator mengisi kapasitor sampai ratusan volt. Saat pulsa pulser datang, CDI menghitung derajat maju sesuai RPM, menunggu sebentar, lalu menyalakan saklar SCR sehingga kapasitor membuang muatannya ke kumparan primer koil. Di animasi: kotak CDI menyala redup saat menunggu dan terang saat melepas muatan.',
    formulas: [
      'E = \\tfrac12 C U^2',
      '\\theta_{maju} = 10^\\circ + 20^\\circ\\cdot\\dfrac{n - 1700}{1650}\\quad(10^\\circ\\ldots30^\\circ)',
      '\\Delta t_{tunda} = \\dfrac{30^\\circ - \\theta_{maju}}{6\\,n}',
      't_{sebelum\\,TMA} = \\dfrac{\\theta_{maju}}{6\\,n}',
    ],
    live: (_t, p) => {
      const adv = ignAdvance(p.rpm);
      return [
        { label: `Derajat maju (acuan ATC200, penuh di ${IGN_RPM.full} rpm)`, value: `${f(adv, 1)}° sebelum TMA` },
        { label: 'Tunda sesudah pulsa', value: `${f(((PULSER.lead - adv) / (6 * p.rpm)) * 1000, 2)} ms` },
        { label: 'Waktu percik sebelum TMA', value: `${f((adv / (6 * p.rpm)) * 1000, 2)} ms` },
        { label: 'Energi kapasitor (1 µF, 300 V)', value: `${f(0.5 * 1e-6 * 300 * 300 * 1000, 0)} mJ` },
      ];
    },
  },
  koil: {
    title: 'Koil pengapian (30500-KCJ-661)',
    text: 'Trafo penaik tegangan. Muatan CDI masuk ke kumparan primer (sedikit lilitan) dan menimbulkan tegangan sangat tinggi di kumparan sekunder (ribuan lilitan) yang dialirkan lewat kabel busi ke busi.',
    formulas: [
      '\\dfrac{U_2}{U_1} \\approx \\dfrac{N_2}{N_1}',
      'U_1 = 300\\,\\text{V},\\ \\dfrac{N_2}{N_1} \\approx 80 \\Rightarrow U_2 \\approx 24\\,\\text{kV}',
    ],
    live: (_t, p) => [
      { label: 'Tegangan primer (perkiraan)', value: '300 V' },
      { label: 'Tegangan sekunder maks (perkiraan)', value: '24 kV' },
      { label: 'Nyala per menit', value: f(p.rpm, 0) },
    ],
  },
  transmisi: {
    title: 'Transmisi 6 percepatan (E-14)',
    text: 'Enam pasang gigi as utama dan as counter, jumlah giginya dari daftar part katalog E-14 (LOW, SECOND, THIRD, FOURTH, FIFTH, TOP). Pola oper 1-N-2-3-4-5-6. Pasangan yang terkunci berwarna emas. Di netral tidak ada gigi yang terkunci ke as counter, jadi as counter dan gir depan diam. Gigi 1 (11T/28T), rumah kopling 68T dan gir 13T/43T dari tabel spesifikasi Tiger di internet karena tidak tertulis di katalog.',
    formulas: [
      'i_{gigi} = \\dfrac{z_{counter}}{z_{utama}}',
      'i_{total} = \\dfrac{z_{kopling}}{z_{primer}} \\cdot i_{gigi}',
      'n_{gir\\,depan} = \\dfrac{n}{i_{total}}',
      'v = \\dfrac{n}{i_{primer}\\, i_{gigi}\\, i_{akhir}} \\cdot \\pi D_{roda} \\cdot \\dfrac{60}{1000}',
    ],
    live: (_t, p) => {
      const iP = PRIMARY.clutch / PRIMARY.crank;
      if (p.gear === 0) {
        return [
          { label: 'Gigi', value: 'N (netral)' },
          { label: 'Rasio primer', value: f(iP, 2) },
          { label: 'Putaran as utama', value: `${f(p.rpm / iP, 0)} RPM` },
          { label: 'Putaran gir depan', value: '0 RPM' },
        ];
      }
      const [zm, zc] = GEARS[p.gear - 1];
      const iTot = iP * (zc / zm);
      return [
        { label: 'Gigi', value: `${p.gear} (${zm}T / ${zc}T)` },
        { label: 'Rasio gigi', value: f(zc / zm, 3) },
        { label: 'Rasio total', value: f(iTot, 2) },
        { label: 'Putaran gir depan', value: `${f(p.rpm / iTot, 0)} RPM` },
        { label: `Gir ${FINAL.front}T/${FINAL.rear}T, rasio akhir`, value: f(FINAL.rear / FINAL.front, 2) },
        { label: `Kecepatan motor (ban Ø${f(WHEEL_D, 0)} mm)`, value: `${f(roadSpeed(p.rpm, p.gear), 0)} km/jam` },
      ];
    },
  },
  kopling: {
    title: 'Kopling',
    text: 'Gigi besar kopling digerakkan gigi primer di kruk as. Plat-plat kopling menyambung atau memutus tenaga ke transmisi.',
    formulas: ['i_{primer} = \\dfrac{z_{kopling}}{z_{primer}}'],
    live: () => [{ label: `Rasio primer (${PRIMARY.crank}T / ${PRIMARY.clutch}T)`, value: f(PRIMARY.clutch / PRIMARY.crank, 3) }],
  },
  penegang: {
    title: 'Penegang rantai keteng (E-3)',
    text: 'Sepatu penegang di jalur belakang ditekan lifter (baut di dinding belakang silinder) supaya rantai keteng tetap kencang. Pemandu di jalur depan menjaga rantai tidak bergetar. Kalau rantai kendor, timing klep bergeser dan mesin berisik.',
    formulas: ['\\Delta\\theta_{noken} \\approx \\dfrac{\\Delta s}{r_{gir\\,noken}}'],
    live: () => [{ label: 'Kendor 1 mm menggeser noken (perkiraan)', value: `${f(1 / CAM_SPR_R / D2R, 2)}°` }],
  },
  pompaOli: {
    title: 'Pompa oli (E-7)',
    text: 'Pompa rotor di sisi kanan bawah, digerakkan gigi kecil di kruk as. Oli dihisap dari dasar bak lewat saringan, lalu didorong ke kruk as, noken as, dan rocker.',
    formulas: ['n_{pompa} = n\\,\\dfrac{z_{kruk}}{z_{pompa}}'],
    live: (_t, p) => [{ label: 'Putaran pompa (perkiraan)', value: `${f(p.rpm * 14 / 26, 0)} rpm` }],
  },
  starter: {
    title: 'Motor & gigi starter (E-9, E-10, E-11)',
    text: 'Saat tombol starter ditekan, pinion motor memutar gigi perantara, lalu gigi starter di kruk as. Kopling satu arah (E-9) melepas gigi starter begitu mesin hidup, jadi di animasi gigi ini diam.',
    formulas: ['i_{starter} = \\dfrac{z_{perantara\\,besar}}{z_{pinion}} \\cdot \\dfrac{z_{starter}}{z_{perantara\\,kecil}}'],
    live: () => [{ label: 'Rasio reduksi (perkiraan)', value: f((56 / 9) * (62 / 20), 1) }],
  },
  operGigi: {
    title: 'Drum & garpu oper gigi (E-15)',
    text: 'Pedal oper memutar drum. Alur di drum menggeser 3 garpu, dan garpu menggeser gigi di as utama dan as counter sehingga pasangan gigi yang terkunci berganti. Netral ada di setengah langkah antara gigi 1 dan 2 (pola 1-N-2-3-4-5-6).',
    formulas: ['\\phi_{drum} = (g - 1) \\cdot 60^\\circ,\\quad \\phi_N = 30^\\circ'],
    live: (_t, p) => [
      { label: 'Gigi', value: p.gear === 0 ? 'N' : `${p.gear}` },
      { label: 'Sudut drum', value: `${drumAngle(p.gear)}°` },
    ],
  },
  kickStarter: {
    title: 'As kick starter (E-16)',
    text: 'Saat pedal kick diinjak, as ini berputar dan gigi ratchet-nya mengunci ke gigi transmisi untuk memutar mesin. Per pengembali menarik pedal kembali ke atas.',
    formulas: ['T = F \\cdot L_{pedal}'],
    live: () => [{ label: 'Torsi dari 400 N × 0,15 m', value: `${f(400 * 0.15, 0)} N·m` }],
  },
};
