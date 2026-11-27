// solve.js — a faster drop-in for makefun-diff 1.0.0.
//
// The same answer, by the same rule the reference states in its header:
// lines are cut after every "\n"; the common prefix of lines is kept, then the
// common suffix of the lines left; between them Myers's greedy search from the
// first lines, keeping on each diagonal the path reaching furthest into the old
// text, taking the deletion when a deletion and an insertion reach the same
// point, never moving past either text's end, pruning no edge diagonal, and
// following every run of equal lines as far as it goes; the first path to reach
// both ends is the script. The patch is then rendered exactly as the reference
// renders it (header line, hunks with 3 kept lines of context, runs at most 6
// kept lines apart sharing a hunk, deletions before insertions, "%" after a
// line that ends its text with no newline).
//
// What is faster here, and only this:
//  - lines are interned to small integers once (one Map pass per text), so the
//    search compares integers, never strings;
//  - the search keeps its V tables in flat Int32Arrays and allocates nothing
//    per (d, k) step: the reference allocates a path object and a linked-list
//    node for every step, which is most of its time at D ~ 4000;
//  - the edit script is recovered by backtracking over the stored per-d V
//    tables, using the same candidate rules and the same deletion-wins tie
//    break, instead of carrying a persistent linked list of path objects;
//  - the middle section is addressed by index ranges, never sliced or copied;
//  - line strings are materialised only for the lines a hunk actually prints.
//
// Nothing about the rule is changed: the same diagonals are visited in the
// same order, the same candidates are compared with the same tie-break, the
// same snakes are followed, and the same first path to reach both ends wins.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  return diffPatch(input.old, input.new);
}

/** A text's line count, given its split parts: the empty text has no lines. */
function lineCount(text, parts) {
  if (text.length === 0) return 0;
  return text.charCodeAt(text.length - 1) === 10 ? parts.length - 1 : parts.length;
}

/**
 * The edit script of the middle sections a[ao .. ao+n) into b[bo .. bo+m),
 * as merged runs [{ kind, count }] in order: the reference's greedy search,
 * recovered by backtracking over the stored per-d V tables.
 */
