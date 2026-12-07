// Rubik's Cube solver for make.fun rubiks-cube-solver-01: two-phase Kociemba, six-way URF × inverse search,
// adaptive deterministic node budgeting across the set (never wall clock).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName, parseMoves } from './cube.mjs';
import { initTables, solveBest } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Whole-set node budget (tuned for ~18–20 s local slowest run; ~20 s target on slower sandboxes). */
const TOTAL_NODE_BUDGET = 720_000_000;
/** Stop searching a cube once a verified solution this short is found; unspent nodes go to later cubes. */
const EARLY_GOOD_LENGTH = 15;
const MIN_CUBE_BUDGET = 3_000_000;

initTables();

const ids = readdirSync(I).sort();
let remaining = TOTAL_NODE_BUDGET;

for (let i = 0; i < ids.length; i++) {
  const id = ids[i];
  const cubesLeft = ids.length - i;
  const share = Math.max(MIN_CUBE_BUDGET, (remaining / cubesLeft) | 0);

  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);

  const { moves, nodes } = solveBest(cube, {
    maxLength: 22,
    nodes: share,
    first: false,
    earlyStopAt: EARLY_GOOD_LENGTH,
    refine: true,
  });
  remaining = Math.max(0, remaining - nodes);

  if (moves === null) throw new Error(`${id}: no solution`);

  const text = moves.map(moveName).join(' ') + '\n';
  const check = Cube.fromFacelets(facelets);
  const parsed = parseMoves(text);
  if (check === null || parsed === null || !check.apply(parsed).isSolved()) {
    throw new Error(`${id}: verification failed`);
  }

  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text);
}