// Rubik's cube solver: Kociemba two-phase IDA* from scratch, 6 views (3 axes x cube/inverse),
// deterministic node budgets, shrinking length bound shared across views, every answer replay-verified.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const [URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB] = [0, 1, 2, 3, 4, 5, 6, 7];
const [UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[] }

const BASIC: Cubie[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const ID: Cubie = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };

function mult(a: Cubie, b: Cubie): Cubie {
  const r: Cubie = { cp: [], co: [], ep: [], eo: [] };
  for (let t = 0; t < 8; t++) { const f = b.cp[t]; r.cp[t] = a.cp[f]; r.co[t] = (a.co[f] + b.co[t]) % 3; }
  for (let t = 0; t < 12; t++) { const f = b.ep[t]; r.ep[t] = a.ep[f]; r.eo[t] = (a.eo[f] + b.eo[t]) % 2; }
  return r;
}
function invert(c: Cubie): Cubie {
  const r: Cubie = { cp: [], co: [], ep: [], eo: [] };
  for (let i = 0; i < 8; i++) { r.cp[c.cp[i]] = i; r.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[c.ep[i]] = i; r.eo[c.ep[i]] = c.eo[i]; }
  return r;
}
// 18 moves: face*3 + power (0 quarter, 1 half, 2 inverse)
const MV: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  let c = BASIC[f];
  for (let p = 0; p < 3; p++) { MV.push(c); c = mult(c, BASIC[f]); }
}
const moveName = (m: number) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m: number) => ((m / 3) | 0) * 3 + (2 - (m % 3));
const isSolved = (c: Cubie) => c.cp.every((v, i) => v === i) && c.co.every((v) => v === 0) && c.ep.every((v, i) => v === i) && c.eo.every((v) => v === 0);

// ---------- facelets ----------
const f9 = (face: string, n: number) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f9('U', 9), f9('R', 1), f9('F', 3)], [f9('U', 7), f9('F', 1), f9('L', 3)], [f9('U', 1), f9('L', 1), f9('B', 3)], [f9('U', 3), f9('B', 1), f9('R', 3)],
  [f9('D', 3), f9('F', 9), f9('R', 7)], [f9('D', 1), f9('L', 9), f9('F', 7)], [f9('D', 7), f9('B', 9), f9('L', 7)], [f9('D', 9), f9('R', 9), f9('B', 7)],
];
const EDGE_FACELET = [
  [f9('U', 6), f9('R', 2)], [f9('U', 8), f9('F', 2)], [f9('U', 4), f9('L', 2)], [f9('U', 2), f9('B', 2)],
  [f9('D', 6), f9('R', 8)], [f9('D', 2), f9('F', 8)], [f9('D', 4), f9('L', 8)], [f9('D', 8), f9('B', 8)],
  [f9('F', 6), f9('R', 4)], [f9('F', 4), f9('L', 6)], [f9('B', 6), f9('L', 4)], [f9('B', 4), f9('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c: Cubie = { cp: [], co: [], ep: [], eo: [] };
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]], c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}

