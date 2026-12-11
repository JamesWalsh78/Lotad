import { CARDS, CATALOG } from "./cards.js";
import { ToadlGame } from "./engine.js";

const get = id => document.getElementById(id);
const phases = {
  combine: "Starting cards",
  junction: "Sombribbit choice",
  draw: "Draw",
  before: "Before placement",
  "return-target": "Return replacement",
  rebuild: "Rebuild draws",
  inspect: "Inspect the deck",
  end: "End of turn",
  won: "Game complete",
  exhausted: "Game complete"
};

let game;
let viewer = null;
let nominated = null;
let selectedItem = "";
let inspection = [];
let lastSequence = 0;
let playedGame = false;

function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, click, className = "secondary") {
  const node = el("button", label, className);
  node.type = "button";
  node.addEventListener("click", click);
  return node;
}

function field(label, input) {
  const node = el("label");
  node.append(el("span", label), input);
  return node;
}

function image(kind, className = "") {
  const artwork = el("img", "", className);
  artwork.src = `assets/rules/${kind}.jpg`;
  artwork.width = 384;
  artwork.height = 476;
  artwork.alt = "";
  artwork.loading = "lazy";
  return artwork;
}

function report(message = "") {
  const error = get("game-error");
  error.textContent = message;
  error.hidden = !message;
}

function storage(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    return null;
  }
}

function setupInputs() {
  for (let seat = 0; seat < 4; seat++) {
    const input = el("input");
    input.type = "text";
    input.name = `player-${seat}`;
    input.value = `Player ${seat + 1}`;
    input.maxLength = 36;
    input.autocomplete = "off";
    get("player-names").append(field(`Player ${seat + 1} name`, input));
  }
  for (const [type, label] of [["character", "Characters"], ["item", "Items"]]) {
    const section = el("section");
    const inputs = el("div", "", "quantity-fields");
    section.append(el("h2", label), inputs);
    for (const card of CATALOG.filter(card => card.type === type)) {
      const input = el("input");
      input.type = "number";
      input.min = "0";
      input.step = "1";
      input.required = true;
      input.name = card.id;
      input.value = card.quantity;
      inputs.append(field(card.name, input));
    }
    get("deck-fields").append(section);
  }
  const showPlayers = () => {
    const count = Number(get("player-count").value);
    Array.from(get("player-names").children).forEach((label, seat) => { label.hidden = seat >= count; });
  };
  const updateTotal = () => {
    const total = [...get("deck-fields").querySelectorAll("input")]
      .reduce((sum, input) => sum + (Number(input.value) || 0), 0);
    get("deck-total").textContent = `${total} cards`;
  };
  get("player-count").addEventListener("change", showPlayers);
  get("deck-fields").addEventListener("input", updateTotal);
  showPlayers();
  updateTotal();
}

function start(event) {
  event.preventDefault();
  const names = [...get("player-names").querySelectorAll("input")]
    .slice(0, Number(get("player-count").value)).map(input => input.value);
  const counts = Object.fromEntries([...get("deck-fields").querySelectorAll("input")]
    .map(input => [input.name, Number(input.value)]));
  const starter = (Number(storage("toadl-next-starter")) || 0) % names.length;
  try {
    game = new ToadlGame({ names, counts, startingPlayer: starter });
    storage("toadl-next-starter", (starter + 1) % names.length);
    playedGame = true;
    viewer = null;
    nominated = null;
    selectedItem = "";
    inspection = [];
    lastSequence = 0;
    get("setup").hidden = true;
    get("table").hidden = false;
    get("new-game").hidden = false;
    render();
    window.scrollTo(0, 0);
  } catch (error) {
    report(error.message);
  }
}

function perform(action) {
  report();
  try {
    game.act({ ...action, player: viewer });
    nominated = null;
    selectedItem = "";
    render();
  } catch (error) {
    report(error.message);
  }
}

function labelTower(view, id) {
  for (const player of view.players) {
    const node = player.nodes.find(node => node.id === id);
    if (node) return `${player.name} · ${node.label}`;
  }
  return "Tower";
}

function getGroups(player) {
  const nodes = new Map(player.nodes.map(node => [node.id, node]));
  const remaining = new Set(nodes.keys());
  const groups = [];
  function depth(node) {
    return node.lower.length ? 1 + Math.max(...node.lower.map(id => depth(nodes.get(id)))) : 0;
  }
  for (const base of player.bases) {
    if (!remaining.has(base)) continue;
    const group = [];
    const queue = [base];
    while (queue.length) {
      const key = queue.shift();
      if (!remaining.delete(key)) continue;
      const node = nodes.get(key);
      const level = depth(node);
      group[level] ??= [];
      group[level].push(node);
      queue.push(...node.lower, ...node.upper);
    }
    groups.push(group.toReversed());
  }
  return groups;
}

