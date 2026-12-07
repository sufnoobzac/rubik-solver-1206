// Rubik's Cube solver for make.fun rubiks-cube-solver-01: Kociemba two-phase search (cubejs/min2phase-style
// coordinates and pruning tables), continuing after the first solution for a shorter one within a fixed node budget.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName, parseMoves } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
/** Search nodes budgeted per instance (deterministic cap, not wall time). */
const NODES_PER_CUBE = 6_000_000;

initTables();

function verifyAndFormat(cube: Cube, moves: number[] | null): string {
  if (moves !== null) {
    const check = cube.clone().apply(moves);
    if (check.isSolved()) return moves.map(moveName).join(' ') + '\n';
  }
  const fallback = solve(cube, { maxLength: 24, nodes: 20_000_000, first: true });
  if (fallback.moves === null) throw new Error('no solution');
  const check2 = cube.clone().apply(fallback.moves);
  if (!check2.isSolved()) throw new Error('fallback invalid');
  return fallback.moves.map(moveName).join(' ') + '\n';
}

for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const { moves } = solve(cube, { maxLength: 22, nodes: NODES_PER_CUBE, first: false });
  const text = verifyAndFormat(cube, moves);
  // belt-and-suspenders replay
  const c2 = Cube.fromFacelets(facelets);
  if (c2 === null || parseMoves(text) === null || !c2.apply(parseMoves(text)!).isSolved()) {
    throw new Error(`${id}: verification failed`);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text);
}
