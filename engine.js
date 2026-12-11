import { CARDS, CATALOG, DEFAULT_COUNTS, isRed } from "./cards.js";
import {
  towerBoard, unit, openTower, placementPoints, winningTower, scoring, isLocked,
  placeCharacter, findPhysical, joinOptions, makeJunction, magneticTarget, detonate,
  repellentTargets, repel, resetTowers
} from "./towers.js";

const nextSeat = (state, seat = state.active) => (seat + 1) % state.players.length;
const playerName = (state, seat) => state.players[seat].name;
const isCharacter = card => card && CARDS[card.kind].type === "character";
const current = state => state.players[state.active];
const pointsFor = (state, seat) => placementPoints(state.players[seat].board).filter(openTower);
const ownTargets = state => pointsFor(state, state.active).map(node => node.id);

function requireRule(condition, message) {
  if (!condition) throw new Error(message);
}

function createCardFactory() {
  let id = 0;
  return kind => {
    requireRule(Object.hasOwn(CARDS, kind), `Unknown card ${kind}.`);
    return { id: ++id, kind };
  };
}

function shuffle(cards, random) {
  for (let index = cards.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [cards[index], cards[other]] = [cards[other], cards[index]];
  }
  return cards;
}

function initialState(names, startingPlayer) {
  requireRule(Array.isArray(names) && names.length >= 2 && names.length <= 4, "Choose two to four players.");
  requireRule(Number.isInteger(startingPlayer) && startingPlayer >= 0 && startingPlayer < names.length, "Invalid starting player.");
  return {
    players: names.map((name, seat) => ({ seat, name: String(name).trim() || `Player ${seat + 1}`,
      board: towerBoard(seat), hand: [] })),
    active: startingPlayer,
    starter: startingPlayer,
    phase: "setup",
    deck: [],
    discard: [],
    pending: null,
    nomination: null,
    finalDestination: null,
    retaliation: null,
    nextRetaliation: null,
    itemUsed: false,
    recentDiscards: [],
    actionDiscards: [],
    setupQueue: [],
    setupSeat: null,
    junction: null,
    rebuildLeft: 0,
    winner: null,
    log: [],
    sequence: 0
  };
}

function addLog(state, type, message, tower = null) {
  state.log.push({ id: ++state.sequence, type, message, tower });
  if (state.log.length > 100) state.log.shift();
}

function locate(state, id) {
  for (const player of state.players) {
    const node = player.board.nodes[id];
    if (node) return { board: player.board, node, seat: player.seat };
  }
  return null;
}

function checkWin(state) {
  if (state.winner) return;
  for (const player of state.players) {
    const result = winningTower(player.board);
    if (!result) continue;
    state.winner = { seat: player.seat, ...result };
    state.phase = "won";
    addLog(state, "victory", `${player.name} won with ${result.condition}.`, result.tower);
    break;
  }
}

function effects(state) {
  return {
    label: (board, id) => `${playerName(state, board.seat)}’s ${board.nodes[id].label}`,
    playerName: seat => playerName(state, seat),
    log: (type, message, tower) => addLog(state, type, message, tower),
    check: () => checkWin(state),
    discard: (cards, seat, origin) => {
      state.discard.push(...cards);
      if (origin) for (const card of cards) {
        state.recentDiscards.push({ id: card.id, seat, ...origin });
        state.actionDiscards.push({ id: card.id, kind: card.kind, tower: origin.tower });
      }
    }
  };
}

function replenish(state, random) {
  if (!state.deck.length && state.discard.length) {
    state.deck = shuffle(state.discard.splice(0), random);
    state.recentDiscards = [];
    addLog(state, "recycle", "The discard pile was shuffled into the deck.");
  }
  return state.deck[0] ?? null;
}

function normalTargets(state) {
  const seats = new Set([state.active, nextSeat(state)]);
  if (state.retaliation !== null) seats.add(state.retaliation);
  return [...seats].flatMap(seat => pointsFor(state, seat).map(node => node.id));
}

function clearChoice(state) {
  state.pending = null;
}

function finishResolution(state, resume, random) {
  if (state.winner) return;
  if (resume === "setup") {
    advanceSetup(state, random, false);
  } else if (resume === "rebuild") {
    if (state.rebuildLeft && replenish(state, random) &&
        (!isCharacter(state.deck[0]) || ownTargets(state).length)) {
      state.phase = "rebuild";
    } else {
      state.rebuildLeft = 0;
      state.phase = "end";
    }
  } else {
    state.phase = "end";
  }
}