function shownUnits(units) {
  const result = [];
  for (const entry of units) {
    const pair = entry.kind === "glintine" && ["scruffle", "foravore"].includes(entry.copy);
    if (pair && result.at(-1)?.kind === entry.copy) {
      const below = result.pop();
      result.push({
        kind: entry.copy === "scruffle" ? "scrufford" : "chowrex",
        description: `${CARDS[below.kind].name} + Glintine`
      });
    } else {
      const description = entry.copy ? `Glintine copies ${CARDS[entry.copy].name}`
        : entry.cards.length > 1 ? entry.cards.map(card => CARDS[card.kind].name).join(" + ") : "";
      result.push({ kind: entry.kind, description });
    }
  }
  return result;
}

function cardChip(kind, description = "", className = "") {
  const card = el("div", "", `card-chip ${className}`);
  const definition = CARDS[kind];
  const copy = el("div");
  copy.append(el("strong", definition.name), el("span", description || definition.colour || "Item"));
  card.dataset.colour = definition.colour ?? "Item";
  card.append(image(kind), copy);
  return card;
}

function towerSegment(view, player, node, recent) {
  const eligible = viewer === view.chooser && view.targets.includes(node.id);
  const box = el("section", "", "tower");
  box.dataset.tower = node.id;
  if (node.closed) box.classList.add("closed");
  if (eligible) box.classList.add("eligible");
  if (node.id === nominated) box.classList.add("selected");
  if (recent) box.dataset.event = recent.type;
  if (node.kind !== "stack") {
    box.classList.add("junction");
    box.append(cardChip("sombribbit", node.kind === "join" ? "Joined towers" : "Split branches"));
    return box;
  }
  const header = el("div", "", "tower-heading");
  header.append(el("h3", node.label));
  if (node.closed) header.append(el("span", "Destroyed", "status"));
  else if (node.locked) header.append(el("span", "Locked", "status"));
  else if (node.upper.length) header.append(el("span", "Below Sombribbit", "status"));
  box.append(header);
  if (node.score) {
    const totals = el("p", "", "score");
    for (const [colour, target] of [["Black", 4], ["Brown", 4], ["White", 7]]) {
      totals.append(el("span", `${colour} ${node.score[colour]}/${target}`));
    }
    box.append(totals);
  }
  const units = shownUnits(node.cards);
  if (!units.length) box.append(el("p", node.closed ? "Branch unavailable" : "Empty", "muted"));
  else {
    const cards = el("div", "", "tower-cards");
    cards.setAttribute("aria-label", "Cards from base to top");
    for (const entry of units) cards.append(cardChip(entry.kind, entry.description));
    box.append(cards);
  }
  if (eligible) {
    const nom = button(node.id === nominated ? "Nominated" : "Nominate", () => {
      nominated = node.id;
      render();
      get("draw-card")?.focus({ preventScroll: true });
    }, "nominate");
    nom.setAttribute("aria-label", `Nominate ${player.name}’s ${node.label}`);
    nom.setAttribute("aria-pressed", String(node.id === nominated));
    box.append(nom);
  }
  return box;
}

function renderBoard(view) {
  const board = get("board");
  const latest = view.log.at(-1)?.id ?? 0;
  const events = latest > lastSequence
    ? new Map(view.log.filter(entry => entry.id > lastSequence && entry.tower).map(entry => [entry.tower, entry]))
    : new Map();
  const players = view.players.map(player => {
    const panel = el("section", "", "player");
    if (player.seat === view.active) panel.classList.add("current");
    const header = el("div", "", "player-header");
    header.append(el("h2", player.name), el("p", `${player.handSize} ${player.handSize === 1 ? "item" : "items"} in hand`));
    panel.append(header);
    const components = el("div", "", "components");
    for (const group of getGroups(player)) {
      const connected = el("div", "", group.length === 1 ? "structure" : "structure connected");
      for (const tier of group) {
        const row = el("div", "", "structure-tier");
        for (const node of tier) row.append(towerSegment(view, player, node, events.get(node.id)));
        connected.append(row);
      }
      components.append(connected);
    }
    panel.append(components);
    return panel;
  });
  board.replaceChildren(...players);
  lastSequence = latest;
}

