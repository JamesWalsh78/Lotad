import { CARDS, POINT_COLOURS, WIN_POINTS } from "./cards.js";

const negative = new Set(["gruffnut", "crackorn", "minimite", "magmax"]);
const positive = new Set(["toadl", "glintine", "sombribbit"]);
const locked = new Set(["crackorn", "magmax"]);

export function towerBoard(seat) {
  const bases = [1, 2].map(number => `p${seat}-${number}`);
  const board = { seat, bases, nextId: 0, nodes: {} };
  bases.forEach((id, index) => {
    board.nodes[id] = stack(id, `Tower ${index + 1}`);
  });
  return board;
}

function stack(id, label, cards = []) {
  return { id, label, kind: "stack", cards, lower: [], upper: [], closed: false };
}

export function unit(card, copy = null) {
  return { kind: card.kind, cards: [card], copy };
}

export function openTower(node) {
  return !!node && node.kind === "stack" && !node.closed && !node.upper.length &&
    !locked.has(node.cards.at(-1)?.kind);
}

export function placementPoints(board) {
  return Object.values(board.nodes).filter(node => node.kind === "stack" && !node.closed && !node.upper.length);
}

export function isLocked(node) {
  return locked.has(node.cards.at(-1)?.kind);
}

export function component(board, id) {
  const seen = new Set();
  const queue = [id];
  while (queue.length) {
    const next = queue.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    const node = board.nodes[next];
    queue.push(...node.lower, ...node.upper);
  }
  return seen;
}

function origin(board, id) {
  const connected = component(board, id);
  const bases = board.bases.filter(base => connected.has(base));
  return { tower: id, bases, structured: connected.size > 1 };
}

function discardUnits(board, id, units, effects) {
  if (units.length) effects.discard(units.flatMap(entry => entry.cards), board.seat, origin(board, id));
}

export function takeUnits(board, id, start, effects) {
  const node = board.nodes[id];
  const removed = node.cards.splice(start);
  discardUnits(board, id, removed, effects);
  return removed.length;
}

function descendants(board, id) {
  const seen = new Set();
  const queue = [id];
  while (queue.length) {
    const next = queue.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...board.nodes[next].upper);
  }
  return seen;
}

function removeNodes(board, ids, effects) {
  for (const id of ids) discardUnits(board, id, board.nodes[id].cards, effects);
  for (const id of ids) {
    const node = board.nodes[id];
    for (const lower of node.lower) board.nodes[lower].upper = board.nodes[lower].upper.filter(upper => upper !== id);
    for (const upper of node.upper) board.nodes[upper].lower = board.nodes[upper].lower.filter(lower => lower !== id);
    if (board.bases.includes(id)) board.nodes[id] = stack(id, node.label);
    else delete board.nodes[id];
  }
}

function detachAbove(board, id, effects) {
  removeNodes(board, descendants(board, id), effects);
}

export function destroyComponent(board, id, effects) {
  removeNodes(board, component(board, id), effects);
}

export function resetTowers(board, effects) {
  removeNodes(board, new Set(Object.keys(board.nodes)), effects);
}

function blocker(entry) {
  return positive.has(entry.kind) || negative.has(entry.kind);
}

function side(entry) {
  const colour = CARDS[entry.kind].colour;
  return colour === "Black" || colour === "Brown" ? colour : null;
}

function opposing(cards) {
  const first = cards.map(side).find(Boolean);
  return !!first && cards.some(entry => {
    const colour = side(entry);
    return colour && colour !== first;
  });
}

function closeBranch(board, junction, branchId, effects) {
  const branch = board.nodes[branchId];
  takeUnits(board, branchId, 0, effects);
  if (branch.upper.length) detachAbove(board, branch.upper[0], effects);
  branch.closed = true;
  if (junction.upper.every(id => board.nodes[id].closed)) detachAbove(board, junction.id, effects);
}

function clearToBoundary(board, id, index, effects) {
  const node = board.nodes[id];
  if (index >= 0 || !node.lower.length) {
    takeUnits(board, id, Math.max(0, index), effects);
    return;
  }
  const boundary = board.nodes[node.lower[0]];
  if (boundary.kind === "join") detachAbove(board, boundary.id, effects);
  else closeBranch(board, boundary, id, effects);
}

