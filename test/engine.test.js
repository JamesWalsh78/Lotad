import assert from "node:assert/strict";
import { test } from "node:test";
import { CARDS, CATALOG } from "../cards.js";
import { planComputerTurn } from "../computer.js";
import { ToadlGame } from "../engine.js";

const names = ["Ada", "Bo", "Cam", "Dee"];
const a1 = "p0-1", a2 = "p0-2", b1 = "p1-1", c1 = "p2-1";
const black = "scruffle", brown = "foravore", blue = "toadl", green = "gruffnut", white = "dullfin";

function fixture({ players = 2, ...scenario } = {}) {
  return new ToadlGame({ names: names.slice(0, players), scenario, random: () => 0 });
}

function physical(game) {
  const state = game.snapshot();
  return [
    ...state.deck, ...state.discard, ...(state.pending ? [state.pending] : []),
    ...state.players.flatMap(player => [
      ...player.hand,
      ...Object.values(player.board.nodes).flatMap(node => node.cards.flatMap(entry => entry.cards))
    ])
  ].map(card => card.id).sort((a, b) => a - b);
}

function step(game, action) {
  const before = physical(game);
  assert.equal(new Set(before).size, before.length, "Physical cards must start in unique locations");
  game.act({ player: game.view().chooser, ...action });
  assert.deepEqual(physical(game), before, "A game action must conserve every physical card");
}

function draw(game, target) {
  step(game, { type: "draw", target });
  if (game.view().phase === "before") step(game, { type: "resolve" });
}

function item(game, kind, options = {}) {
  step(game, { type: "item", kind, ...options });
}

function tower(game, id) {
  return game.view().players.flatMap(player => player.nodes).find(node => node.id === id);
}

function kinds(game, id) {
  return tower(game, id)?.cards.map(card => card.kind);
}

function discard(game) {
  return game.view().discard.map(card => card.kind);
}

function nextAda(game) {
  step(game, { type: "end" });
  draw(game);
  step(game, { type: "end" });
}

function structure(game, mode, partner) {
  draw(game, a1);
  step(game, { type: "junction", mode, target: partner });
  const board = game.view().players[0].nodes;
  return board.find(node => node.kind === mode)?.upper ?? [];
}

test("standard catalogue has 41 characters and 22 items; setup deals in clockwise tower order", () => {
  for (const [type, count] of [["character", 41], ["item", 22]]) {
    assert.equal(CATALOG.filter(card => card.type === type).reduce((total, card) => total + card.quantity, 0), count);
  }
  const standard = new ToadlGame({ random: () => .5 });
  assert.equal(physical(standard).length, 63);
  const game = new ToadlGame({ names, startingPlayer: 1,
    deckOrder: ["switch", black, brown, white, green, blue, "minimite", "dullfin", "detenorb", "inspect"] });
  assert.deepEqual(kinds(game, "p0-1"), [black]);
  assert.deepEqual(kinds(game, "p1-1"), [white]);
  assert.deepEqual(kinds(game, "p2-1"), [blue]);
  assert.deepEqual(kinds(game, "p2-2"), [], "Setup Detenorb seeks the already-dealt Minimite");
  assert.deepEqual(game.snapshot().deck.map(card => card.kind), ["switch", "inspect"]);
  while (game.view().phase === "combine") step(game, { type: "keep" });
  assert.equal(game.view().active, 1);
});

test("setup combines before Sombribbit's structural choice and forbids a locked receiving tower", () => {
  const game = new ToadlGame({ deckOrder: ["sombribbit", black, "crackorn", green, "inspect"] });
  assert.equal(game.view().phase, "combine");
  step(game, { type: "combine", from: a2, target: a1 });
  assert.equal(game.view().phase, "junction");
  step(game, { type: "junction", mode: "split" });
  const split = game.view().players[0].nodes.find(node => node.kind === "split");
  assert.deepEqual(kinds(game, split.upper[0]), [black]);
  assert.deepEqual(game.view().combine, [["p1-1", "p1-2"]]);
  step(game, { type: "keep" });
  assert.equal(game.view().phase, "draw");
});

