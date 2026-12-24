'use client';

import { useEffect, useState } from 'react';
import g from './garland.module.css';

/**
 * A festive garland across the top of the big screen: fir swags with fairy lights,
 * a bauble under each swag and a bow at each hanging point. Drawn in SVG, so it
 * scales with the screen and needs no image files.
 *
 * It shows from 1 December to 6 January (Twelfth Night) by the TV's own clock, so it
 * comes down by itself. `?garland=1` or `?garland=0` on the screen link overrides that.
 */

const W = 1000;
const H = 56;
const SWAGS = 6;
const TOP = 7;
const DIP = 50; // control point depth; the lowest point of a swag is half way there
const LIGHTS_PER_SWAG = 7;
const LIGHT_COLOURS = ['#ffd36b', '#ff5a5f', '#6fd3ff', '#9cff8a', '#ffb3f0'];
const BAUBLE_COLOURS = ['#c0262f', '#e3c06f', '#2f6fd6', '#c0262f', '#e3c06f', '#7a3fc0'];

interface Pt {
  x: number;
  y: number;
}

function swagPoint(x0: number, x1: number, t: number): Pt {
  const xm = (x0 + x1) / 2;
  const a = (1 - t) * (1 - t);
  const b = 2 * (1 - t) * t;
  const c = t * t;
  return { x: a * x0 + b * xm + c * x1, y: a * TOP + b * DIP + c * TOP };
}

const SPAN = W / SWAGS;
const swags = Array.from({ length: SWAGS }, (_, i) => {
  const x0 = i * SPAN;
  const x1 = (i + 1) * SPAN;
  const path = `M ${x0} ${TOP} Q ${(x0 + x1) / 2} ${DIP} ${x1} ${TOP}`;
  const lights = Array.from({ length: LIGHTS_PER_SWAG }, (_, k) => {
    const t = (k + 1) / (LIGHTS_PER_SWAG + 1);
    const p = swagPoint(x0, x1, t);
    return { ...p, colour: LIGHT_COLOURS[(i * LIGHTS_PER_SWAG + k) % LIGHT_COLOURS.length], delay: ((i * 3 + k * 5) % 11) * 0.27 };
  });
  const low = swagPoint(x0, x1, 0.5);
  // Short needle sprigs either side of the swag, so it reads as fir rather than a tube.
  const needles: string[] = [];
  const N = 46;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const p = swagPoint(x0, x1, t);
    const q = swagPoint(x0, x1, Math.min(1, t + 0.01));
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const nx = -(q.y - p.y) / len;
    const ny = (q.x - p.x) / len;
    const tx = (q.x - p.x) / len;
    const ty = (q.y - p.y) / len;
    const side = k % 2 === 0 ? 1 : -1;
    const reach = 6 + ((k * 7) % 3);
    needles.push(`M ${p.x.toFixed(1)} ${p.y.toFixed(1)} l ${((nx * side + tx * 0.6) * reach).toFixed(1)} ${((ny * side + ty * 0.6) * reach).toFixed(1)}`);
  }
  return { path, lights, low, needles: needles.join(' '), bauble: BAUBLE_COLOURS[i % BAUBLE_COLOURS.length] };
});
const pegs = Array.from({ length: SWAGS + 1 }, (_, i) => i * SPAN);

function inSeason(d: Date): boolean {
  const m = d.getMonth();
  return m === 11 || (m === 0 && d.getDate() <= 6);
}

export function Garland() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('garland');
    setShow(q === '1' ? true : q === '0' ? false : inSeason(new Date()));
  }, []);
  if (!show) return null;
  return (
    <div className={g.wrap} aria-hidden="true">
      <svg className={g.svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin meet">
        {swags.map((sw, i) => (
          <g key={i}>
            {/* Fir: a broad dark band, a lighter textured band and a thread of tinsel. */}
            <path d={sw.path} className={g.firDark} />
            <path d={sw.needles} className={g.needles} />
            <path d={sw.path} className={g.firLight} />
            <path d={sw.path} className={g.tinsel} />
            {/* Bauble hanging from the lowest point. */}
            <line x1={sw.low.x} y1={sw.low.y} x2={sw.low.x} y2={sw.low.y + 8} className={g.string} />
            <rect x={sw.low.x - 2.2} y={sw.low.y + 7} width={4.4} height={3} rx={0.8} className={g.cap} />
            <circle cx={sw.low.x} cy={sw.low.y + 16} r={6.5} fill={sw.bauble} />
            <circle cx={sw.low.x - 2.2} cy={sw.low.y + 13.6} r={1.8} className={g.shine} />
            {sw.lights.map((l, k) => (
              <circle key={k} cx={l.x} cy={l.y + 2.5} r={2.1} fill={l.colour} className={g.light} style={{ animationDelay: `${l.delay}s` }} />
            ))}
          </g>
        ))}
        {pegs.map((x, i) => (
          <g key={i} transform={`translate(${x} ${TOP - 1}) scale(1.35)`} className={g.bow}>
            <path d="M 0 0 C -9 -7 -12 3 -2 1 Z" />
            <path d="M 0 0 C 9 -7 12 3 2 1 Z" />
            <path d="M -1 1 L -5 10 L -2 9 Z" />
            <path d="M 1 1 L 5 10 L 2 9 Z" />
            <circle r={2} className={g.knot} />
          </g>
        ))}
      </svg>
    </div>
  );
}