function resolveConflict(board, id, effects) {
  const node = board.nodes[id];
  const boundary = node.cards.findLastIndex(blocker);
  if (!opposing(node.cards.slice(boundary + 1))) return;
  effects.log("conflict", `Black and Brown conflicted in ${effects.label(board, id)}.`, id);
  clearToBoundary(board, id, boundary, effects);
}

function transformation(below, above) {
  if (below?.kind === "gruffnut" && ["gruffnut", "glintine"].includes(above?.kind)) return "crackorn";
  if (below?.kind === "minimite" && ["minimite", "glintine"].includes(above?.kind)) return "magmax";
  return null;
}

function transformPair(board, node, index, effects) {
  const below = node.cards[index];
  const above = node.cards[index + 1];
  const evolved = transformation(below, above);
  if (!evolved) return false;
  node.cards.splice(index, 2, { kind: evolved, cards: [...below.cards, ...above.cards], copy: null });
  effects.log("transform", `The pair formed ${CARDS[evolved].name} in ${effects.label(board, node.id)}.`, node.id);
  return true;
}

export function placeCharacter(board, id, card, effects, { check = true } = {}) {
  const node = board.nodes[id];
  const below = node.cards.at(-1);
  const copy = card.kind === "glintine" && below
    && (POINT_COLOURS.includes(CARDS[below.kind].colour) || below.kind === "toadl") ? below.kind : null;
  node.cards.push(unit(card, copy));
  if (!transformPair(board, node, node.cards.length - 2, effects)) {
    if (copy) effects.log("transform", `Glintine copied ${CARDS[copy].name} in ${effects.label(board, id)}.`, id);
    resolveConflict(board, id, effects);
  }
  if (check) effects.check();
}

function newId(board) {
  return `p${board.seat}-s${++board.nextId}`;
}

export function findPhysical(board, physicalId) {
  for (const node of Object.values(board.nodes)) {
    const index = node.cards.findIndex(entry => entry.cards.some(card => card.id === physicalId));
    if (index !== -1) return { node, index };
  }
  return null;
}

export function joinOptions(board, id) {
  const connected = component(board, id);
  return placementPoints(board).filter(node => !connected.has(node.id) && openTower(node));
}

export function makeJunction(board, physicalId, kind, partner, effects) {
  const { node, index } = findPhysical(board, physicalId);
  const [sombribbit, ...upperCards] = node.cards.splice(index);
  const junctionId = newId(board);
  const lower = kind === "join" ? [node.id, partner] : [node.id];
  const junction = { id: junctionId, label: "Sombribbit", kind, cards: [sombribbit], lower, upper: [], closed: false };
  board.nodes[junctionId] = junction;
  for (const id of lower) board.nodes[id].upper.push(junctionId);
  const labels = kind === "join" ? ["Joined tower"] : [node.label + " left branch", node.label + " right branch"];
  for (const [index, label] of labels.entries()) {
    const id = newId(board);
    const upper = stack(id, label, index ? [] : upperCards);
    upper.lower.push(junctionId);
    board.nodes[id] = upper;
    junction.upper.push(id);
  }
  effects.log(kind, `Sombribbit ${kind === "join" ? "joined two towers" : "opened two branches"} for ${effects.playerName(board.seat)}.`, junction.upper[0]);
  effects.check();
}

export function magneticTarget(players, nominated) {
  const slots = players.flatMap(player => clockSlots(player.board));
  const start = slots.findIndex(slot => slot.id === nominated);
  const ordered = start > 0 ? [...slots.slice(start), ...slots.slice(0, start)] : slots;
  for (const magnet of ["magmax", "minimite"]) {
    for (const slot of ordered) {
      for (const node of slot.path.toReversed()) {
        const index = node.cards.findLastIndex(entry => entry.kind === magnet);
        if (index !== -1) return { id: node.id, index, magnet };
      }
    }
  }
  return null;
}

function clockSlots(board) {
  function walk(id, path, from) {
    const node = board.nodes[id];
    if (node.closed) return [];
    // A joined upper section occupies the slot of the tower that received Sombribbit.
    if (node.kind === "join" && node.lower[0] !== from) return [{ id: from, path }];
    const next = [...path, node];
    return node.upper.length ? node.upper.flatMap(upper => walk(upper, next, id)) : [{ id, path: next }];
  }
  return board.bases.flatMap(base => walk(base, [], null));
}