function renderPiles(view) {
  const deck = el("div", "", "deck-stat");
  const back = el("span", "", "card-back");
  back.setAttribute("aria-hidden", "true");
  const deckCopy = el("div");
  const next = { character: "Next is a character", item: "Next is an item" };
  deckCopy.append(el("strong", `Deck · ${view.deckSize}`), el("span", next[view.nextType] ?? "Empty"));
  deck.append(back, deckCopy);
  if (view.nextType) deck.dataset.cardType = view.nextType;
  const discard = el("details", "", "discard");
  discard.append(el("summary", `Discard · ${view.discard.length}`));
  if (view.discard.length) {
    const list = el("ul");
    for (const card of view.discard.toReversed()) list.append(el("li", CARDS[card.kind].name));
    discard.append(list);
  } else discard.append(el("p", "Empty"));
  const piles = get("piles");
  discard.open = !!piles.querySelector("details")?.open;
  piles.replaceChildren(deck, discard);
}

function select(entries, chosen) {
  const node = el("select");
  for (const [value, label] of entries) {
    const option = el("option", label);
    option.value = value;
    node.append(option);
  }
  if (chosen !== undefined) node.value = chosen;
  return node;
}

function drawControls(view, panel) {
  const character = view.nextType === "character";
  if (!character) {
    panel.append(el("p", "Draw to see the item privately."), button("Draw item", () => perform({ type: "draw" }), "primary"));
    return;
  }
  if (!view.targets.length) {
    panel.append(el("p", "Every legal destination is locked. This character draw must be skipped."),
      button("Continue", () => perform({ type: "draw" }), "primary"));
    return;
  }
  if (view.retaliation !== null && view.phase === "draw") {
    panel.append(el("p", `You can also retaliate against ${view.players[view.retaliation].name} this turn.`));
  }
  const entries = [["", "Choose an eligible tower"], ...view.targets.map(id => [id, labelTower(view, id)])];
  const target = select(entries, nominated ?? "");
  const draw = button("Draw character", () => perform({ type: "draw", target: nominated }), "primary");
  draw.id = "draw-card";
  draw.disabled = !nominated;
  target.addEventListener("change", () => {
    nominated = target.value || null;
    draw.disabled = !nominated;
    renderBoard(view);
  });
  panel.append(field("Nominate before revealing", target), draw);
}

function itemControls(view, panel) {
  if (!view.items.length) return;
  const controls = el("div", "", "item-controls");
  const picker = select([["", "Choose an item"], ...view.items.map(item => [item.kind, CARDS[item.kind].name])], selectedItem);
  picker.id = "item-choice";
  picker.addEventListener("change", () => {
    selectedItem = picker.value;
    render();
    get("item-choice")?.focus({ preventScroll: true });
  });
  controls.append(field("Play an item", picker));
  const item = view.items.find(entry => entry.kind === selectedItem);
  if (!item) {
    panel.append(controls);
    return;
  }
  const action = { type: "item", kind: item.kind };
  let options;
  let choices;
  if (item.kind === "revive") {
    choices = item.targets.map(target => ({ target: target.tower, id: target.id }));
    options = item.targets.map(target => `${CARDS[target.kind].name} · ${labelTower(view, target.tower)}`);
  } else if (item.kind === "repellent") {
    choices = item.targets.map(target => ({ target: target.tower, index: target.index }));
    options = item.targets.map(target => `${CARDS[target.kind].name} · ${labelTower(view, target.tower)} · ${target.cost} Repellent`);
  } else if (item.targets) {
    choices = item.targets.map(target => ({ target }));
    options = item.targets.map(target => labelTower(view, target));
  } else if (item.seats) {
    choices = item.seats.map(seat => ({ seat }));
    options = item.seats.map(seat => view.players[seat].name);
  }
  const choice = options && select(options.map((label, index) => [index, label]));
  if (choice) controls.append(field(item.kind === "repellent" ? "Blocker to remove" : "Target", choice));
  controls.append(el("p", CARDS[item.kind].description, "muted"),
    button(`Play ${CARDS[item.kind].name}`, () => perform({ ...action, ...(choice ? choices[Number(choice.value)] : {}) }), "secondary"));
  panel.append(controls);
}

function inspectionControls(view, panel) {
  if (inspection.length !== view.inspection.length || inspection.some(id => !view.inspection.some(card => card.id === id))) {
    inspection = view.inspection.map(card => card.id);
  }
  const list = el("ol", "", "inspection");
  for (const [index, id] of inspection.entries()) {
    const entry = el("li");
    const card = view.inspection.find(card => card.id === id);
    const actions = el("div", "", "inspection-actions");
    for (const [direction, offset] of [["Up", -1], ["Down", 1]]) {
      const move = button(direction, () => {
        [inspection[index], inspection[index + offset]] = [inspection[index + offset], inspection[index]];
        render();
      });
      move.disabled = !inspection[index + offset];
      move.setAttribute("aria-label", `Move ${CARDS[card.kind].name} ${direction.toLowerCase()}`);
      actions.append(move);
    }
    entry.append(cardChip(card.kind), actions);
    list.append(entry);
  }
  panel.append(el("p", "Arrange the cards from top to bottom."), list,
    button("Keep this order", () => perform({ type: "inspect", order: inspection }), "primary"));
}

