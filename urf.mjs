// min2phase-style URF axis conjugation (CubieCube.URFConjugate, urfMove[][]).
import { Cube, invertMoves } from './cube.mjs';

/** Remap solved-frame moves after searching in URF orientation `urfIdx`. */
export const URF_MOVE = Object.freeze([
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  [6, 7, 8, 0, 1, 2, 3, 4, 5, 15, 16, 17, 9, 10, 11, 12, 13, 14],
  [3, 4, 5, 6, 7, 8, 0, 1, 2, 12, 13, 14, 15, 16, 17, 9, 10, 11],
  [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15],
  [8, 7, 6, 2, 1, 0, 5, 4, 3, 17, 16, 15, 11, 10, 9, 14, 13, 12],
  [5, 4, 3, 8, 7, 6, 2, 1, 0, 14, 13, 12, 17, 16, 15, 11, 10, 9],
]);

function setVal(val0, val, isEdge) {
  return isEdge ? (val << 1) | (val0 & 1) : val | (val0 & ~7);
}

function setNPerm(arr, idx, n, isEdge) {
  let val = 0xfedcba9876543210n;
  let extract = 0n;
  for (let p = 2; p <= n; p++) {
    extract = (extract << 4n) | BigInt(idx % p);
    idx = (idx / p) | 0;
  }
  for (let i = 0; i < n - 1; i++) {
    const v = Number(extract & 0xfn) << 2;
    extract >>= 4n;
    arr[i] = setVal(arr[i], Number((val >> BigInt(v)) & 0xfn), isEdge);
    const m = (1n << BigInt(v)) - 1n;
    val = (val & m) | ((val >> 4n) & ~m);
  }
  arr[n - 1] = setVal(arr[n - 1], Number(val & 0xfn), isEdge);
}

function setTwist(ca, idx) {
  let twst = 15;
  for (let i = 6; i >= 0; i--) {
    const ori = idx % 3;
    idx = (idx / 3) | 0;
    twst -= ori;
    ca[i] = (ca[i] & 7) | (ori << 3);
  }
  ca[7] = (ca[7] & 7) | ((twst % 3) << 3);
}

function setFlip(ea, idx) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const bit = idx & 1;
    idx >>= 1;
    parity ^= bit;
    ea[i] = (ea[i] & ~1) | bit;
  }
  ea[11] = (ea[11] & ~1) | parity;
}

function fromMin2phase(cperm, twist, eperm, flip) {
  const ca = new Array(8).fill(0);
  const ea = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22];
  setNPerm(ca, cperm, 8, false);
  setTwist(ca, twist);
  setNPerm(ea, eperm, 12, true);
  setFlip(ea, flip);
  return new Cube({
    cp: ca.map((v) => v & 7),
    co: ca.map((v) => (v >> 3) & 3),
    ep: ea.map((v) => v >> 1),
    eo: ea.map((v) => v & 1),
  });
}

/** urf2 * c * urf1 (min2phase URFConjugate). */
const URF1 = fromMin2phase(2531, 1373, 67026819, 1367);
const URF2 = fromMin2phase(2089, 1906, 322752913, 2040);

function multiply(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = b.cp[to];
    cp[to] = a.cp[from];
    co[to] = (a.co[from] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = b.ep[to];
    ep[to] = a.ep[from];
    eo[to] = a.eo[from] ^ b.eo[to];
  }
  return new Cube({ cp, co, ep, eo });
}

/** Apply min2phase initSearch orientation walk; returns six related search states. */
export function urfSearchStates(cube) {
  const states = [];
  const walk = cube.clone();
  for (let i = 0; i < 6; i++) {
    states.push(walk.clone());
    const t = multiply(URF2, walk);
    const u = multiply(t, URF1);
    walk.cp = u.cp;
    walk.co = u.co;
    walk.ep = u.ep;
    walk.eo = u.eo;
    if (i % 3 === 2) {
      const inv = walk.inverse();
      walk.cp = inv.cp;
      walk.co = inv.co;
      walk.ep = inv.ep;
      walk.eo = inv.eo;
    }
  }
  return states;
}

/** Map oriented-frame moves to the original cube frame. */
export function mapUrfMoves(moves, urfIdx, inverseFrame) {
  const map = URF_MOVE[inverseFrame ? (urfIdx + 3) % 6 : urfIdx];
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = map[moves[i]];
  return out;
}

/** Oriented search -> moves that solve `target` in the original frame, or null when lifting fails. */
export function liftUrfSolution(target, orientedMoves, urfIdx, inverseFrame) {
  if (!inverseFrame) {
    const lifted =
      urfIdx < 3
        ? mapUrfMoves(orientedMoves, urfIdx, false)
        : invertMoves(mapUrfMoves(orientedMoves, (urfIdx + 3) % 6, false));
    return verifyOnCube(target, lifted) ? lifted : null;
  }
  const candidates = [
    invertMoves(orientedMoves),
    invertMoves(mapUrfMoves(orientedMoves, urfIdx, false)),
    invertMoves(mapUrfMoves(orientedMoves, (urfIdx + 3) % 6, false)),
  ];
  for (const lifted of candidates) {
    if (verifyOnCube(target, lifted)) return lifted;
  }
  return null;
}

export function verifyOnCube(target, moves) {
  return target.clone().apply(moves).isSolved();
}