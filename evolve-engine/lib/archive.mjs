import { SCALE, canonical, compare, div, divide, exp, fromQ, hash, ln, mul, record, sorted, toQ } from "./canonical.mjs";
import { combinedId, coordinateWeights } from "./contract.mjs";

export const eliteOrder = (a, b) => b.scalar - a.scalar || a.changedBytes - b.changedBytes || compare(a.artifact, b.artifact);

export function dominates(a, b, ids) {
  return ids.every(id => a[id] >= b[id]) && ids.some(id => a[id] > b[id]);
}

export function frontier(candidates, ids) {
  const vectors = new Map();
  for (const candidate of [...candidates].sort(eliteOrder)) {
    const key = canonical(ids.map(id => candidate.vector[id]));
    if (!vectors.has(key)) vectors.set(key, candidate);
  }
  const pool = [...vectors.values()];
  const front = pool.filter(a => !pool.some(b => dominates(b.vector, a.vector, ids)));
  return { front: sorted(front.map(x => x.artifact)), winners: record(ids.map(id => {
    const max = Math.max(...front.map(x => x.vector[id]));
    return [id, sorted(front.filter(x => x.vector[id] === max).map(x => x.artifact))];
  })) };
}

export function cell(candidate, baseline, config) {
  const { bins } = config.profile;
  const axis = (numerator, denominator) => Math.min(bins - 1,
    Number(BigInt(bins) * BigInt(numerator) / BigInt(denominator)));
  const metrics = config.evaluation.coords.filter(coord => coord.source === "metric");
  const displacement = metrics.length
    ? metrics.reduce((sum, coord) => sum + Math.abs(candidate.vector[coord.id] - baseline.vector[coord.id]), 0)
    : Math.abs(candidate.scalar - baseline.scalar);
  return `${axis(candidate.units.length, Math.max(1, config.scope.length))}:${axis(displacement, Math.max(1, metrics.length) * 1000000)}`;
}

export function emptyArchive(baseline, config) {
  return { baseline, admitted: [baseline], front: [], winners: {}, offspring: {}, usedPairs: [],
    islands: Array.from({ length: config.profile.islands }, (_, id) => ({
      id, residents: [baseline], cells: {}, front: [], winners: {},
    })) };
}

export function rebuild(archive, history, config, migrate = false) {
  const ids = config.evaluation.coords.map(coord => coord.id);
  const baseline = history[archive.baseline];
  const admitted = archive.admitted.map(id => history[id]);
  Object.assign(archive, frontier(admitted, ids));
  const frozen = archive.islands.map(island => [...new Set(island.residents)]);
  if (migrate) {
    const migrants = frozen.map(residents => residents.filter(id => id !== baseline.artifact)
      .map(id => history[id]).sort(eliteOrder)[0]?.artifact);
    migrants.forEach((id, i) => {
      if (id) frozen[(i + 1) % frozen.length].push(id);
    });
  }
  for (const island of archive.islands) {
    const residents = [...new Set(frozen[island.id])].map(id => history[id]);
    Object.assign(island, frontier(residents, ids));
    const winners = new Map();
    for (const candidate of residents.sort(eliteOrder)) {
      const location = cell(candidate, baseline, config);
      if (!winners.has(location)) winners.set(location, candidate.artifact);
    }
    island.cells = record(winners);
    island.residents = sorted(new Set([baseline.artifact, ...winners.values(), ...island.front]));
  }
  return archive;
}

export function admit(archive, history, config, candidate) {
  if (!archive.admitted.includes(candidate.artifact)) {
    archive.admitted.push(candidate.artifact);
    archive.islands[candidate.island].residents.push(candidate.artifact);
  }
  return rebuild(archive, history, config);
}

export function admissionRoute(archive, history, config, candidate, parent) {
  const incumbent = archive.islands[candidate.island].cells[cell(candidate, history[archive.baseline], config)];
  return candidate.scalar > parent.scalar || !incumbent || eliteOrder(candidate, history[incumbent]) < 0 ||
    frontier([...archive.admitted.map(id => history[id]), candidate], config.evaluation.coords.map(x => x.id))
      .front.includes(candidate.artifact);
}