// facelet geometry for whole-cube rotations (x right, y up, z toward F)
type V = [number, number, number];
const NORMAL: V[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceletGeom(i: number): { p: V; n: V } {
  const fi = (i / 9) | 0, r = ((i % 9) / 3) | 0, c = i % 3;
  let p: V;
  switch (fi) {
    case 0: p = [c - 1, 1, r - 1]; break;
    case 1: p = [1, 1 - r, 1 - c]; break;
    case 2: p = [c - 1, 1 - r, 1]; break;
    case 3: p = [c - 1, -1, 1 - r]; break;
    case 4: p = [-1, 1 - r, c - 1]; break;
    default: p = [1 - c, 1 - r, -1];
  }
  return { p, n: NORMAL[fi] };
}
const key = (p: V, n: V) => p.join(',') + '|' + n.join(',');
const GEOM = Array.from({ length: 54 }, (_, i) => faceletGeom(i));
const FIDX = new Map<string, number>();
GEOM.forEach((g, i) => FIDX.set(key(g.p, g.n), i));
const faceOfNormal = (n: V) => NORMAL.findIndex((m) => m[0] === n[0] && m[1] === n[1] && m[2] === n[2]);
// rotation maps: facelet perm and face perm
const ROTS: ((v: V) => V)[] = [
  (v) => v,
  (v) => [-v[1], v[0], v[2]], // R -> U
  (v) => [v[0], -v[2], v[1]], // F -> D
];
function buildRot(r: (v: V) => V) {
  const fp = new Array(54), facemap = new Array(6), facemapInv = new Array(6);
  for (let i = 0; i < 54; i++) fp[i] = FIDX.get(key(r(GEOM[i].p), r(GEOM[i].n)))!;
  for (let f = 0; f < 6; f++) { facemap[f] = faceOfNormal(r(NORMAL[f])); facemapInv[facemap[f]] = f; }
  return { fp, facemap, facemapInv };
}
const ROT = ROTS.map(buildRot);
function rotateFacelets(s: string, k: number): string {
  const t = new Array(54);
  for (let i = 0; i < 54; i++) t[ROT[k].fp[i]] = FACES[ROT[k].facemap[FACES.indexOf(s[i])]];
  return t.join('');
}

// ---------- coordinates ----------
const NTW = 2187, NFL = 2048, NSL = 495;
const maskIdx = new Int16Array(4096).fill(-1);
const masks: number[] = [];
for (let m = 0; m < 4096; m++) { let b = 0, x = m; while (x) { b += x & 1; x >>= 1; } if (b === 4) { maskIdx[m] = masks.length; masks.push(m); } }
const twistOf = (co: number[]) => { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; };
const flipOf = (eo: number[]) => { let t = 0; for (let i = 10; i >= 0; i--) t = t * 2 + eo[i]; return t; };
const sliceOf = (ep: number[]) => { let m = 0; for (let i = 0; i < 12; i++) if (ep[i] >= 8) m |= 1 << i; return maskIdx[m]; };
function permRank(p: ArrayLike<number>, n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r = r * (n - i) + c; }
  return r;
}
function permUnrank(r: number, n: number): number[] {
  const cs = new Array(n); 
  for (let i = n - 1; i >= 0; i--) { cs[i] = r % (n - i); r = (r - cs[i]) / (n - i); }
  const avail: number[] = []; for (let i = 0; i < n; i++) avail.push(i);
  const p: number[] = [];
  for (let i = 0; i < n; i++) p.push(avail.splice(cs[i], 1)[0]);
  return p;
}

const twM = new Int16Array(NTW * 18), flM = new Int16Array(NFL * 18), slM = new Int16Array(NSL * 18);
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2F = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];
const cpM = new Int32Array(40320 * 10), epM = new Int32Array(40320 * 10), spM = new Int32Array(24 * 10);
const ts = new Uint8Array(NSL * NTW).fill(255), fs = new Uint8Array(NSL * NFL).fill(255);
const cs = new Uint8Array(40320 * 24).fill(255), es = new Uint8Array(40320 * 24).fill(255);

function bfs(tab: Uint8Array, n: number, goal: number, nm: number, next: (s: number, m: number) => number) {
  const q = new Int32Array(n);
  let head = 0, tail = 0;
  tab[goal] = 0; q[tail++] = goal;
  while (head < tail) {
    const s = q[head++], d = tab[s] + 1;
    for (let m = 0; m < nm; m++) { const t = next(s, m); if (tab[t] === 255) { tab[t] = d; q[tail++] = t; } }
  }
}