function renderActions(view) {
  const panel = get("actions");
  panel.replaceChildren();
  const decision = el("h2", view.chooser === null ? "Result" : phases[view.phase]);
  panel.append(decision);
  if (view.phase === "won") {
    panel.append(el("p", `${view.players[view.winner.seat].name} wins with ${view.winner.condition}.`, "result"));
    return;
  }
  if (view.phase === "exhausted") {
    panel.append(el("p", "The deck and discard pile are empty. The game has ended."));
    return;
  }
  if (viewer !== view.chooser) {
    panel.append(el("p", `Pass the device to ${view.players[view.chooser].name}.`),
      button("I’m ready", () => {
        viewer = view.chooser;
        render();
      }, "primary"));
    return;
  }
  switch (view.phase) {
    case "combine":
      panel.append(el("p", "Keep the starting cards separate or move one onto the other."),
        button("Keep separate", () => perform({ type: "keep" }), "primary"));
      for (const [from, target] of view.combine) {
        const player = view.players[view.chooser];
        const a = player.nodes.find(node => node.id === from).label;
        const b = player.nodes.find(node => node.id === target).label;
        panel.append(button(`Move ${a} onto ${b}`, () => perform({ type: "combine", from, target })));
      }
      break;
    case "junction":
      panel.append(el("p", "Choose how Sombribbit connects your towers."),
        button("Split into two branches", () => perform({ type: "junction", mode: "split" }), "primary"));
      for (const target of view.junction.partners) {
        panel.append(button(`Join with ${labelTower(view, target)}`, () => perform({ type: "junction", mode: "join", target })));
      }
      break;
    case "draw":
    case "return-target":
    case "rebuild":
      if (view.phase === "rebuild") panel.append(el("p", `${view.rebuildLeft} draws remaining.`));
      drawControls(view, panel);
      break;
    case "before": {
      const isItem = CARDS[view.pending.kind].type === "item";
      panel.append(cardChip(view.pending.kind, isItem ? "Private draw" : "Revealed character", "revealed"));
      if (view.nomination) panel.append(el("p", `Nominated ${labelTower(view, view.nomination)}`));
      panel.append(button(isItem ? "Keep item" : "Resolve placement", () => perform({ type: "resolve" }), "primary"));
      itemControls(view, panel);
      break;
    }
    case "inspect":
      inspectionControls(view, panel);
      break;
    case "end":
      panel.append(button("End turn", () => perform({ type: "end" }), "primary"));
      itemControls(view, panel);
      break;
  }
}

function renderHand(view) {
  const hand = get("hand");
  hand.hidden = viewer === null || view.chooser === null || view.phase === "junction" || view.phase === "combine";
  hand.replaceChildren();
  if (hand.hidden) return;
  const heading = el("div", "", "hand-heading");
  heading.append(el("h2", "Private hand"), button("Hide", () => {
    viewer = null;
    render();
  }, "quiet"));
  hand.append(heading);
  if (!view.hand.length) hand.append(el("p", "Empty", "muted"));
  for (const card of view.hand) hand.append(cardChip(card.kind, CARDS[card.kind].timing === "before" ? "Before placement" : "End of turn"));
}

function render() {
  const view = game.view(viewer);
  if (viewer !== view.chooser) viewer = null;
  if (!view.targets.includes(nominated)) nominated = null;
  const heading = view.winner ? `${view.players[view.winner.seat].name} wins`
    : view.phase === "exhausted" ? "No cards left"
    : view.phase === "combine" || view.phase === "junction" ? `${view.players[view.chooser].name} chooses`
    : `${view.players[view.active].name}’s turn`;
  get("turn-heading").textContent = heading;
  get("turn-phase").textContent = phases[view.phase];
  renderPiles(view);
  renderBoard(view);
  renderActions(view);
  renderHand(view);
  get("activity").replaceChildren(...view.log.slice(-18).toReversed().map(event => {
    const item = el("li", event.message);
    item.dataset.kind = event.type;
    return item;
  }));
}

setupInputs();
get("setup-form").addEventListener("submit", start);
get("new-game").addEventListener("click", () => {
  if (playedGame && game.view().chooser !== null && !window.confirm("End this game and return to setup?")) return;
  viewer = null;
  get("table").hidden = true;
  get("setup").hidden = false;
  get("new-game").hidden = true;
  report();
  window.scrollTo(0, 0);
});
