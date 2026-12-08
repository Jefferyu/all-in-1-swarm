import { canonical, compare, requireThat, utf8 } from "./canonical.mjs";

export function lines(bytes) {
  const result = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 10) {
      result.push(bytes.subarray(start, i + 1));
      start = i + 1;
    }
  }
  if (start < bytes.length) result.push(bytes.subarray(start));
  return result;
}

/** LCS with deterministic deletion ties. Positions are consumed baseline/result lines. */
export function editScript(before, after) {
  const a = lines(before);
  const b = lines(after);
  const width = b.length + 1;
  const prefix = [];
  let begin = 0;
  while (begin < a.length && begin < b.length && a[begin].equals(b[begin])) {
    prefix.push({ sign: " ", bytes: a[begin], old: begin, next: begin });
    begin++;
  }
  const height = a.length - begin + 1;
  const stride = width - begin;
  requireThat(height * stride <= 32_000_000, "DIFF_COMPLEXITY_LIMIT");
  const table = new Uint32Array(height * stride);
  const index = (i, j) => (i - begin) * stride + j - begin;
  for (let i = a.length - 1; i >= begin; i--) {
    for (let j = b.length - 1; j >= begin; j--) {
      table[index(i, j)] = a[i].equals(b[j]) ? 1 + table[index(i + 1, j + 1)] :
        Math.max(table[index(i + 1, j)], table[index(i, j + 1)]);
    }
  }
  let i = begin;
  let j = begin;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].equals(b[j])) {
      prefix.push({ sign: " ", bytes: a[i], old: i++, next: j++ });
    } else if (i < a.length && (j === b.length || table[index(i + 1, j)] >= table[index(i, j + 1)])) {
      prefix.push({ sign: "-", bytes: a[i], old: i++, next: j });
    } else {
      prefix.push({ sign: "+", bytes: b[j], old: i, next: j++ });
    }
  }
  return prefix;
}
export const edits = script => script.filter(row => row.sign !== " ");
export const changedBytes = script => edits(script).reduce((sum, row) => sum + row.bytes.length, 0);

export function unified(changes, context = 3) {
  const chunks = [];
  for (const { path, before, after, script = editScript(before ?? Buffer.alloc(0), after ?? Buffer.alloc(0)) }
    of [...changes].sort((a, b) => compare(a.path, b.path))) {
    requireThat(!/[\r\n]/.test(path), "INVALID_PATH");
    chunks.push(`--- ${before === null ? "/dev/null" : `a/${path}`}\n+++ ${after === null ? "/dev/null" : `b/${path}`}\n`);
    const hunks = [];
    script.forEach(({ sign }, i) => {
      if (sign === " ") return;
      const start = Math.max(0, i - context);
      const end = Math.min(script.length, i + context + 1);
      const last = hunks.at(-1);
      if (last && start <= last[1]) last[1] = end;
      else hunks.push([start, end]);
    });
    for (const [start, end] of hunks) {
      const rows = script.slice(start, end);
      const oldCount = rows.filter(row => row.sign !== "+").length;
      const newCount = rows.filter(row => row.sign !== "-").length;
      chunks.push(`@@ -${rows[0].old + Number(oldCount > 0)},${oldCount} +${rows[0].next + Number(newCount > 0)},${newCount} @@\n`);
      for (const row of rows) {
        chunks.push(row.sign, utf8(row.bytes));
        if (row.bytes.at(-1) !== 10) chunks.push("\n\\ No newline at end of file\n");
      }
    }
  }
  return chunks.join("");
}

export const tokenize = text => text.match(/[A-Za-z_][A-Za-z_0-9]*|[0-9]+|[^\s]/gu) ?? [];
export const editRecords = (unit, script) => edits(script)
  .map(row => canonical([unit, row.old, row.sign, tokenize(utf8(row.bytes))]));