function askJunction(state, seat, card, resume) {
  state.junction = { seat, id: card.id, resume };
  state.phase = "junction";
}

function resolveCharacter(state, card, target, resume, random, { setup = false, force = false } = {}) {
  const dest = locate(state, target);
  state.finalDestination = target;
  if (force && dest.seat !== state.active) {
    const kind = dest.seat === nextSeat(state) ? "force" : "retaliation";
    addLog(state, kind, `${current(state).name} ${kind === "force" ? "forced a draw onto" : "retaliated against"} ${playerName(state, dest.seat)}.`, target);
    if (dest.seat === nextSeat(state)) state.nextRetaliation = state.active;
  }
  if (isRed(card.kind)) {
    const magnet = magneticTarget(state.players, target);
    const final = magnet ? locate(state, magnet.id) : dest;
    if (magnet) {
      state.finalDestination = magnet.id;
      addLog(state, "magnet", `${CARDS[magnet.magnet].name} attracted ${CARDS[card.kind].name} to ${effects(state).label(final.board, final.node.id)}.`, final.node.id);
    }
    detonate(final.board, final.node.id, card, magnet, effects(state));
  } else {
    addLog(state, "place", `${CARDS[card.kind].name} went onto ${effects(state).label(dest.board, target)}.`, target);
    placeCharacter(dest.board, target, card, effects(state), { check: card.kind !== "sombribbit" });
    if (card.kind === "sombribbit" && !setup) {
      askJunction(state, dest.seat, card, resume);
      return;
    }
  }
  if (!setup) finishResolution(state, resume, random);
}

function giveItem(state, card, seat, type = "draw") {
  state.players[seat].hand.push(card);
  const message = type === "delivery"
    ? `${current(state).name} delivered an item to ${playerName(state, seat)}.`
    : `${playerName(state, seat)} took an item into their hand.`;
  addLog(state, type, message);
}

function deal(state, random) {
  // Setup reserves items in the deck and preserves the relative order of the remaining cards.
  for (let seat = 0; seat < state.players.length && !state.winner; seat++) {
    for (const base of state.players[seat].board.bases) {
      const index = state.deck.findIndex(isCharacter);
      if (index < 0) break;
      const [card] = state.deck.splice(index, 1);
      resolveCharacter(state, card, base, "setup", random, { setup: true });
      if (state.winner) break;
    }
  }
  state.setupQueue = state.players.map(player => player.seat);
  advanceSetup(state, random);
}

function combinationOptions(state, seat) {
  const board = state.players[seat].board;
  const [a, b] = board.bases;
  return [[a, b], [b, a]].filter(([from, to]) => {
    const source = board.nodes[from];
    return source.cards.length === 1 && !source.upper.length && board.nodes[to].cards.length === 1 && openTower(board.nodes[to]);
  });
}

function setupJunction(state, seat) {
  const board = state.players[seat].board;
  for (const node of Object.values(board.nodes)) {
    if (node.kind !== "stack") continue;
    const entry = node.cards.find(card => card.kind === "sombribbit");
    if (entry) return entry.cards[0];
  }
  return null;
}

function advanceSetup(state, random, offerCombination = true) {
  if (state.winner) return;
  while (state.setupQueue.length) {
    const seat = state.setupQueue[0];
    state.setupSeat = seat;
    if (offerCombination && combinationOptions(state, seat).length) {
      state.phase = "combine";
      return;
    }
    const sombribbit = setupJunction(state, seat);
    if (sombribbit) {
      askJunction(state, seat, sombribbit, "setup");
      return;
    }
    state.setupQueue.shift();
    offerCombination = true;
  }
  state.setupSeat = null;
  beginTurn(state, random);
}

function beginTurn(state, random) {
  state.itemUsed = false;
  state.pending = null;
  state.nomination = null;
  state.finalDestination = null;
  state.nextRetaliation = null;
  state.recentDiscards = [];
  if (!replenish(state, random)) {
    state.phase = "exhausted";
    addLog(state, "end", "The deck and discard are empty.");
    return;
  }
  state.phase = "draw";
  addLog(state, "turn", `${current(state).name}’s turn.`);
}

function privateViewer(state) {
  if (state.phase === "combine") return state.setupSeat;
  if (state.phase === "junction") return state.junction.seat;
  if (state.phase === "won" || state.phase === "exhausted") return null;
  return state.active;
}

