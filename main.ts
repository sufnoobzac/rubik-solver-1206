// Rubik's Cube solver for make.fun rubiks-cube-solver-01: Kociemba two-phase (cubejs coordinates), continued shortening
// search, and inverse-state search (min2phase TRY_INVERSE). Pruning tables built at runtime; node budgets are fixed.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName, parseMoves } from './cube.mjs';
import { initTables, solveBest } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Deterministic node budget per instance (split between forward and inverse search in solveBest). */
const NODES_PER_CUBE = 15_000_000;

initTables();

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);

  const { moves } = solveBest(cube, { maxLength: 22, nodes: NODES_PER_CUBE, first: false });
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