for (const [title, base, card, condition] of [
  ["Black 4", [black, "scrufford"], black, "Black 4"],
  ["Brown 4", [brown, "chowrex"], brown, "Brown 4"],
  ["White 4", ["shinyfin"], "glintine", null],
  ["White 7", [white, white, white, "shinyfin"], "glintine", "White 7"],
  ["Two Toadls", [blue], blue, "Toadl pair"],
  ["Separated Toadls", [blue, white], blue, null],
  ["Toadl and Glintine", [blue], "glintine", "Toadl pair"],
  ["Scrufford and Glintine", ["scrufford"], "glintine", "Black 4"],
  ["Chowrex and Glintine", ["chowrex"], "glintine", "Brown 4"],
  ["Positive blocker preserves points", ["scrufford", blue], "scrufford", "Black 4"],
  ["Negative blocker excludes lower points", ["scrufford", green], "scrufford", null]
]) {
  test(title, () => {
    const game = fixture({ towers: [[base]], deck: [card] });
    draw(game, a1);
    assert.equal(game.view().winner?.condition ?? null, condition);
    if (condition) assert.throws(() => step(game, { type: "end" }), /over/);
  });
}

const conflicts = [
  [[black, brown], []],
  [[black, black, brown], []],
  [[black, "scrufford", brown], []],
  [[black, white, brown], []],
  [[brown, white, black], []],
  [[black, white, black, brown], []],
  [[white, white, black], [white, white, black]],
  [[black, blue, brown], [black, blue, brown]],
  [[black, blue, blue, black, brown], [black, blue]],
  [[black, green, black, brown], [black]],
  [[black, "minimite", black, brown], [black]],
  [[black, blue, black, black, brown], [black]],
  [[brown, brown, blue, brown, black], [brown, brown]],
  [[black, black, blue, white, black, brown], [black, black]],
  [[black, green, blue, black, brown], [black, green]],
  [[black, blue, brown, blue, black], [black, blue, brown, blue, black]]
];

for (const [stack, expected] of conflicts) {
  test(`conflict example: ${stack.join(", ")}`, () => {
    const game = fixture({ towers: [[stack.slice(0, -1)]], deck: [stack.at(-1)] });
    draw(game, a1);
    assert.deepEqual(kinds(game, a1), expected);
    assert.deepEqual(discard(game), stack.slice(expected.length));
  });
}

for (const [base, added, expected] of [
  [green, green, "crackorn"], [green, "glintine", "crackorn"],
  ["minimite", "minimite", "magmax"], ["minimite", "glintine", "magmax"]
]) {
  test(`transformation: ${base} + ${added}`, () => {
    const game = fixture({ towers: [[[base]]], deck: [added], hands: [["repellent", "repellent"]] });
    draw(game, a1);
    assert.deepEqual(kinds(game, a1), [expected]);
    assert.equal(tower(game, a1).locked, true);
    assert.deepEqual(tower(game, a1).cards[0].cards.map(card => card.kind), [base, added]);
    item(game, "repellent", { target: a1, index: 0 });
    assert.deepEqual(discard(game), ["repellent", "repellent", base, added]);
    assert.deepEqual(kinds(game, a1), []);
  });
}

for (const [stack, expected] of [
  [[black, black, black], []],
  [[black, green, blue, brown], [black, green]],
  [[black, "minimite", blue, brown], [black]],
  [[black, "magmax", green, "minimite", brown], [black]],
  [[black, "minimite", "crackorn"], [black]]
]) {
  test(`Zaporb example: ${stack.join(", ")}`, () => {
    const game = fixture({ towers: [[stack]], deck: ["zaporb"] });
    draw(game, stack.at(-1) === "crackorn" ? a2 : a1);
    assert.deepEqual(kinds(game, a1), expected);
    assert.deepEqual(discard(game), ["zaporb", ...stack.slice(expected.length)]);
  });
}