function normalizeWeights(values) {
  const sum = values.reduce((total, value) => total + value, 0n);
  return values.map(value => div(value, sum));
}

export function parentProbabilities(archive, history, config, islandId) {
  const island = archive.islands[islandId];
  const pool = sorted(new Set([archive.baseline, ...Object.values(island.cells), ...island.front])).map(id => history[id]);
  const values = pool.map(x => x.scalar).sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? fromQ(values[middle]) :
    divide(fromQ(values[middle - 1]) + fromQ(values[middle]), 2n);
  const profile = config.profile;
  const discount = pool.map(x => divide(SCALE, 1n + BigInt(archive.offspring[x.artifact] ?? 0)));
  const rank = normalizeWeights(pool.map((x, i) => {
    const position = 1 + pool.filter(y => y.scalar > x.scalar).length;
    return mul(discount[i], exp(-mul(fromQ(profile.rankAlpha), ln(BigInt(position) * SCALE))));
  }));
  const sigmoid = normalizeWeights(pool.map((x, i) =>
    div(discount[i], SCALE + exp(-mul(fromQ(profile.sigmoidLambda), fromQ(x.scalar) - median)))));
  const weights = coordinateWeights(config.evaluation.coords);
  return record(pool.map((x, i) => {
    const coverage = Object.entries(island.winners).reduce((sum, [id, winners]) =>
      sum + (winners.includes(x.artifact) ? divide(weights[id], BigInt(winners.length)) : 0n), 0n);
    const mixture = mul(SCALE - fromQ(profile.coverage), divide(rank[i] + sigmoid[i], 2n)) +
      mul(fromQ(profile.coverage), coverage);
    return [x.artifact, divide(fromQ(profile.uniform), BigInt(pool.length)) +
      mul(SCALE - fromQ(profile.uniform), mixture)];
  }));
}

function ancestors(history, artifact) {
  const distance = new Map([[artifact, 0]]);
  const queue = [artifact];
  for (const id of queue) {
    for (const parent of history[id].parents) {
      if (distance.has(parent)) continue;
      distance.set(parent, distance.get(id) + 1);
      queue.push(parent);
    }
  }
  return distance;
}

export function commonAncestor(history, a, b) {
  const x = ancestors(history, a);
  const y = ancestors(history, b);
  if (x.has(b) || y.has(a)) return null;
  return [...x.keys()].filter(id => y.has(id)).sort((p, q) =>
    Math.max(x.get(p), y.get(p)) - Math.max(x.get(q), y.get(q)) ||
    x.get(p) + y.get(p) - x.get(q) - y.get(q) || compare(p, q))[0] ?? null;
}

export function eligiblePairs(archive, history, config, changedUnits) {
  const weights = coordinateWeights(config.evaluation.coords);
  const used = new Set(archive.usedPairs.map(pair => canonical(pair)));
  const result = [];
  const front = sorted(archive.front);
  for (const [i, a] of front.entries()) {
    for (const b of front.slice(i + 1)) {
      const parents = [a, b];
      if (used.has(canonical(parents))) continue;
      const ancestor = commonAncestor(history, a, b);
      if (!ancestor) continue;
      const base = history[ancestor];
      const x = history[a];
      const y = history[b];
      if (x.scalar < base.scalar || y.scalar < base.scalar) continue;
      const gain = (p, q) => Object.keys(weights).filter(id =>
        p.vector[id] - base.vector[id] >= config.profile.coordGain && p.vector[id] > q.vector[id]);
      const gains = [gain(x, y), gain(y, x)];
      if (gains.some(set => !set.length)) continue;
      const units = [changedUnits(base, x), changedUnits(base, y)];
      if (units.some(set => !set.length) || units[0].some(id => units[1].includes(id))) continue;
      const masses = gains.map(ids => ids.reduce((sum, id) => sum + weights[id], 0n));
      result.push({ parents, ancestor, gains, units, complement: masses[0] < masses[1] ? masses[0] : masses[1],
        scalarSum: x.scalar + y.scalar });
    }
  }
  return result.sort((a, b) => (a.complement > b.complement ? -1 : a.complement < b.complement ? 1 : 0) ||
    b.scalarSum - a.scalarSum || compare(canonical(a.parents), canonical(b.parents)));
}

