# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/2084001581/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/2084001581/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: the same patch for every case, about 3× faster. Lines are interned to small integers once, Myers's greedy search runs on flat `Int32Array` V tables with no allocation per step, and the patch renders exactly as the reference does (same header, hunks, deletion-before-insertion order). Practice set 4/4; 3,087 fuzz cases with 0 mismatches.

## How it works

`main.ts` is the official driver the rules require keeping: it reads every case from `/input/cases.json`, answers each one with `run()` from `solve.js`, and writes `/output/answers.json`. Only `solve.js` is ours — a self-written Myers implementation that follows the reference's rule exactly (common prefix, common suffix, greedy search with deletion winning ties, no pruned edge diagonal, every run of equal lines followed to its end).

## Run it

```sh
MAKEFUN_INPUT_DIR=in MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