test("strength outranks proximity, separated Minimites retain strength one", () => {
  const game = fixture({ players: 3,
    towers: [[[black, "minimite", blue, "minimite"]], [[black, "minimite"]], [[white, "magmax"]]],
    deck: ["zaporb"] });
  draw(game, a1);
  assert.equal(game.view().finalDestination, c1);
  assert.deepEqual(kinds(game, c1), [white]);
  assert.equal(kinds(game, a1).filter(kind => kind === "minimite").length, 2);
});

test("equal magnets use clockwise proximity beginning with the nomination, then highest magnet", () => {
  const game = fixture({ players: 3, towers: [[[green, "minimite"], [black, "minimite", blue, "minimite"]], [[white, "minimite"]]],
    deck: ["zaporb"] });
  draw(game, a2);
  assert.equal(game.view().finalDestination, a2);
  assert.deepEqual(kinds(game, a2), [black, "minimite", blue]);
  assert.deepEqual(kinds(game, b1), [white, "minimite"]);
});

test("clockwise search moves past the nomination to the next owner before wrapping", () => {
  const game = fixture({ players: 3, towers: [[[green, "minimite"]], [[white, "minimite"]]], deck: ["zaporb"] });
  draw(game, a2);
  assert.equal(game.view().finalDestination, b1);
  assert.deepEqual(kinds(game, a1), [green, "minimite"]);
});

test("the receiver wins even when it is another player's turn", () => {
  const game = fixture({ towers: [[], [["scrufford", black]]], deck: [black] });
  draw(game, b1);
  assert.deepEqual(game.view().winner, { seat: 1, condition: "Black 4", tower: b1 });
});

test("force grants retaliation to the nominee, not a redirection target, and expires", () => {
  const game = fixture({ players: 4, towers: [[], [], [["minimite"]]], deck: ["zaporb", black, "inspect", "inspect", black] });
  draw(game, b1);
  assert.equal(game.view().finalDestination, c1);
  step(game, { type: "end" });
  assert.equal(game.view().retaliation, 0);
  assert.ok(game.view().targets.includes(a1));
  draw(game, a1);
  step(game, { type: "end" });
  assert.equal(game.view().retaliation, null);
  draw(game);
  step(game, { type: "end" });
  draw(game);
  step(game, { type: "end" });
  assert.equal(game.view().active, 0);
  assert.equal(game.view().retaliation, null);
});

test("magnetic redirection on an own nomination does not grant retaliation", () => {
  const game = fixture({ players: 3, towers: [[], [["minimite"]]], deck: ["zaporb", black] });
  draw(game, a1);
  assert.equal(game.view().finalDestination, b1);
  step(game, { type: "end" });
  assert.equal(game.view().retaliation, null);
  assert.equal(game.view().targets.includes(a1), false);
});

test("joining two Black 2 towers wins without counting the connector twice", () => {
  const game = fixture({ towers: [[["scrufford"], ["scrufford"]]], deck: ["sombribbit"] });
  const [upper] = structure(game, "join", a2);
  assert.deepEqual(game.view().winner, { seat: 0, condition: "Black 4", tower: upper });
  assert.equal(tower(game, upper).score.Black, 4);
});

test("joining preserves opposite lower colours and conflict restores both originals", () => {
  const game = fixture({ towers: [[[black], [brown]]], deck: ["sombribbit", "inspect", brown, "inspect", black] });
  const [upper] = structure(game, "join", a2);
  assert.equal(tower(game, upper).score.Black, 1);
  assert.equal(tower(game, upper).score.Brown, 1);
  nextAda(game);
  draw(game, upper);
  nextAda(game);
  draw(game, upper);
  assert.deepEqual(kinds(game, a1), [black]);
  assert.deepEqual(kinds(game, a2), [brown]);
  assert.equal(tower(game, upper), undefined);
  assert.deepEqual(discard(game), ["sombribbit", brown, black]);
});

