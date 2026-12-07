# Rubik's Cube solver (make.fun `rubiks-cube-solver-01-run-20261206`)

Two-phase Kociemba solver in plain TypeScript for Node 22 (erasable types only, no npm dependencies).

## Approach

- **Algorithm**: Herbert Kociemba's two-phase method with coordinate move tables and BFS pruning tables (same structure as [cubejs](https://github.com/ldez/cubejs) / make.fun's house baseline).
- **Shorter solutions**: Phase 1 keeps searching after the first solution (iterative deepening on total length) within a fixed node budget, instead of stopping at the first ~22-move path.
- **Six-way search**: Six URF-axis orientations ([min2phase](https://github.com/cs0x7f/min2phase) `TRY_THREE_AXES`), each in forward and inverse form (12 lanes sharing a node budget).
- **Adaptive budgeting**: A fixed whole-set node pool (~420M); each cube gets `remaining / cubes_left`, early exit at ≤16 moves, unused nodes flow to harder instances.
- **L−1 refine**: After the best length `L` is found, one extra pass tries length `L−1` with a capped phase-1 depth.
- **Determinism**: No `Date`, `Math.random`, or environment-based branching; limits are node counts only.
- **Tables**: Move and pruning tables are generated on startup (~1 s once per run); nothing large is committed to the repo.

## Files

| File | Role |
|------|------|
| `main.ts` | Entry: reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt` |
| `cube.mjs` | Facelet / cubie model and moves (MIT, cubejs lineage; see `NOTICE`) |
| `twophase.mjs` | Two-phase search (`solve`, `solveBest`) |

## Local grading

From the competition kit directory:

```bash
node cli/makefun.mjs grade-local --kit . --bot /path/to/this/repo --driver process
```

Practice input/output paths for a manual run:

```bash
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node /path/to/this/repo/main.ts
```

## License

MIT — see `LICENSE` and `NOTICE` for upstream attributions.