function myersRuns(a, ao, n, b, bo, m) {
  // Vs[d] is the V table after d edits: Vs[d][k + d] is the old position (an
  // index into the middle section, -1 for none consumed) of the furthest
  // reaching path on diagonal k, after its snake; -2 means no path.
  const Vs = [];
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[ao + x + 1] === b[bo + y + 1]) { x++; y++; }
  const v0 = new Int32Array(1);
  v0[0] = x;
  Vs.push(v0);
  if (x + 1 >= n && y + 1 >= m) return [];

  let D = -1;
  let kTerm = 0;
  outer: for (let d = 1; d <= n + m; d++) {
    const prev = Vs[d - 1];
    const prevLen = prev.length;
    const cur = new Int32Array(2 * d + 1);
    // Edge k = -d: only an insertion candidate, from prev[0].
    {
      const ad = prev[0];
      if (ad !== -2 && ad + d < m) {
        let xx = ad;
        let yy = xx + d;
        while (xx + 1 < n && yy + 1 < m && a[ao + xx + 1] === b[bo + yy + 1]) { xx++; yy++; }
        cur[0] = xx;
        if (xx + 1 >= n && yy + 1 >= m) { D = d; kTerm = -d; Vs.push(cur); break outer; }
      } else cur[0] = -2;
    }
    // Interior k: both candidates' indexes are in range, so no bounds checks.
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const idx = k + d;
      const rm = prev[idx - 2];
      const ad = prev[idx];
      const canRm = rm !== -2 && rm + 1 < n;
      const canAd = ad !== -2 && ad - k < m;
      if (!canRm && !canAd) { cur[idx] = -2; continue; }
      // Deletion wins the tie, exactly as the reference's byDeletion >= byInsertion.
      let xx = canRm && (!canAd || rm + 1 >= ad) ? rm + 1 : ad;
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[ao + xx + 1] === b[bo + yy + 1]) { xx++; yy++; }
      cur[idx] = xx;
      if (xx + 1 >= n && yy + 1 >= m) { D = d; kTerm = k; Vs.push(cur); break outer; }
    }
    // Edge k = d: only a deletion candidate, from prev[prevLen - 1].
    {
      const rm = prev[prevLen - 1];
      if (rm !== -2 && rm + 1 < n) {
        let xx = rm + 1;
        let yy = xx - d;
        while (xx + 1 < n && yy + 1 < m && a[ao + xx + 1] === b[bo + yy + 1]) { xx++; yy++; }
        cur[2 * d] = xx;
        if (xx + 1 >= n && yy + 1 >= m) { D = d; kTerm = d; Vs.push(cur); break outer; }
      } else cur[2 * d] = -2;
    }
    Vs.push(cur);
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (n-1, m-1): at each d, the step into (x, y) came from the
  // deletion candidate or the insertion candidate by the same comparison the
  // forward search used, and the snake before it is the run of equal lines
  // from the step's landing point to (x, y).
  const ops = [];
  x = n - 1;
  y = m - 1;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const prev = Vs[d - 1];
    const prevLen = prev.length;
    const ri = (k - 1) + (d - 1);
    const ai = (k + 1) + (d - 1);
    const rm = ri >= 0 && ri < prevLen ? prev[ri] : -2;
    const ad = ai >= 0 && ai < prevLen ? prev[ai] : -2;
    const canRm = rm !== -2 && rm + 1 < n;
    const canAd = ad !== -2 && ad - k < m;
    if (canRm && (!canAd || rm + 1 >= ad)) {
      const xe = rm + 1;
      const snake = x - xe;
      if (snake > 0) ops.push([KEEP, snake]);
      ops.push([DELETE, 1]);
      x = rm;
      y = rm - (k - 1);
    } else {
      const xe = ad;
      const snake = x - xe;
      if (snake > 0) ops.push([KEEP, snake]);
      ops.push([INSERT, 1]);
      x = ad;
      y = ad - (k + 1);
    }
  }
  if (x + 1 > 0) ops.push([KEEP, x + 1]);
  ops.reverse();

  const runs = [];
  for (const [kind, count] of ops) {
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, part, hasNL) {
  return hasNL ? `${op}${part}\n` : `${op}${part}\n%\n`;
}

/** make.fun's own patch of oldText into newText, as one string. */
function diffPatch(oldText, newText) {
  const aParts = oldText.split('\n');
  const bParts = newText.split('\n');
  const n = lineCount(oldText, aParts);
  const m = lineCount(newText, bParts);

  // Intern lines to ids: one id per distinct line text, split by whether the
  // line ends in "\n" (a bare last line is a different line from the same text
  // with a newline). Two maps, so no composite key string is ever built.
  const mapNL = new Map();
  const mapBare = new Map();
  let nextId = 0;
  const intern = (part, hasNL) => {
    const map = hasNL ? mapNL : mapBare;
    let id = map.get(part);
    if (id === undefined) { id = nextId++; map.set(part, id); }
    return id;
  };
  const a = new Int32Array(n);
  for (let i = 0; i < n; i++) a[i] = intern(aParts[i], i < aParts.length - 1);
  const b = new Int32Array(m);
  for (let i = 0; i < m; i++) b[i] = intern(bParts[i], i < bParts.length - 1);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  const pn = n < m ? n : m;
  while (prefix < pn && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...myersRuns(a, prefix, n - prefix - suffix, b, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const aLast = aParts.length - 1;
  const bLast = bParts.length - 1;
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aParts[at], at < aLast));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aParts[c.o + i], c.o + i < aLast));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bParts[c.p + i], c.p + i < bLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aParts[at], at < aLast));
  }
  return out.join('');
}