test("a split conflict locks only its branch and discards Sombribbit after the second branch falls", () => {
  const game = fixture({ towers: [[["scrufford"], [white]]], deck: [
    "sombribbit", "inspect", black, "inspect", black, "inspect", brown, "inspect", brown
  ] });
  const [left, right] = structure(game, "split");
  nextAda(game);
  draw(game, left);
  nextAda(game);
  draw(game, right);
  assert.equal(tower(game, left).score.Black, 3);
  assert.equal(tower(game, right).score.Black, 3);
  assert.equal(game.view().winner, null);
  nextAda(game);
  draw(game, left);
  assert.equal(tower(game, left).closed, true);
  assert.deepEqual(kinds(game, left), []);
  assert.deepEqual(kinds(game, right), [black]);
  assert.deepEqual(kinds(game, a1), ["scrufford"]);
  assert.deepEqual(discard(game), [black, brown]);
  nextAda(game);
  assert.equal(game.view().targets.includes(left), false);
  assert.throws(() => step(game, { type: "draw", target: left }), /eligible/);
  assert.ok(game.view().targets.includes(right));
  draw(game, right);
  assert.equal(tower(game, left), undefined);
  assert.equal(tower(game, right), undefined);
  assert.deepEqual(kinds(game, a1), ["scrufford"]);
  assert.deepEqual(kinds(game, a2), [white]);
  assert.deepEqual(discard(game), [black, brown, black, brown, "sombribbit"]);
});

for (const [structureType, red, targetMode, first, second] of [
  ["join", "zaporb", "direct", [black], [white]],
  ["join", "zaporb", "magnet", [], [white]],
  ["split", "zaporb", "magnet", [black], [white]],
  ["join", "detenorb", "direct", [], []],
  ["split", "detenorb", "direct", [], [white]]
]) {
  test(`${red} on ${structureType}, ${targetMode}`, () => {
    const game = fixture({ towers: [[[black, ...(targetMode === "magnet" ? ["minimite"] : [])], [white]]],
      deck: ["sombribbit", "inspect", red] });
    const [upper] = structure(game, structureType, a2);
    nextAda(game);
    draw(game, upper);
    assert.deepEqual(kinds(game, a1), first);
    assert.deepEqual(kinds(game, a2), second);
    assert.equal(tower(game, upper), undefined);
    assert.ok(discard(game).includes("sombribbit"));
  });
}

test("Zaporb destroys only the targeted split branch while another survives", () => {
  const game = fixture({ towers: [[[black], [white]]], deck: ["sombribbit", "inspect", "zaporb"] });
  const [left, right] = structure(game, "split");
  nextAda(game);
  draw(game, left);
  assert.equal(tower(game, left).closed, true);
  assert.equal(tower(game, right).closed, false);
  assert.deepEqual(kinds(game, a1), [black]);
});

test("forced Sombribbit must be resolved by the receiving player", () => {
  const game = fixture({ deck: ["sombribbit"], hands: [["repellent"], ["switch"]] });
  draw(game, b1);
  assert.equal(game.view().chooser, 1);
  assert.deepEqual(game.view(1).hand, []);
  assert.throws(() => game.act({ player: 0, type: "junction", mode: "split" }), /Wait/);
  step(game, { type: "junction", mode: "split" });
  assert.equal(game.view().chooser, 0);
  assert.equal(game.view().phase, "end");
});

test("Repellent removes one Minimite; two cards cannot remove two Gruffnuts", () => {
  const game = fixture({ towers: [[["minimite", green, green]]],
    hands: [["repellent", "repellent"]], phase: "end", deck: [black] });
  const options = game.view(0).items.find(item => item.kind === "repellent").targets;
  assert.deepEqual(options.map(option => option.cost), [1, 1, 1]);
  item(game, "repellent", { target: a1, index: 0 });
  assert.deepEqual(kinds(game, a1), [green, green]);
  assert.throws(() => item(game, "repellent", { target: a1, index: 0 }), /unavailable/);
});

test("Max Repellent removes one natural Magmax using two cards", () => {
  const game = fixture({ towers: [[["magmax"]]], hands: [["repellent", "repellent"]], phase: "end" });
  item(game, "repellent", { target: a1, index: 0 });
  assert.deepEqual(discard(game), ["repellent", "repellent", "magmax"]);
});