export function projected(candidate, config) {
  const weights = coordinateWeights(config.evaluation.coords);
  return Object.entries(weights).reduce((sum, [key, weight]) => sum + mul(weight, fromQ(candidate.vector[key])), 0n);
}

export function progress(archive, history, config) {
  const points = archive.admitted.map(id => history[id]).map(candidate =>
    ({ score: candidate.scalar, quality: projected(candidate, config) }));
  points.sort((a, b) => b.score - a.score || (a.quality > b.quality ? -1 : a.quality < b.quality ? 1 : 0));
  let highest = -1n;
  const skyline = points.filter(point => {
    if (point.quality <= highest) return false;
    highest = point.quality;
    return true;
  });
  let previous = 0;
  let sum = 0n;
  for (const point of skyline.reverse()) {
    sum += mul(fromQ(point.score - previous), point.quality);
    previous = point.score;
  }
  return { best: points[0].score, hv: toQ(sum) };
}

export function finalist(archive, history, config) {
  const baseline = history[archive.baseline];
  const endpoint = config.release.endpoint;
  const scalarId = combinedId(config);
  return archive.admitted.filter(id => id !== baseline.artifact).map(id => history[id])
    .filter(candidate => candidate.vector[endpoint] > baseline.vector[endpoint] &&
      (endpoint === scalarId || candidate.scalar >= (config.release.floors[scalarId] ?? 0)))
    .sort((a, b) => b.vector[endpoint] - a.vector[endpoint] ||
      (projected(a, config) > projected(b, config) ? -1 : projected(a, config) < projected(b, config) ? 1 : 0) ||
      a.changedBytes - b.changedBytes || compare(a.artifact, b.artifact))[0] ?? null;
}

export function envelope(parents, baseline, coords) {
  return record(coords.map(({ id }) => [id, Math.max(baseline.vector[id], ...parents.map(parent => parent.vector[id]))]));
}

const priority = { failure: 1, veto: 3, gain: 2, research: 0 };
const retention = (a, b) => priority[a.kind] - priority[b.kind] || Math.min(a.support, 4) - Math.min(b.support, 4) ||
  a.impact - b.impact || a.lastRound - b.lastRound;
const byteLength = value => Buffer.byteLength(canonical(value));
function actionText(text) {
  let bytes = 0;
  let result = "";
  for (const char of text.trim().replace(/\s+/gu, " ")) {
    bytes += Buffer.byteLength(char);
    if (bytes > 240) break;
    result += char;
  }
  return result;
}

/** Rebuild from the durable evidence ledger so eviction never resets lifetime support. */
export function distill(events) {
  const index = new Map();
  for (const { kind, unit, signal, action: raw, evidence, round, impact } of events) {
    if (!Object.hasOwn(priority, kind) || typeof raw !== "string" || !raw.trim()) continue;
    const action = actionText(raw);
    const key = hash("lesson", [kind, unit, signal, action]);
    const item = index.get(key) ?? { key, kind, unit, signal, action, ids: new Set(), lastRound: 0, impact: 0 };
    item.ids.delete(evidence);
    item.ids.add(evidence);
    item.lastRound = Math.max(item.lastRound, round);
    item.impact = Math.max(item.impact, impact);
    index.set(key, item);
  }
  const lessons = [...index.values()].map(({ ids, ...item }) => ({
    ...item, evidence: [...ids].slice(-3), support: ids.size,
  })).sort((a, b) => retention(b, a) || compare(a.key, b.key));
  while (lessons.length > 12 || byteLength(lessons) > 3072) lessons.pop();
  return lessons;
}

export function scratchpad(lessons, units) {
  const ordered = [...lessons].sort((a, b) => Number(units.includes(b.unit)) - Number(units.includes(a.unit)) ||
    retention(b, a) || compare(a.key, b.key));
  const selected = [];
  for (const item of ordered) {
    if (byteLength([...selected, item]) > 1536) break;
    selected.push(item);
  }
  return selected;
}