function initTables() {
  for (let t = 0; t < NTW; t++) {
    const co: number[] = []; let x = t, s = 0;
    for (let i = 0; i < 7; i++) { co[i] = x % 3; x = (x - co[i]) / 3; s += co[i]; }
    co[7] = (3 - (s % 3)) % 3;
    for (let m = 0; m < 18; m++) { const r = mult({ ...ID, co }, MV[m]); twM[t * 18 + m] = twistOf(r.co); }
  }
  for (let t = 0; t < NFL; t++) {
    const eo: number[] = []; let x = t, s = 0;
    for (let i = 0; i < 11; i++) { eo[i] = x % 2; x = (x - eo[i]) / 2; s += eo[i]; }
    eo[11] = s % 2;
    for (let m = 0; m < 18; m++) { const r = mult({ ...ID, eo }, MV[m]); flM[t * 18 + m] = flipOf(r.eo); }
  }
  for (let i = 0; i < NSL; i++) {
    const ep: number[] = []; for (let p = 0; p < 12; p++) ep[p] = (masks[i] >> p) & 1 ? 8 : 0;
    for (let m = 0; m < 18; m++) { const r = mult({ ...ID, ep }, MV[m]); slM[i * 18 + m] = sliceOf(r.ep); }
  }
  const goalSl = sliceOf(ID.ep);
  bfs(ts, NSL * NTW, goalSl * NTW, 18, (s, m) => slM[((s / NTW) | 0) * 18 + m] * NTW + twM[(s % NTW) * 18 + m]);
  bfs(fs, NSL * NFL, goalSl * NFL, 18, (s, m) => slM[((s / NFL) | 0) * 18 + m] * NFL + flM[(s % NFL) * 18 + m]);
  for (let i = 0; i < 40320; i++) {
    const p = permUnrank(i, 8);
    const ep = [...p, 8, 9, 10, 11];
    for (let k = 0; k < 10; k++) {
      const mv = MV[P2[k]];
      const cp = p.map((_, t) => p[mv.cp[t]]);
      cpM[i * 10 + k] = permRank(cp, 8);
      const e2 = mv.ep.map((f) => ep[f]);
      epM[i * 10 + k] = permRank(e2.slice(0, 8), 8);
    }
  }
  for (let i = 0; i < 24; i++) {
    const p = permUnrank(i, 4);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, ...p.map((v) => v + 8)];
    for (let k = 0; k < 10; k++) {
      const mv = MV[P2[k]];
      const e2 = mv.ep.map((f) => ep[f]);
      spM[i * 10 + k] = permRank(e2.slice(8).map((v) => v - 8), 4);
    }
  }
  bfs(cs, 40320 * 24, 0, 10, (s, m) => cpM[((s / 24) | 0) * 10 + m] * 24 + spM[(s % 24) * 10 + m]);
  bfs(es, 40320 * 24, 0, 10, (s, m) => epM[((s / 24) | 0) * 10 + m] * 24 + spM[(s % 24) * 10 + m]);
}

// ---------- search ----------
let nodes = 0, nodeLimit = 0, aborted = false, stopAt = 15;
let T = 30;                 // shared bound: accept only solutions of length <= T
let found: number[] | null = null;
const path = new Int32Array(40);
const path2 = new Int32Array(40);
const GS = sliceOf(ID.ep);
const MAXP1 = 30;

const ord2 = new Int32Array(45 * 10);
function dfs2(cp: number, ep: number, sp: number, left: number, lastFace: number, d: number): boolean {
  const h = Math.max(cs[cp * 24 + sp], es[ep * 24 + sp]);
  if (h > left) return false;
  if (left === 0) return true;
  if (++nodes > nodeLimit) { aborted = true; return false; }
  const base = d * 10; let n = 0;
  for (let k = 0; k < 10; k++) {
    const f = P2F[k];
    if (f === lastFace) continue;
    if (lastFace >= 3 && f === lastFace - 3) continue;
    const c = cpM[cp * 10 + k], e = epM[ep * 10 + k], s = spM[sp * 10 + k];
    const ch = Math.max(cs[c * 24 + s], es[e * 24 + s]);
    if (ch > left - 1) continue;
    // key: heuristic, then move index (deterministic tie-break); insertion sort
    const key = ch * 16 + k; let i = n++;
    while (i > 0 && ord2[base + i - 1] > key) { ord2[base + i] = ord2[base + i - 1]; i--; }
    ord2[base + i] = key;
  }
  for (let i = 0; i < n; i++) {
    const k = ord2[base + i] & 15, f = P2F[k];
    path2[d] = P2[k];
    if (dfs2(cpM[cp * 10 + k], epM[ep * 10 + k], spM[sp * 10 + k], left - 1, f, d + 1)) return true;
    if (aborted) return false;
  }
  return false;
}