test("Repellent conflict preserves the lower section in the specified example", () => {
  const game = fixture({ towers: [[[black, "minimite", "chowrex", blue, black]]],
    hands: [["repellent"]], phase: "end" });
  item(game, "repellent", { target: a1, index: 1 });
  assert.deepEqual(kinds(game, a1), [black]);
  assert.deepEqual(discard(game), ["repellent", "minimite", "chowrex", blue, black]);
});

test("Repellent can uncover enough points to win or bring an evolving pair together", () => {
  const game = fixture({ towers: [[["scrufford", green, "scrufford"]]],
    hands: [["repellent"]], phase: "end" });
  item(game, "repellent", { target: a1, index: 1 });
  assert.equal(game.view().winner.condition, "Black 4");
  const evolution = fixture({ towers: [[[green, "minimite", green]]], hands: [["repellent"]], phase: "end" });
  item(evolution, "repellent", { target: a1, index: 1 });
  assert.deepEqual(kinds(evolution, a1), ["crackorn"]);
});

test("Revive recovers an eligible physical card; only own current-turn losses qualify", () => {
  const game = fixture({ towers: [[[black]], [[black]]], hands: [["revive"]], deck: [brown], discard: ["scrufford"] });
  draw(game, a1);
  const choices = game.view(0).items.find(item => item.kind === "revive").targets;
  assert.equal(choices.length, 2);
  assert.ok(choices.every(choice => choice.tower === a1));
  const revived = choices.find(choice => choice.kind === black);
  item(game, "revive", { id: revived.id, target: a1 });
  assert.deepEqual(kinds(game, a1), [black]);
  assert.ok(discard(game).includes("scrufford"));
});

test("Revive may trigger a second Red explosion", () => {
  const game = fixture({ towers: [[[black]]], deck: ["zaporb"], hands: [["revive"]] });
  draw(game, a1);
  const red = game.view(0).items.find(item => item.kind === "revive").targets.find(choice => choice.kind === "zaporb");
  item(game, "revive", { id: red.id, target: a1 });
  assert.equal(game.view().log.filter(event => event.type === "explosion").length, 2);
});

test("Revive can pick either restored original after a joined-tower loss", () => {
  const game = fixture({ towers: [[[black], [white]]], hands: [["revive"]],
    deck: ["sombribbit", "inspect", "zaporb"] });
  const [upper] = structure(game, "join", a2);
  nextAda(game);
  draw(game, upper);
  const options = game.view(0).items.find(item => item.kind === "revive").targets;
  const junction = options.filter(card => card.kind === "sombribbit");
  assert.deepEqual(junction.map(card => card.tower), [a1, a2]);
  item(game, "revive", { id: junction[0].id, target: a1 });
  assert.equal(game.view().phase, "junction");
});

test("a surviving split branch keeps the master unavailable to Revive", () => {
  const game = fixture({ towers: [[[black], [white]]], hands: [["revive"]],
    deck: ["sombribbit", "inspect", "zaporb"] });
  const [left, right] = structure(game, "split");
  nextAda(game);
  draw(game, left);
  assert.equal(tower(game, right).closed, false);
  assert.equal(game.view(0).items.some(item => item.kind === "revive"), false);
});

test("Switch can lead to a conflict but Revive cannot be played afterward", () => {
  const game = fixture({ towers: [[[], [black]]], deck: [brown], hands: [["switch", "revive"]] });
  step(game, { type: "draw", target: a1 });
  item(game, "switch", { target: a2 });
  assert.deepEqual(kinds(game, a2), []);
  assert.throws(() => item(game, "revive", { id: game.view().discard.at(-1).id, target: a2 }), /unavailable/);
  assert.equal(game.snapshot().nextRetaliation, null);
});

test("Return discards the first draw and a replacement item goes to hand privately", () => {
  const game = fixture({ towers: [[[black]]], deck: ["zaporb", "inspect"], hands: [["return"]] });
  step(game, { type: "draw", target: a1 });
  item(game, "return");
  assert.deepEqual(kinds(game, a1), [black]);
  assert.deepEqual(discard(game), ["return", "zaporb"]);
  assert.deepEqual(game.view(0).hand.map(card => card.kind), ["inspect"]);
  assert.deepEqual(game.view(1).hand, []);
  assert.equal(game.view().log.some(event => event.message.includes("Inspect")), false);
});