export function detonate(board, id, red, magnet, effects) {
  const node = board.nodes[id];
  effects.discard([red], board.seat, origin(board, id));
  effects.log("explosion", `${CARDS[red.kind].name} exploded in ${effects.label(board, id)}.`, id);
  if (red.kind === "detenorb") {
    destroyComponent(board, id, effects);
  } else if (!magnet) {
    clearToBoundary(board, id, node.cards.findLastIndex(blocker), effects);
  } else {
    const junction = board.nodes[node.upper[0]];
    takeUnits(board, id, junction?.kind === "join" ? 0 : magnet.index, effects);
    if (junction) detachAbove(board, junction.id, effects);
  }
  effects.check();
}

export function repellentTargets(board) {
  return Object.values(board.nodes).flatMap(node => node.cards.flatMap((entry, index) =>
    negative.has(entry.kind) ? [{ tower: node.id, index, kind: entry.kind, cost: locked.has(entry.kind) ? 2 : 1 }] : []
  ));
}

export function repel(board, target, effects) {
  const node = board.nodes[target.tower];
  const [removed] = node.cards.splice(target.index, 1);
  discardUnits(board, node.id, [removed], effects);
  const lastLowerBlocker = node.cards.slice(0, target.index).findLastIndex(blocker);
  const firstUpperBlocker = node.cards.findIndex((entry, index) => index >= target.index && blocker(entry));
  const exposed = node.cards.slice(lastLowerBlocker + 1, firstUpperBlocker < 0 ? undefined : firstUpperBlocker);
  if (opposing(exposed)) {
    effects.log("conflict", `Repellent exposed a conflict in ${effects.label(board, node.id)}.`, node.id);
    takeUnits(board, node.id, target.index, effects);
  } else {
    transformPair(board, node, target.index - 1, effects);
  }
  effects.check();
}

function emptyScores() {
  return { Black: 0, Brown: 0, White: 0, toadlPair: false, endsInToadl: false };
}

export function scoring(board, id, trace = false) {
  const node = board.nodes[id];
  const scores = emptyScores();
  const cards = trace ? { Black: [], Brown: [], White: [], toadl: [] } : null;
  for (const lower of node.lower) {
    const below = scoring(board, lower, trace);
    for (const colour of POINT_COLOURS) {
      scores[colour] += below[colour];
      if (cards) cards[colour].push(...below.cards[colour]);
    }
    if (cards && !cards.toadl.length) cards.toadl = below.cards.toadl;
    scores.toadlPair ||= below.toadlPair;
    scores.endsInToadl = below.endsInToadl;
  }
  for (const entry of node.cards) {
    if (negative.has(entry.kind)) {
      for (const colour of POINT_COLOURS) {
        scores[colour] = 0;
        if (cards) cards[colour] = [];
      }
    }
    const points = CARDS[entry.copy ?? entry.kind];
    if (POINT_COLOURS.includes(points.colour)) {
      scores[points.colour] += points.value;
      if (cards) cards[points.colour].push({ kind: entry.kind, copy: entry.copy, points: points.value });
    }
    const pair = scores.endsInToadl && (entry.kind === "toadl" || entry.copy === "toadl");
    if (pair && cards && !cards.toadl.length) cards.toadl = [{ kind: "toadl" }, { kind: entry.kind, copy: entry.copy }];
    scores.toadlPair ||= pair;
    scores.endsInToadl = entry.kind === "toadl";
  }
  if (cards) scores.cards = cards;
  return scores;
}

export function winningTower(board) {
  for (const node of placementPoints(board)) {
    const score = scoring(board, node.id);
    if (score.toadlPair) return { condition: "Toadl pair", tower: node.id };
    const colour = POINT_COLOURS.find(candidate => score[candidate] >= WIN_POINTS[candidate]);
    if (colour) return { condition: `${colour} ${score[colour]}`, tower: node.id };
  }
  return null;
}

export function winningLine(board, { tower, condition }) {
  const { cards } = scoring(board, tower, true);
  if (condition === "Toadl pair") {
    return { theme: cards.toadl.some(card => card.copy === "toadl") ? "toadl-glintine" : "toadl", cards: cards.toadl };
  }
  const colour = POINT_COLOURS.find(colour => condition.startsWith(colour));
  return { theme: colour.toLowerCase(), cards: cards[colour] };
}