// incremental corner/edge permutations along the phase-1 path (lazily advanced up to the leaf depth)
const MCP = new Int8Array(18 * 8), MEP = new Int8Array(18 * 12);
for (let m = 0; m < 18; m++) { for (let i = 0; i < 8; i++) MCP[m * 8 + i] = MV[m].cp[i]; for (let i = 0; i < 12; i++) MEP[m * 12 + i] = MV[m].ep[i]; }
const CPS = new Int8Array(41 * 8), EPS = new Int8Array(41 * 12);
let pv = 0; // highest valid level in CPS/EPS
function advance(to: number) {
  while (pv < to) {
    const m = path[pv], so = pv * 8, d8 = so + 8, se = pv * 12, d12 = se + 12;
    for (let t = 0; t < 8; t++) CPS[d8 + t] = CPS[so + MCP[m * 8 + t]];
    for (let t = 0; t < 12; t++) EPS[d12 + t] = EPS[se + MEP[m * 12 + t]];
    pv++;
  }
}
function leaf(d1: number, lastFace: number) {
  advance(d1);
  const co = d1 * 8, eo = d1 * 12;
  let cp = 0;
  for (let i = 0; i < 8; i++) { let c = 0; const v = CPS[co + i]; for (let j = i + 1; j < 8; j++) if (CPS[co + j] < v) c++; cp = cp * (8 - i) + c; }
  let ep = 0;
  for (let i = 0; i < 8; i++) { let c = 0; const v = EPS[eo + i]; for (let j = i + 1; j < 8; j++) if (EPS[eo + j] < v) c++; ep = ep * (8 - i) + c; }
  let sp = 0;
  for (let i = 0; i < 4; i++) { let c = 0; const v = EPS[eo + 8 + i]; for (let j = i + 1; j < 4; j++) if (EPS[eo + 8 + j] < v) c++; sp = sp * (4 - i) + c; }
  const h = Math.max(cs[cp * 24 + sp], es[ep * 24 + sp]);
  for (let d2 = h; d2 <= T - d1; d2++) {
    if (dfs2(cp, ep, sp, d2, lastFace, 0)) {
      const sol: number[] = [];
      for (let i = 0; i < d1; i++) sol.push(path[i]);
      for (let i = 0; i < d2; i++) sol.push(path2[i]);
      found = sol; T = sol.length - 1;
      if (sol.length <= stopAt) aborted = true; // near par: stop searching this cube
      return;
    }
    if (aborted) return;
  }
}

const ord1 = new Int32Array(45 * 18);
function dfs1(tw: number, fl: number, sl: number, left: number, lastFace: number, d: number) {
  let h = ts[sl * NTW + tw]; const h2 = fs[sl * NFL + fl]; if (h2 > h) h = h2;
  if (h > left) return;
  if (left === 0) {
    if (d > 0 && (lastFace === 0 || lastFace === 3 || (path[d - 1] % 3) === 1)) return;
    if (++nodes > nodeLimit) { aborted = true; return; }
    leaf(d, lastFace);
    return;
  }
  if (++nodes > nodeLimit) { aborted = true; return; }
  if (left === 1) {
    // last move must be a quarter turn of R, F, L or B that lands exactly in G1
    for (let f = 1; f < 6; f++) {
      if (f === 3 || f === lastFace) continue;
      if (lastFace >= 3 && f === lastFace - 3) continue;
      for (let m = f * 3; m < f * 3 + 3; m += 2) {
        if (twM[tw * 18 + m] !== 0 || flM[fl * 18 + m] !== 0 || slM[sl * 18 + m] !== GS) continue;
        if (++nodes > nodeLimit) { aborted = true; return; }
        path[d] = m; if (pv > d) pv = d;
        leaf(d + 1, f);
        if (aborted) return;
      }
    }
    return;
  }
  const base = d * 18; let n = 0;
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === lastFace) continue;
    if (lastFace >= 3 && f === lastFace - 3) continue;
    const t = twM[tw * 18 + m], l = flM[fl * 18 + m], s = slM[sl * 18 + m];
    let ch = ts[s * NTW + t]; const c2 = fs[s * NFL + l]; if (c2 > ch) ch = c2;
    if (ch > left - 1) continue;
    const key = ch * 32 + m; let i = n++;
    while (i > 0 && ord1[base + i - 1] > key) { ord1[base + i] = ord1[base + i - 1]; i--; }
    ord1[base + i] = key;
  }
  for (let i = 0; i < n; i++) {
    const m = ord1[base + i] & 31, f = (m / 3) | 0;
    path[d] = m; if (pv > d) pv = d;
    dfs1(twM[tw * 18 + m], flM[fl * 18 + m], slM[sl * 18 + m], left - 1, f, d + 1);
    if (aborted) return;
  }
}