test("Return immediately places a replacement character on the original nominated tower", () => {
  const game = fixture({ deck: [brown, black, white], hands: [["return", "switch"]] });
  step(game, { type: "draw", target: a2 });
  item(game, "return");
  assert.equal(game.view().phase, "end");
  assert.equal(game.view().nomination, a2);
  assert.equal(game.view().finalDestination, a2);
  assert.deepEqual(kinds(game, a1), []);
  assert.deepEqual(kinds(game, a2), [black]);
  assert.deepEqual(discard(game), ["return", brown]);
  assert.equal(game.view().deckSize, 1);
  assert.throws(() => item(game, "switch", { target: a1 }), /unavailable/);
});

test("Delivery can send a character from an own nomination to a non-neighbour without retaliation", () => {
  const game = fixture({ players: 4, deck: [black, "inspect"], hands: [["delivery"]] });
  step(game, { type: "draw", target: a1 });
  item(game, "delivery", { target: c1 });
  assert.deepEqual(kinds(game, c1), [black]);
  step(game, { type: "end" });
  assert.equal(game.view().retaliation, null);
});

test("every pre-placement item is blocked when forcing, retaliating or drawing an item", () => {
  const items = ["switch", "return", "delivery"];
  const game = fixture({ players: 3, deck: [black, black, "inspect", white], hands: [items, items, items] });
  const verifyBlocked = () => {
    assert.deepEqual(game.view(game.view().chooser).items, []);
    for (const kind of items) assert.throws(() => item(game, kind, { target: a2 }), /unavailable/);
  };
  step(game, { type: "draw", target: b1 });
  verifyBlocked();
  step(game, { type: "resolve" });
  step(game, { type: "end" });
  assert.ok(game.view().targets.includes(a1));
  step(game, { type: "draw", target: a1 });
  verifyBlocked();
  step(game, { type: "resolve" });
  step(game, { type: "end" });
  step(game, { type: "draw" });
  verifyBlocked();
  step(game, { type: "resolve" });
  assert.equal(game.view(2).hand.at(-1).kind, "inspect");
});

test("Inspect reads only two remaining cards, privately reorders them, and cannot recycle", () => {
  const game = fixture({ phase: "end", deck: [black, brown], discard: [blue], hands: [["inspect"]] });
  item(game, "inspect");
  const cards = game.view(0).inspection;
  assert.equal(cards.length, 2);
  assert.deepEqual(game.view(1).inspection, []);
  assert.throws(() => step(game, { type: "inspect", order: [cards[0].id, cards[0].id] }), /exactly once/);
  step(game, { type: "inspect", order: cards.map(card => card.id).reverse() });
  assert.deepEqual(game.snapshot().deck.map(card => card.kind), [brown, black]);
  assert.deepEqual(discard(game), [blue, "inspect"]);
  const empty = fixture({ phase: "end", discard: [blue], hands: [["inspect"]] });
  assert.deepEqual(empty.view(0).items, []);
});

test("Inspect privately reorders the first five cards and keeps the rest of the deck in place", () => {
  const deck = [black, brown, white, green, blue, "repellent", "delivery"];
  const game = fixture({ phase: "end", deck, hands: [["inspect"]] });
  item(game, "inspect");
  const inspected = game.view(0).inspection;
  assert.deepEqual(inspected.map(card => card.kind), deck.slice(0, 5));
  assert.deepEqual(game.view().inspection, []);
  assert.deepEqual(game.view(1).inspection, []);
  step(game, { type: "inspect", order: inspected.map(card => card.id).reverse() });
  assert.deepEqual(game.snapshot().deck.map(card => card.kind), [...deck.slice(0, 5).reverse(), ...deck.slice(5)]);
});

