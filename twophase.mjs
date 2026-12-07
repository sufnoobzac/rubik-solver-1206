// make.fun's two-phase solver for rubiks-cube-solver-01: Herbert Kociemba's algorithm as cubejs 1.3.2 implements it
// (src/solve.coffee: its coordinates, move tables, pruning tables and move restrictions; MIT, "Copyright (c)
// 2013-2017 Petri Lehtinen <petri@digip.org>", "Copyright (c) 2018 Ludovic Fernandez"), ported to an ES module on
// typed arrays, with one change of driver: solve() keeps searching after its first solution for shorter ones, as
// Kociemba's own Cube Explorer does, until a node budget is spent. Deterministic: it counts nodes, never the clock.
//
//   initTables()                                     builds the tables once (about a second)
//   solve(cube, {maxLength, nodes, first})           {moves, nodes}: the shortest solution it found within maxLength
//                                                    moves and `nodes` search nodes; with `first`, the first one

import { BASIC, Cube, invertMove, invertMoves } from './cube.mjs';
import { liftUrfSolution, urfSearchStates, verifyOnCube } from './urf.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include)

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationIndex: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationIndex(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          rotateRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = Cnk(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = Cnk(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += Cnk(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          rotateLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORD = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationIndex(true, 0, 5),
  URtoUL: permutationIndex(false, 0, 2),
  UBtoDF: permutationIndex(false, 3, 5),
  URtoDF: permutationIndex(false, 0, 5),
  FRtoBR: permutationIndex(false, 8, 11, true),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRtoBR = 11880;
const N_SLICE1 = 495;
const N_SLICE2 = 24;
const N_URFtoDLF = 20160;
const N_URtoDF = 20160;
const N_URtoUL = 1320;
const N_UBtoDF = 1320;
const N_PARITY = 2;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
export const NEXT1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const T = {};

function moveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'cornerMultiply' : 'edgeMultiply';
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](BASIC[j]);
        table[i * 18 + j * 3 + k] = COORD[coord].get(cube);
      }
      cube[apply](BASIC[j]);
    }
  }
  return table;
}