// One pass over one oriented cube (depth sweep d1 with a single node budget).
// Returns {best solution improving the shared bound, completed = the whole sweep up to T finished without abort}.
let completed = false;
function searchView(c: Cubie, limit: number): number[] | null {
  nodes = 0; nodeLimit = limit; aborted = false; found = null;
  CPS.set(c.cp, 0); EPS.set(c.ep, 0); pv = 0;
  let best: number[] | null = null;
  const tw = twistOf(c.co), fl = flipOf(c.eo), sl = sliceOf(c.ep);
  completed = false;
  for (let d1 = 0; d1 <= Math.min(T, MAXP1); d1++) {
    dfs1(tw, fl, sl, d1, -1, 0);
    if (found) { best = found; found = null; }
    if (aborted) return best;
  }
  completed = true;
  return best;
}

const VIEWS: [number, number][] = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]];
const TRIAGE = 75000;
let DEEP = 3500000; // per deep view, scaled down when a good solution is already known
if (process.env.RC_DEEP) DEEP = Number(process.env.RC_DEEP);
const LOG = !!process.env.RC_LOG;

function solveCube(s: string): number[] | null {
  const orig = fromFacelets(s);
  if (!orig) return null;
  let best: number[] | null = null;
  const vc: Cubie[] = VIEWS.map(([k, inv]) => { const c = fromFacelets(rotateFacelets(s, k))!; return inv ? invert(c) : c; });
  T = 30;
  const run = (vi: number, lim: number): number => {
    const [k, inv] = VIEWS[vi];
    const sol = searchView(vc[vi], lim);
    const done = completed;
    if (LOG) console.error('view', vi, 'lim', lim, 'nodes', nodes, 'done', done, 'sol', sol ? sol.length : -1, 'T', T);
    if (sol) {
      let moves = sol;
      if (inv) moves = moves.slice().reverse().map(invMove);
      moves = moves.map((m) => ROT[k].facemapInv[(m / 3) | 0] * 3 + (m % 3));
      let v = orig;
      for (const m of moves) v = mult(v, MV[m]);
      if (isSolved(v) && (best === null || moves.length < best.length)) { best = moves; T = Math.min(T, moves.length - 1); }
      else if (!isSolved(v)) T = best ? best.length - 1 : 30; // unverified candidate: restore bound
      return moves.length;
    }
    return done ? -2 : -1;
  };
  // stage 1: triage all views with a small fixed budget
  const lens: number[] = [], doneV: boolean[] = [];
  for (let vi = 0; vi < 6; vi++) {
    if (best && best.length <= stopAt) break;
    const r = run(vi, TRIAGE);
    lens.push(r > 0 ? r : 99); doneV.push(completed && r !== -1);
    if (r === -1 && completed === false) doneV[vi] = false;
  }
  // stage 2: deep search on best-ranked views (first view too if it already found <= 16)
  if (best && best.length > stopAt) {
    const order = [0, 1, 2, 3, 4, 5].filter((v) => v < lens.length && !doneV[v]).sort((a, b) => lens[a] - lens[b] || a - b);
    const pick = order.slice(0, 2);
    if (lens[0] <= 16 && !doneV[0] && !pick.includes(0)) pick.push(0);
    const scale = (best as number[]).length <= 16 ? 0.5 : 1;
    for (const vi of pick) {
      if (best && best.length <= stopAt) break;
      run(vi, Math.floor(DEEP * scale));
    }
  }
  // fallback: guarantee a verified solution
  for (let lim = 1000000; best === null && lim < 1e9; lim *= 4) { T = 30; run(0, lim); }
  return best;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const sol = solveCube(s);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (sol ? sol.map(moveName).join(' ') : '') + '\n');
  if (LOG) console.error(id, sol ? sol.length : -1);
}