test("Rebuild counts item draws within five and uses only own eligible towers", () => {
  const game = fixture({ phase: "end", towers: [[[green], [white]]], hands: [["rebuild"]],
    deck: ["revive", black, blue, black, white, brown] });
  item(game, "rebuild");
  assert.deepEqual(kinds(game, a1), []);
  draw(game);
  assert.equal(game.view().rebuildLeft, 4);
  assert.throws(() => draw(game, b1), /eligible/);
  for (const target of [a1, a1, a1, a2]) draw(game, target);
  assert.equal(game.view().phase, "end");
  assert.deepEqual(game.view(0).hand.map(card => card.kind), ["revive"]);
  assert.equal(game.view().deckSize, 1);
});

test("Rebuild stops immediately on victory", () => {
  const game = fixture({ phase: "end", hands: [["rebuild"]], deck: ["scrufford", "glintine", blue, blue, black] });
  item(game, "rebuild");
  draw(game, a1);
  draw(game, a1);
  assert.equal(game.view().phase, "won");
  assert.equal(game.view().deckSize, 3);
});

test("Rebuild can draw an item after locking both own towers", () => {
  const game = fixture({ phase: "end", hands: [["rebuild"]], deck: ["magmax", "crackorn", "inspect", black] });
  item(game, "rebuild");
  draw(game, a1);
  draw(game, a2);
  draw(game);
  assert.equal(game.view().phase, "end");
  assert.deepEqual(game.view(0).hand.map(card => card.kind), ["inspect"]);
  assert.equal(game.view().deckSize, 1);
});

test("an ordinary character draw is skipped if all legal towers are locked", () => {
  const game = fixture({ towers: [[["crackorn"], ["magmax"]], [["magmax"], ["crackorn"]]],
    deck: [black], hands: [["rebuild", "repellent", "repellent"]] });
  assert.deepEqual(game.view().targets, []);
  assert.throws(() => draw(game, a1), /No tower/);
  draw(game);
  assert.equal(game.view().phase, "end");
  assert.equal(game.view().deckSize, 1);
  assert.ok(game.view(0).items.some(item => item.kind === "rebuild"));
  item(game, "repellent", { target: a1, index: 0 });
  assert.equal(game.view().phase, "end");
});

test("recycling uses physical discards and an empty custom deck ends gracefully", () => {
  const game = fixture({ phase: "end", discard: [black, "return"] });
  step(game, { type: "end" });
  assert.equal(game.view().deckSize, 2);
  assert.deepEqual(discard(game), []);
  assert.ok(game.view().log.some(event => event.type === "recycle"));
  const empty = new ToadlGame({ counts: Object.fromEntries(Object.keys(CARDS).map(id => [id, 0])) });
  assert.equal(empty.view().phase, "exhausted");
});

test("deck details preserve item identity and expose exact character totals", () => {
  const game = fixture({ deck: ["inspect", "return", "scruffle", "scruffle"] });
  const initial = game.view().deckAvailability;
  assert.deepEqual(initial, { characters: { scruffle: 2 }, itemCount: 2, possibleItems: ["inspect", "return"] });
  step(game, { type: "draw" });
  assert.deepEqual(game.view().deckAvailability, { ...initial, itemCount: 1 });
  step(game, { type: "resolve" });
  assert.deepEqual(game.view(1).deckAvailability, { ...initial, itemCount: 1 });
  assert.deepEqual(game.view(1).hand, []);
});

test("collapse cues describe physical discards and clear on the next action", () => {
  const game = fixture({ towers: [[[black, blue, black, white]]], deck: [brown, "inspect"] });
  draw(game, a1);
  assert.deepEqual(game.view().actionDiscards.map(card => [card.kind, card.tower]),
    [[blue, a1], [black, a1], [white, a1], [brown, a1]]);
  step(game, { type: "end" });
  assert.deepEqual(game.view().actionDiscards, []);
});

