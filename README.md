# Rubik's Cube solver (Kociemba two-phase, from scratch)

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/praturhap/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/praturhap/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

Entry for the [make.fun Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129).

## Approach

- Cubie model (cp/co/ep/eo) built from the kit's face-turn spec; 18 moves, half-turn metric.
- Coordinates: twist, flip, UD-slice (phase 1); corner perm, UD-edge perm, slice perm (phase 2). Pruning tables are built by BFS at startup (~2 s).
- Phase 1 IDA* (depth sweep, last move forced to land exactly in G1), then phase 2 IDA* over each G1 hit with a shrinking total-length bound.
- Heuristic move ordering in both phases: children are sorted by their pruning-table value (lowest first, ties by move index), and children whose heuristic already exceeds the remaining depth are skipped before recursing.
- 6 views: 3 axes (whole-cube rotation via facelet geometry) x {cube, inverse cube}. The best length found in any view becomes the bound for the others.
- Deterministic (fixed node budgets, no clock or randomness). Per cube: a triage pass over all 6 views (75k nodes each), then one deep pass (3.5M nodes, halved if best <= 16) on the 2 best-ranked views. A cube stops once a <= 15 move solution is found.
- Every candidate is replayed on the original cube before it is accepted.

## Run

`MAKEFUN_INPUT_DIR=<dir with <id>/cube.txt> MAKEFUN_OUTPUT_DIR=<out dir> node main.ts` writes `<out>/<id>/solution.txt`.

## Practice-set results

| cube | scramble | par | moves | cube score |
|------|---------:|----:|------:|-----------:|
| i001 | 16 | 14 | 16 | 812,500 |
| i002 | 17 | 15 | 17 | 822,837 |
| i003 | 16 | 14 | 16 | 812,500 |
| i004 | 16 | 14 | 20 | 592,000 |
| i005 | 18 | 16 | 18 | 832,099 |
| i006 | 16 | 14 | 19 | 634,349 |
| i007 | 16 | 14 | 19 | 634,349 |
| i008 | 17 | 15 | 19 | 698,615 |
| i009 | 18 | 16 | 20 | 712,000 |
| i010 | 17 | 15 | 17 | 822,837 |

Total practice score **737,409** (previous round: 724,554). About 29 s CPU for the 10 cubes; two runs produce identical output (`diff -r`). Move ordering raised the score and cut CPU from 35 s; raising the deep budget to 4.8M nodes gave no further gain, so it stays at 3.5M.
