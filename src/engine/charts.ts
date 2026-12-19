// Grafik 2D: lift klep + posisi piston terhadap sudut kruk, dan diagram p–V.
import { lifts, pistonFromTdc, pressure, volume, SPEC, STROKES, wrap720, type Params } from './physics';

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function setup(canvas: HTMLCanvasElement) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

interface Cache { key: string; theta: number[]; li: number[]; le: number[]; x: number[]; v: number[]; pr: number[] }
let cache: Cache | null = null;

function data(p: Params) {
  const key = JSON.stringify([p.camDur, p.ivcAbdc, p.evoBbdc, p.liftMax, p.pressureRise, p.polyN]);
  if (cache?.key === key) return cache;
  const c: Cache = { key, theta: [], li: [], le: [], x: [], v: [], pr: [] };
  for (let t = 0; t <= 720; t += 2) {
    const lf = lifts(t, p);
    c.theta.push(t);
    c.li.push(lf.intake);
    c.le.push(lf.exhaust);
    c.x.push(pistonFromTdc(t));
    c.v.push(volume(t) / 1000);
    c.pr.push(pressure(t, p) / 1e5);
  }
  cache = c;
  return c;
}

export function drawLift(canvas: HTMLCanvasElement, p: Params, theta: number) {
  const { ctx, w, h } = setup(canvas);
  const d = data(p);
  const pad = { l: 30, r: 8, t: 10, b: 20 };
  const X = (t: number) => pad.l + (t / 720) * (w - pad.l - pad.r);
  const yMax = Math.max(10, p.liftMax * 1.15);
  const Y = (v: number) => h - pad.b - (v / yMax) * (h - pad.t - pad.b);

  // pita langkah
  STROKES.forEach((s, i) => {
    ctx.fillStyle = s.color + '14';
    ctx.fillRect(X(i * 180), pad.t, X(180) - X(0), h - pad.t - pad.b);
    ctx.fillStyle = css('--muted');
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.name, X(i * 180 + 90), h - 6);
  });
  ctx.strokeStyle = css('--grid');
  ctx.lineWidth = 1;
  ctx.fillStyle = css('--muted');
  ctx.textAlign = 'right';
  for (let v = 0; v <= yMax; v += 2) {
    ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke();
    ctx.fillText(String(v), pad.l - 4, Y(v) + 3);
  }

  const line = (vals: number[], color: string, scale = 1, dash: number[] = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    vals.forEach((v, i) => { const x = X(d.theta[i]), y = Y(v * scale); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    ctx.setLineDash([]);
  };
  // posisi piston (diskalakan ke tinggi grafik) sebagai garis putus-putus
  line(d.x, css('--piston'), (yMax * 0.9) / SPEC.stroke, [4, 4]);
  line(d.li, css('--intake'));
  line(d.le, css('--exhaust'));

  const tx = X(wrap720(theta));
  ctx.strokeStyle = css('--text');
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(tx, pad.t); ctx.lineTo(tx, h - pad.b); ctx.stroke();
  const lf = lifts(theta, p);
  for (const [v, c] of [[lf.intake, '--intake'], [lf.exhaust, '--exhaust']] as const) {
    ctx.fillStyle = css(c);
    ctx.beginPath(); ctx.arc(tx, Y(v), 4, 0, Math.PI * 2); ctx.fill();
  }
}

export function drawPV(canvas: HTMLCanvasElement, p: Params, theta: number) {
  const { ctx, w, h } = setup(canvas);
  const d = data(p);
  const pad = { l: 34, r: 8, t: 10, b: 22 };
  const vMax = Math.max(...d.v) * 1.05;
  const pMax = Math.max(...d.pr) * 1.08;
  const X = (v: number) => pad.l + (v / vMax) * (w - pad.l - pad.r);
  const Y = (pr: number) => h - pad.b - (pr / pMax) * (h - pad.t - pad.b);

  ctx.strokeStyle = css('--grid');
  ctx.fillStyle = css('--muted');
  ctx.font = '10px system-ui, sans-serif';
  ctx.lineWidth = 1;
  const pStep = pMax > 60 ? 20 : 10;
  ctx.textAlign = 'right';
  for (let v = 0; v <= pMax; v += pStep) {
    ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke();
    ctx.fillText(String(v), pad.l - 4, Y(v) + 3);
  }
  ctx.textAlign = 'center';
  for (let v = 0; v <= vMax; v += 50) ctx.fillText(String(v), X(v), h - 8);
  ctx.textAlign = 'left';
  ctx.fillText('bar', 2, pad.t + 4);
  ctx.textAlign = 'right';
  ctx.fillText('cc', w - pad.r, h - 8);

  // garis per langkah dengan warnanya sendiri
  for (let i = 1; i < d.theta.length; i++) {
    const s = Math.floor(Math.min(d.theta[i - 1], 719.9) / 180);
    ctx.strokeStyle = STROKES[s].color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X(d.v[i - 1]), Y(d.pr[i - 1]));
    ctx.lineTo(X(d.v[i]), Y(d.pr[i]));
    ctx.stroke();
  }
  ctx.fillStyle = css('--text');
  ctx.beginPath();
  ctx.arc(X(volume(theta) / 1000), Y(pressure(theta, p) / 1e5), 4.5, 0, Math.PI * 2);
  ctx.fill();
}