function draw(state, target, random) {
  const { phase } = state;
  const next = replenish(state, random);
  const isNormal = phase === "draw";
  const targets = isNormal ? normalTargets(state) : ownTargets(state);
  if (!next || (isCharacter(next) && !targets.length)) {
    requireRule(!target, "No tower is available for this draw.");
    addLog(state, "skip", `${current(state).name} skipped the character draw because no eligible tower was available.`);
    finishResolution(state, "end", random);
    return;
  }
  requireRule(isCharacter(next) ? targets.includes(target) : !target, "Choose an eligible tower for a character draw.");
  const card = state.deck.shift();
  state.recentDiscards = [];
  if (phase === "rebuild") state.rebuildLeft--;
  if (!isNormal) {
    if (isCharacter(card)) resolveCharacter(state, card, target, phase, random);
    else {
      giveItem(state, card, state.active);
      finishResolution(state, phase, random);
    }
    return;
  }
  state.nomination = target ?? null;
  state.pending = card;
  state.phase = "before";
  if (isCharacter(card)) addLog(state, "draw", `${current(state).name} drew ${CARDS[card.kind].name}.`, target);
}

function resolveDraw(state, random, target = state.nomination, force = true) {
  const card = state.pending;
  clearChoice(state);
  if (isCharacter(card)) resolveCharacter(state, card, target, "end", random, { force });
  else {
    giveItem(state, card, state.active);
    finishResolution(state, "end", random);
  }
}

function returnDraw(state, random) {
  effects(state).discard([state.pending]);
  clearChoice(state);
  const next = replenish(state, random);
  if (!next) {
    finishResolution(state, "end", random);
    return;
  }
  if (isCharacter(next) && !state.nomination) {
    if (ownTargets(state).length) state.phase = "return-target";
    else finishResolution(state, "end", random);
    return;
  }
  state.pending = state.deck.shift();
  resolveDraw(state, random);
}

function reviveOptions(state) {
  const discarded = new Map(state.discard.map(card => [card.id, card]));
  const targets = new Set(ownTargets(state));
  return state.recentDiscards.flatMap(entry => {
    const card = discarded.get(entry.id);
    if (!isCharacter(card) || entry.seat !== state.active) return [];
    const origins = entry.structured ? entry.bases : [entry.tower];
    return origins.filter(tower => targets.has(tower)).map(tower => ({ id: card.id, kind: card.kind, tower }));
  });
}

function availableItems(state) {
  if (state.itemUsed || !["before", "end"].includes(state.phase)) return [];
  const hand = current(state).hand;
  const kinds = new Set(hand.map(card => card.kind));
  const result = [];
  const before = state.phase === "before";
  const character = isCharacter(state.pending);
  const own = ownTargets(state);
  if (before && character && kinds.has("switch")) {
    const targets = own.filter(id => id !== state.nomination);
    if (targets.length) result.push({ kind: "switch", targets });
  }
  if (before && kinds.has("return")) result.push({ kind: "return" });
  if (before && kinds.has("delivery")) {
    if (character) {
      const targets = state.players.flatMap(player => pointsFor(state, player.seat)).map(node => node.id);
      if (targets.length) result.push({ kind: "delivery", targets });
    } else {
      result.push({ kind: "delivery", seats: state.players.map(player => player.seat).filter(seat => seat !== state.active) });
    }
  }
  if (!before && kinds.has("revive")) {
    const targets = reviveOptions(state);
    if (targets.length) result.push({ kind: "revive", targets });
  }
  if (!before && kinds.has("rebuild")) result.push({ kind: "rebuild" });
  if (!before && kinds.has("inspect") && state.deck.length) result.push({ kind: "inspect" });
  if (!before && kinds.has("repellent")) {
    const quantity = hand.filter(card => card.kind === "repellent").length;
    const targets = repellentTargets(current(state).board).filter(target => target.cost <= quantity);
    if (targets.length) result.push({ kind: "repellent", targets });
  }
  return result;
}

function spendItem(state, kind, cost = 1) {
  for (let copy = 0; copy < cost; copy++) {
    const hand = current(state).hand;
    const index = hand.findIndex(card => card.kind === kind);
    effects(state).discard(hand.splice(index, 1));
  }
  state.itemUsed = true;
  addLog(state, "item", `${current(state).name} played ${cost === 2 ? "Max Repellent" : CARDS[kind].name}.`);
}