function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return;
  T.twist = moveTable(true, 'twist', N_TWIST);
  T.flip = moveTable(false, 'flip', N_FLIP);
  T.FRtoBR = moveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = moveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = moveTable(false, 'UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORD.URtoUL.set(a, x);
      COORD.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => {
    const slice = i % N_SLICE1;
    const twist = (i / N_SLICE1) | 0;
    return T.twist[twist * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => {
    const slice = i % N_SLICE1;
    const flip = (i / N_SLICE1) | 0;
    return T.flip[flip * 18 + m] * N_SLICE1 + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = ((i / 2 / N_SLICE2) | 0);
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- the search

/** Admissible-style two-phase distance estimate (phase 1 or phase 2, whichever applies). */
export function distanceLowerBound(cube) {
  initTables();
  const flip = COORD.flip.get(cube);
  const twist = COORD.twist.get(cube);
  const frtobr = COORD.FRtoBR.get(cube);
  const slice = (frtobr / 24) | 0;
  const d1 = Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  if (d1 > 0) return d1;
  const parity = cornerParity(cube);
  const urftodlf = COORD.URFtoDLF.get(cube);
  const urtoul = COORD.URtoUL.get(cube);
  const ubtodf = COORD.UBtoDF.get(cube);
  const urtodf = T.merge[urtoul * 336 + ubtodf];
  return Math.max(
    T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
    T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
  );
}

/**
 * The shortest solution of `cube` the search finds: phase 1 by iterative deepening to the subgroup <U, D, R2, F2, L2,
 * B2>, then for each phase-1 solution phase 2 inside the moves left. With `first` it stops at its first solution (as
 * cubejs's solve does); otherwise it goes on for shorter ones until `nodes` are spent. {moves, nodes}; moves null when
 * none fits maxLength.
 */
export function solve(cube, { maxLength = 22, nodes = Infinity, first = false, earlyStopAt = 0, maxPhase1 = -1 } = {}) {
  initTables();
  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => Math.max(T.sliceFlip[N_SLICE1 * flip + slice], T.sliceTwist[N_SLICE1 * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity], T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity]);

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        if (earlyStopAt > 0 && bestLen <= earlyStopAt) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  const phase1Limit = maxPhase1 < 0 ? bestLen : Math.min(bestLen, maxPhase1);
  for (let d1 = 0; d1 < phase1Limit && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

/**
 * Six URF orientations × forward/inverse (min2phase TRY_THREE_AXES + TRY_INVERSE), fixed node budget.
 */
export function solveBest(cube, { maxLength = 22, nodes = Infinity, first = false, earlyStopAt = 0, refine = true } = {}) {
  initTables();
  const states = urfSearchStates(cube);
  const lanes = 12;
  const perLane = nodes === Infinity ? Infinity : Math.max(250_000, (nodes / lanes) | 0);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stopAll = false;

  const consider = (moves) => {
    if (moves === null || moves.length >= bestLen) return;
    if (!verifyOnCube(cube, moves)) return;
    best = moves;
    bestLen = moves.length;
    if (earlyStopAt > 0 && bestLen <= earlyStopAt) stopAll = true;
  };

  const runOriented = (urfIdx, inverseFrame) => {
    if (stopAll) return;
    const state = inverseFrame ? states[urfIdx].inverse() : states[urfIdx];
  const remaining = nodes === Infinity ? Infinity : Math.max(0, nodes - spent);
    const cap = nodes === Infinity ? Infinity : Math.min(perLane, remaining);
    if (cap <= 0) return;
    const tightenCap = earlyStopAt > 0 && bestLen <= earlyStopAt;
    const res = solve(state, {
      maxLength: tightenCap ? bestLen - 1 : maxLength,
      nodes: cap,
      first: false,
      earlyStopAt: tightenCap ? 0 : earlyStopAt,
    });
    spent += res.nodes;
    if (res.moves === null) return;
    const lifted = liftUrfSolution(cube, res.moves, urfIdx, inverseFrame);
    if (lifted !== null) consider(lifted);
  };

  for (let urfIdx = 0; urfIdx < 6 && !stopAll; urfIdx++) {
    runOriented(urfIdx, false);
    runOriented(urfIdx, true);
  }

  if (refine && best !== null && bestLen > 1 && !stopAll) {
    let tightenRounds = 0;
    while (!stopAll && bestLen > 1 && tightenRounds < 8) {
      const rem = nodes === Infinity ? Infinity : Math.max(0, nodes - spent);
      if (rem < 400_000) break;
      const chunk = nodes === Infinity ? Infinity : Math.min(Math.max(400_000, (nodes / 10) | 0), rem);
      const targetLen = bestLen - 1;
      const r = solve(cube, {
        maxLength: targetLen,
        maxPhase1: targetLen - 1,
        nodes: chunk,
        first: false,
      });
      spent += r.nodes;
      tightenRounds++;
      if (r.moves === null || r.moves.length >= bestLen) break;
      consider(r.moves);
    }
    const remIda = nodes === Infinity ? Infinity : Math.max(0, nodes - spent);
    if (remIda >= 400_000 && best !== null && bestLen > 1) {
      const half = nodes === Infinity ? Infinity : (remIda / 2) | 0;
      const ida = idaSearch(cube, { goalMax: bestLen - 1, nodes: half });
      spent += ida.nodes;
      if (ida.moves !== null) consider(ida.moves);
      const rem2 = nodes === Infinity ? Infinity : Math.max(0, nodes - spent);
      if (rem2 >= 300_000 && best !== null) {
        // After a phase-1 prefix from the best path, try optimal phase-2 replacement.
        let urftodlf = COORD.URFtoDLF.get(cube);
        let frtobr = COORD.FRtoBR.get(cube);
        let parity = cornerParity(cube);
        let urtoul = COORD.URtoUL.get(cube);
        let ubtodf = COORD.UBtoDF.get(cube);
        const work = cube.clone();
        const prefix = best.slice();
        for (let cut = 0; cut < prefix.length && rem2 >= 300_000; cut++) {
          if (cut > 0) work.turn(prefix[cut - 1]);
          const lb = distanceLowerBound(work);
          if (lb !== 0) continue;
          const p2 = phase2Ida(work, { goalMax: bestLen - cut - 1, nodes: (rem2 / 4) | 0 });
          spent += p2.nodes;
          if (p2.moves !== null) {
            const combo = prefix.slice(0, cut).concat(p2.moves);
            consider(combo);
          }
        }
      }
    }
  }

  if (best === null) {
    const rem = nodes === Infinity ? Infinity : Math.max(0, nodes - spent);
    const fallback = solve(cube, {
      maxLength: maxLength + 2,
      nodes: nodes === Infinity ? Infinity : Math.max(2_000_000, rem),
      first: true,
    });
    spent += fallback.nodes;
    best = fallback.moves;
  }
  return { moves: best, nodes: spent };
}

/**
 * IDA* deepening toward `goalMax` moves; returns shortest solution found within `nodes` expansions.
 */
/** IDA* in the phase-2 subgroup (10 moves); cube must already be in subgroup H. */
export function phase2Ida(cube, { goalMax, nodes = Infinity } = {}) {
  initTables();
  if (distanceLowerBound(cube) > 0) return { moves: null, nodes: 0 };
  let best = null;
  let bestLen = goalMax + 1;
  let spent = 0;
  let stop = false;
  const path = new Int8Array(32);

  const flip0 = COORD.flip.get(cube);
  const twist0 = COORD.twist.get(cube);
  const frtobr0 = COORD.FRtoBR.get(cube);
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube);
  const urtoul0 = COORD.URtoUL.get(cube);
  const ubtodf0 = COORD.UBtoDF.get(cube);

  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
    );

  const state = cube.clone();
  let urftodlf = urftodlf0;
  let frtobr = frtobr0;
  let parity = parity0;
  let urtoul = urtoul0;
  let ubtodf = ubtodf0;
  let urtodf = T.merge[urtoul * 336 + ubtodf];

  function applyP2(m) {
    state.turn(m);
    urftodlf = T.URFtoDLF[urftodlf * 18 + m];
    frtobr = T.FRtoBR[frtobr * 18 + m];
    parity = PARITY_MOVE[parity][m];
    urtoul = T.URtoUL[urtoul * 18 + m];
    ubtodf = T.UBtoDF[ubtodf * 18 + m];
    urtodf = T.URtoDF[urtodf * 18 + m];
  }

  function dfs(depth, limit, last) {
    if (stop) return;
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (dist2(urtodf, urftodlf, frtobr, parity) > limit - depth) return;
    if (state.isSolved()) {
      if (depth < bestLen) {
        bestLen = depth;
        best = Array.from(path.subarray(0, depth));
      }
      return;
    }
    if (depth >= limit) return;
    const next = NEXT2[last];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      path[depth] = m;
      applyP2(m);
      dfs(depth + 1, limit, (m / 3) | 0);
      applyP2(invertMove(m));
      if (stop) return;
    }
  }

  for (let limit = goalMax; limit >= 0 && !stop; limit--) {
    if (best !== null && bestLen <= limit) break;
    urftodlf = urftodlf0;
    frtobr = frtobr0;
    parity = parity0;
    urtoul = urtoul0;
    ubtodf = ubtodf0;
    urtodf = T.merge[urtoul * 336 + ubtodf];
    state.cp = cube.cp.slice();
    state.co = cube.co.slice();
    state.ep = cube.ep.slice();
    state.eo = cube.eo.slice();
    dfs(0, limit, 6);
    if (best !== null && bestLen <= limit) break;
  }

  if (best !== null && !verifyOnCube(cube, best)) return { moves: null, nodes: spent };
  return { moves: best, nodes: spent };
}

export function idaSearch(cube, { goalMax, minGoal = 0, nodes = Infinity } = {}) {
  initTables();
  let best = null;
  let bestLen = goalMax + 1;
  let spent = 0;
  let stop = false;
  const path = new Int8Array(32);

  function dfs(depth, limit, last, state) {
    if (stop) return;
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (distanceLowerBound(state) > limit - depth) return;
    if (state.isSolved()) {
      if (depth < bestLen) {
        bestLen = depth;
        best = Array.from(path.subarray(0, depth));
      }
      return;
    }
    if (depth >= limit) return;
    const next = NEXT1[last];
    for (let i = 0; i < next.length; i++) {
      const m = next[i];
      path[depth] = m;
      state.turn(m);
      dfs(depth + 1, limit, (m / 3) | 0, state);
      state.turn(invertMove(m));
      if (stop) return;
    }
  }

  const work = cube.clone();
  const start = Math.min(goalMax, bestLen - 1);
  for (let limit = start; limit >= minGoal && !stop; limit--) {
    if (best !== null && bestLen <= limit) break;
    dfs(0, limit, 6, work);
    if (best !== null && bestLen <= limit) break;
  }

  if (best !== null && !verifyOnCube(cube, best)) return { moves: null, nodes: spent };
  return { moves: best, nodes: spent };
}