test("the computer uses character frequencies and makes the same plan after hidden deck reordering", () => {
  const towers = [[["scrufford", black], ["chowrex", brown]]];
  const blackHeavy = fixture({ towers, deck: [black, black, black, brown] });
  const reordered = fixture({ towers, deck: [brown, black, black, black] });
  const brownHeavy = fixture({ towers, deck: [black, brown, brown, brown] });
  const before = blackHeavy.snapshot();
  const first = planComputerTurn(blackHeavy.view(0));
  assert.equal(first.action.target, a1);
  assert.equal(planComputerTurn(reordered.view(0)).action.target, a1);
  assert.equal(planComputerTurn(brownHeavy.view(0)).action.target, a2);
  assert.match(first.reason, /75% chance of an immediate win/);
  assert.deepEqual(blackHeavy.snapshot(), before);
});

test("the computer avoids giving an opponent a winning placement", () => {
  const game = fixture({ towers: [[], [["scrufford", black]]], deck: [black] });
  const decision = planComputerTurn(game.view(0));
  assert.ok([a1, a2].includes(decision.action.target));
  step(game, decision.action);
  assert.equal(game.view().phase, "before");
  assert.equal(planComputerTurn(game.view(0)).action.type, "resolve");
});

test("the computer chooses winning starter combinations and Sombribbit joins", () => {
  const starter = new ToadlGame({ deckOrder: ["scrufford", "scrufford", white, green, black] });
  const combine = planComputerTurn(starter.view(0));
  assert.equal(combine.action.type, "combine");
  step(starter, combine.action);
  assert.equal(starter.view().winner.condition, "Black 4");
  const game = fixture({ towers: [[["scrufford"], ["scrufford"]]], deck: ["sombribbit"] });
  draw(game, a1);
  const join = planComputerTurn(game.view(0));
  assert.deepEqual(join.action, { type: "junction", mode: "join", target: a2 });
  step(game, join.action);
  assert.equal(game.view().winner.condition, "Black 4");
});

test("the computer plays Inspect, then proposes a private five-card order that avoids an immediate loss", () => {
  const game = fixture({ deck: [black, white, brown, "inspect", blue, "return"],
    towers: [[], [["scrufford", black]]], hands: [["inspect"]], phase: "end" });
  assert.deepEqual(game.view(0).inspection, []);
  const play = planComputerTurn(game.view(0));
  assert.deepEqual(play.action, { type: "item", kind: "inspect" });
  step(game, play.action);
  assert.deepEqual(game.view(1).inspection, []);
  const cards = game.view(0).inspection;
  const order = planComputerTurn(game.view(0));
  assert.equal(order.action.order.length, 5);
  assert.notEqual(order.action.order[0], cards[0].id);
  assert.match(order.title, /Reorder 5/);
  assert.doesNotMatch(order.reason, /Scruffle|Toadl|Inspect|Foravore|Dullfin/);
  step(game, order.action);
  assert.equal(game.view().phase, "end");
  assert.equal(game.snapshot().deck.at(-1).kind, "return");
  assert.notEqual(game.snapshot().deck[0].kind, black);
});

for (const [label, base, drawKind, theme, expected] of [
  ["Black", [black, black, black], black, "black", [[black, 1], [black, 1], [black, 1], [black, 1]]],
  ["Brown", [brown, brown], "chowrex", "brown", [[brown, 1], [brown, 1], ["chowrex", 2]]],
  ["White copy", [white, white, white, "shinyfin"], "glintine", "white",
    [[white, 1], [white, 1], [white, 1], ["shinyfin", 2], ["glintine", 2, "shinyfin"]]],
  ["Toadl", [blue], blue, "toadl", [[blue], [blue]]],
  ["Toadl copy", [blue], "glintine", "toadl-glintine", [[blue], ["glintine", null, blue]]]
]) {
  test(`winning celebration includes only the eligible contributing cards for ${label}`, () => {
    const game = fixture({ towers: [[["scrufford", green, ...base]]], deck: [drawKind] });
    draw(game, a1);
    const line = game.view().winningLine;
    assert.equal(line.theme, theme);
    const details = line.cards.map(card => card.copy ? [card.kind, card.points ?? null, card.copy]
      : card.points ? [card.kind, card.points] : [card.kind]);
    assert.deepEqual(details, expected);
  });
}