function playItem(state, action, random) {
  const { kind, target, seat, id, index } = action;
  const option = availableItems(state).find(item => item.kind === kind);
  requireRule(option, "This item is unavailable during the current phase.");
  let chosen;
  if (kind === "revive") {
    chosen = option.targets.find(candidate => candidate.id === id && candidate.tower === target);
    requireRule(chosen, "Choose an eligible character and original tower to revive.");
  } else if (kind === "repellent") {
    chosen = option.targets.find(candidate => candidate.tower === target && candidate.index === index);
    requireRule(chosen, "Choose one eligible negative blocker to remove.");
  } else if (option.targets) {
    requireRule(option.targets.includes(target), "Choose an eligible destination tower.");
  } else if (option.seats) {
    requireRule(option.seats.includes(seat), "Choose another player to receive the item.");
  }
  spendItem(state, kind, chosen?.cost ?? 1);
  switch (kind) {
    case "switch":
      resolveDraw(state, random, target, false);
      break;
    case "return":
      returnDraw(state, random);
      break;
    case "delivery":
      if (isCharacter(state.pending)) resolveDraw(state, random, target, false);
      else {
        giveItem(state, state.pending, seat, "delivery");
        clearChoice(state);
        finishResolution(state, "end", random);
      }
      break;
    case "revive": {
      const at = state.discard.findIndex(card => card.id === id);
      const [card] = state.discard.splice(at, 1);
      state.recentDiscards = [];
      resolveCharacter(state, card, target, "end", random);
      break;
    }
    case "rebuild":
      resetTowers(current(state).board, effects(state));
      state.rebuildLeft = 5;
      finishResolution(state, "rebuild", random);
      break;
    case "inspect":
      state.phase = "inspect";
      break;
    case "repellent":
      repel(current(state).board, chosen, effects(state));
      break;
  }
}

function setInspectionOrder(state, ids) {
  const top = state.deck.slice(0, 3);
  requireRule(Array.isArray(ids) && ids.length === top.length && new Set(ids).size === top.length &&
    ids.every(id => top.some(card => card.id === id)), "The new order must contain each inspected card exactly once.");
  state.deck.splice(0, top.length, ...ids.map(id => top.find(card => card.id === id)));
  state.phase = "end";
  addLog(state, "inspect", `${current(state).name} finished inspecting the deck.`);
}

function combine(state, action, random) {
  const seat = state.setupSeat;
  if (action.type === "combine") {
    const { from, target } = action;
    requireRule(combinationOptions(state, seat).some(pair => pair[0] === from && pair[1] === target), "Choose an eligible setup combination.");
    const board = state.players[seat].board;
    const [moving] = board.nodes[from].cards.pop().cards;
    addLog(state, "place", `${playerName(state, seat)} combined their starting cards.`, target);
    placeCharacter(board, target, moving, effects(state), { check: moving.kind !== "sombribbit" });
  }
  advanceSetup(state, random, false);
}

function selectJunction(state, action, random) {
  const { seat, id, resume } = state.junction;
  const board = state.players[seat].board;
  const location = findPhysical(board, id);
  requireRule(action.mode === "split" || (action.mode === "join" &&
    joinOptions(board, location.node.id).some(node => node.id === action.target)), "Choose an eligible Sombribbit connection.");
  state.junction = null;
  makeJunction(board, id, action.mode, action.target, effects(state));
  finishResolution(state, resume, random);
}

function act(state, action, random) {
  requireRule(action && typeof action.type === "string", "Choose a game action.");
  requireRule(!["won", "exhausted"].includes(state.phase), "This game is over.");
  requireRule(action.player === privateViewer(state), "Wait for the player making this decision.");
  const allowed = {
    combine: ["combine", "keep"],
    junction: ["junction"],
    draw: ["draw"],
    before: ["resolve", "item"],
    "return-target": ["draw"],
    end: ["item", "end"],
    rebuild: ["draw"],
    inspect: ["inspect"]
  };
  requireRule(allowed[state.phase]?.includes(action.type), "That action is unavailable in this phase.");
  switch (action.type) {
    case "combine":
    case "keep":
      combine(state, action, random);
      break;
    case "junction":
      selectJunction(state, action, random);
      break;
    case "draw":
      draw(state, action.target, random);
      break;
    case "resolve":
      resolveDraw(state, random);
      break;
    case "item":
      playItem(state, action, random);
      break;
    case "inspect":
      setInspectionOrder(state, action.order);
      break;
    case "end": {
      const retaliation = state.nextRetaliation;
      state.active = nextSeat(state);
      state.retaliation = retaliation;
      beginTurn(state, random);
      break;
    }
  }
}

function privateActions(state) {
  return {
    hand: current(state).hand,
    pending: state.pending,
    items: availableItems(state),
    inspection: state.phase === "inspect" ? state.deck.slice(0, 3) : []
  };
}

function deckAvailability(state) {
  const characters = {};
  let itemCount = 0;
  const possibleItems = new Set(state.players.flatMap(player => player.hand.map(card => card.kind)));
  if (state.pending && !isCharacter(state.pending)) possibleItems.add(state.pending.kind);
  for (const card of state.deck) {
    if (isCharacter(card)) characters[card.kind] = (characters[card.kind] ?? 0) + 1;
    else {
      itemCount++;
      possibleItems.add(card.kind);
    }
  }
  return { characters, itemCount, possibleItems: itemCount ? [...possibleItems].sort() : [] };
}

function publicView(state, viewer) {
  const next = state.deck[0];
  const chooser = privateViewer(state);
  const junction = state.junction;
  const junctionBoard = junction && state.players[junction.seat].board;
  const junctionNode = junction && findPhysical(junctionBoard, junction.id)?.node;
  const canView = viewer !== null && viewer === chooser;
  const choices = canView ? privateActions(state) : { hand: [], items: [], inspection: [], pending: null };
  if (state.phase === "junction" && chooser !== state.active) choices.hand = [];
  if (isCharacter(state.pending)) choices.pending = state.pending;
  return {
    players: state.players.map(({ seat, name, board, hand }) => ({
      seat, name, bases: board.bases, handSize: hand.length,
      nodes: Object.values(board.nodes).map(node => ({
        ...node, locked: isLocked(node), score: node.kind === "stack" && !node.closed && !node.upper.length ? scoring(board, node.id) : null
      }))
    })),
    active: state.active,
    chooser,
    starter: state.starter,
    phase: state.phase,
    winner: state.winner,
    deckSize: state.deck.length,
    nextType: next ? CARDS[next.kind].type : null,
    deckAvailability: deckAvailability(state),
    discard: state.discard,
    actionDiscards: state.actionDiscards,
    log: state.log,
    nomination: state.nomination,
    finalDestination: state.finalDestination,
    retaliation: state.retaliation,
    rebuildLeft: state.rebuildLeft,
    targets: isCharacter(next) && state.phase === "draw" ? normalTargets(state)
      : isCharacter(next) && ["rebuild", "return-target"].includes(state.phase) ? ownTargets(state) : [],
    combine: state.phase === "combine" ? combinationOptions(state, state.setupSeat) : [],
    junction: junctionNode ? { tower: junctionNode.id, partners: joinOptions(junctionBoard, junctionNode.id).map(node => node.id) } : null,
    ...choices
  };
}

function addScenario(state, scenario, makeCard) {
  state.deck = (scenario.deck ?? []).map(makeCard);
  state.discard = (scenario.discard ?? []).map(makeCard);
  for (const [seat, player] of state.players.entries()) {
    player.hand = (scenario.hands?.[seat] ?? []).map(makeCard);
    for (const [index, id] of player.board.bases.entries()) {
      player.board.nodes[id].cards = (scenario.towers?.[seat]?.[index] ?? []).map(entry => {
        if (typeof entry === "string") return unit(makeCard(entry));
        return { kind: entry.kind, copy: entry.copy ?? null, cards: entry.cards.map(makeCard) };
      });
    }
  }
  state.phase = scenario.phase ?? "draw";
}

export class ToadlGame {
  #state;
  #random;

  constructor({ names = ["Player 1", "Player 2"], counts = {}, startingPlayer = 0, deckOrder, random = Math.random, scenario } = {}) {
    this.#random = random;
    this.#state = initialState(names, startingPlayer);
    const makeCard = createCardFactory();
    if (scenario) {
      addScenario(this.#state, scenario, makeCard);
      if (this.#state.phase === "draw") replenish(this.#state, this.#random);
      return;
    }
    this.#state.deck = deckOrder ? deckOrder.map(makeCard) : shuffle(CATALOG.flatMap(card => {
      const count = counts[card.id] ?? DEFAULT_COUNTS[card.id];
      requireRule(Number.isSafeInteger(count) && count >= 0, `${card.name} needs a non-negative whole quantity.`);
      return Array.from({ length: count }, () => makeCard(card.id));
    }), this.#random);
    deal(this.#state, this.#random);
  }

  act(action) {
    const next = structuredClone(this.#state);
    next.actionDiscards = [];
    act(next, action, this.#random);
    this.#state = next;
  }

  view(viewer = null) {
    return structuredClone(publicView(this.#state, viewer));
  }

  // Deterministic test fixtures and conservation checks use this snapshot.
  snapshot() {
    return structuredClone(this.#state);
  }
}
