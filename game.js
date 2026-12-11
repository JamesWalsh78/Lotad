import { CARDS, CATALOG, INSPECT_LIMIT } from "./cards.js";
import { planComputerTurn } from "./computer.js";
import { ToadlGame } from "./engine.js";
import { animateTable, captureTable } from "./table-effects.js";

const get = id => document.getElementById(id);
let game;
let viewer = null;
let choice = newChoice();
let inspection = [];
let busy = false;
let computers = new Set();

const isComputer = seat => computers.has(seat);

function newChoice() {
  return { item: null, mark: null, starter: null, revive: null };
}

function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, click, className = "secondary", hint = label) {
  const node = el("button", label, className);
  node.type = "button";
  node.title = hint;
  node.addEventListener("click", () => { if (!busy) click(); });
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
    const controller = el("select");
    for (const type of ["Human", "Computer"]) {
      const option = el("option", type);
      option.value = type.toLowerCase();
      controller.append(option);
    }
    const row = el("div", "", "seat-fields");
    row.append(field(`Player ${seat + 1} name`, input), field(`Player ${seat + 1} control`, controller));
    get("player-names").append(row);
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
    const controls = [...get("player-names").querySelectorAll("select")].slice(0, names.length);
    computers = new Set(controls.flatMap((control, seat) => control.value === "computer" ? [seat] : []));
    storage("toadl-next-starter", (starter + 1) % names.length);
    viewer = null;
    choice = newChoice();
    inspection = [];
    get("setup").hidden = true;
    get("table").hidden = false;
    document.body.classList.add("game-open");
    get("new-game").hidden = false;
    const view = render();
    get("play-area").scrollTop = 0;
    if (view.winner) showVictory(view);
    window.scrollTo(0, 0);
  } catch (error) {
    report(error.message);
  }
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

function readView() {
  const view = game.view(viewer);
  if (viewer !== view.chooser) {
    viewer = null;
    return game.view();
  }
  return view;
}

function focusChoice(key) {
  if (!key) return;
  document.querySelector(`[data-focus="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

function choose(changes, focus) {
  Object.assign(choice, changes);
  render();
  focusChoice(focus);
}

async function applyAction(action, actor) {
  const before = readView();
  const geometry = captureTable();
  game.act({ ...action, player: actor });
  choice = newChoice();
  const after = render();
  await animateTable(before, after, geometry, action);
  const last = before.log.at(-1)?.id ?? 0;
  const impact = after.log.findLast(event => event.id > last && ["conflict", "explosion"].includes(event.type));
  if (impact && after.actionDiscards.length) {
    showDialog(impact.type === "conflict" ? "Tower collapsed" : "Explosion", impact.message,
      totalCards(after.actionDiscards));
  }
  if (after.winner && !before.winner) {
    const dialog = get("table-dialog");
    if (dialog.open) dialog.addEventListener("close", () => showVictory(after), { once: true });
    else showVictory(after);
  }
  return after;
}

async function perform(action, actor = viewer) {
  if (busy) return;
  busy = true;
  get("table").setAttribute("aria-busy", "true");
  report();
  try {
    let after = await applyAction(action, actor);
    if (!isComputer(actor) && action.type === "draw" && after.phase === "before" && !after.items.length) {
      after = await applyAction({ type: "resolve" }, actor);
    }
    if (viewer === null && after.chooser !== null && !get("table-dialog").open) {
      focusChoice(isComputer(after.chooser) ? "confirm-computer" : "deck");
    }
  } catch (error) {
    report(error.message);
  } finally {
    busy = false;
    get("table").removeAttribute("aria-busy");
  }
}

function totalCards(cards) {
  const totals = new Map();
  for (const { kind } of cards) totals.set(kind, (totals.get(kind) ?? 0) + 1);
  return CATALOG.flatMap(card => totals.has(card.id) ? [[card.id, totals.get(card.id)]] : []);
}

function summaryCards(entries, openCard) {
  const list = el("ul", "", "pile-card-list");
  for (const [kind, count] of entries) {
    const row = el("li");
    const card = button("", () => openCard(kind), "pile-card-entry", `View ${CARDS[kind].name} details.`);
    card.dataset.cardDetail = kind;
    card.append(image(kind), el("span", CARDS[kind].name));
    if (count !== null) card.append(el("strong", `×${count}`));
    row.append(card);
    list.append(row);
  }
  return list;
}

function showDialog(title, description, entries) {
  const dialog = get("table-dialog");
  delete dialog.dataset.victory;
  get("dialog-title").textContent = title;
  const body = get("dialog-content");
  body.replaceChildren();
  if (description) body.append(el("p", description));
  if (entries?.length) body.append(summaryCards(entries, kind => showCardDetails(kind, {
    back: () => {
      showDialog(title, description, entries).querySelector(`[data-card-detail="${kind}"]`)?.focus();
    },
    backLabel: "Back to discarded cards"
  })));
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  return body;
}

function showCardDetails(kind, { context, rulesKind = kind, back, backLabel = "Back to piles", effect } = {}) {
  const definition = CARDS[kind];
  const body = showDialog(definition.name);
  const detail = el("div", "", "card-detail");
  const copy = el("div", "", "card-detail-copy");
  const type = rulesKind !== kind ? "Glintine copy" : definition.type === "item"
    ? (definition.timing === "before" ? "Item · Before placement" : "Item · End of turn") : `${definition.colour} character`;
  copy.append(el("p", type, "card-detail-type"), el("p", CARDS[rulesKind].description));
  if (context) copy.append(el("p", context, "muted"));
  if (effect) copy.append(button(effect.label, () => {
    get("table-dialog").close();
    perform(effect.action);
  }, "primary", effect.hint));
  detail.append(face(kind, context, null), copy);
  body.append(detail);
  if (back) body.append(button(backLabel, back, "secondary card-detail-back"));
  get("dialog-title").focus({ preventScroll: true });
}

function showVictory(view) {
  const { winner, winningLine } = view;
  const body = showDialog(`${view.players[winner.seat].name} wins!`, winner.condition);
  if (!winningLine) return;
  get("table-dialog").dataset.victory = winningLine.theme;
  const stage = el("div", "", "victory-stage");
  const confetti = el("div", "", "victory-confetti");
  confetti.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 12; index++) {
    const particle = el("span");
    particle.style.setProperty("--x", `${(index * 37) % 100}%`);
    particle.style.setProperty("--y", `${-30 - (index * 29) % 150}px`);
    particle.style.setProperty("--delay", `${(index % 5) * .06}s`);
    confetti.append(particle);
  }
  const cards = el("div", "", "victory-cards");
  cards.setAttribute("aria-label", "Winning cards");
  for (const [index, entry] of winningLine.cards.entries()) {
    const details = [entry.copy && `Copies ${CARDS[entry.copy].name}`,
      entry.points && `+${entry.points} ${winningLine.theme}`].filter(Boolean).join(" · ");
    const card = face(entry.kind, details, null, "victory-card");
    card.style.setProperty("--delay", `${Math.min(index, 10) * .09}s`);
    card.style.setProperty("--lean", index % 2 ? "12deg" : "-12deg");
    cards.append(card);
  }
  stage.append(confetti, cards);
  body.append(stage);
}

function showPiles(view, selected = "deck", focusCard = null) {
  const body = showDialog("Card piles");
  const switcher = el("div", "", "pile-switcher");
  switcher.setAttribute("role", "group");
  switcher.setAttribute("aria-label", "Choose a card pile");
  let activeButton;
  for (const [kind, caption] of [["deck", `Deck · ${view.deckSize}`], ["discard", `Discard · ${view.discard.length}`]]) {
    const tab = button(caption, () => showPiles(view, kind), "secondary");
    tab.setAttribute("aria-pressed", String(kind === selected));
    switcher.append(tab);
    if (kind === selected) activeButton = tab;
  }
  body.append(switcher);
  const openCard = kind => showCardDetails(kind, {
    back: () => showPiles(view, selected, kind),
    backLabel: selected === "deck" ? "Back to deck" : "Back to discard"
  });

  if (selected === "discard") {
    if (view.discard.length) body.append(summaryCards(totalCards(view.discard), openCard));
    else body.append(el("p", "The discard pile is empty."));
  } else if (!view.deckSize) {
    body.append(el("p", "The deck is empty."));
  } else {
    const details = view.deckAvailability;
    const characters = CATALOG.flatMap(card => details.characters[card.id] ? [[card.id, details.characters[card.id]]] : []);
    if (characters.length) body.append(el("h3", "Remaining characters"), summaryCards(characters, openCard));
    if (details.itemCount) {
      const items = CATALOG.filter(card => details.possibleItems.includes(card.id)).map(card => [card.id, null]);
      body.append(el("h3", `Possible items · ${details.itemCount} in deck`),
        el("p", "The list includes items that could be in a private hand."), summaryCards(items, openCard));
    }
  }
  const focused = focusCard && body.querySelector(`[data-card-detail="${focusCard}"]`);
  (focused || activeButton)?.focus();
}

function shouldUseDeck(view) {
  return view.chooser !== null && !isComputer(view.chooser) &&
    (viewer === null || (isDrawPhase(view) && view.nextType === "item"));
}

function useDeck() {
  if (busy) return;
  const view = readView();
  if (isComputer(view.chooser)) {
    showPiles(view);
    return;
  }
  if (viewer === null && view.chooser !== null) {
    viewer = view.chooser;
    choice = newChoice();
    render();
    if (isDrawPhase(view) && view.nextType === "item") perform({ type: "draw" });
    else get("play-area").querySelector(".tower-trigger, .actions button")?.focus({ preventScroll: true });
  } else if (isDrawPhase(view) && view.nextType === "item") {
    perform({ type: "draw" });
  } else {
    showPiles(view);
  }
}

function renderPiles(view) {
  const waiting = viewer === null && view.chooser !== null && !isComputer(view.chooser);
  const deckHint = waiting ? `Pass to ${view.players[view.chooser].name}. Click to ${isDrawPhase(view) && view.nextType === "item"
    ? "begin their turn and draw the next item" : "begin their decision"}.`
    : shouldUseDeck(view) ? "Click to draw the next item into your private turn."
    : "See which cards could still be in the deck.";
  const deck = button("", useDeck, `pile-button deck-pile${shouldUseDeck(view) ? " is-available" : ""}`, deckHint);
  deck.id = "deck-card";
  deck.dataset.focus = "deck";
  deck.setAttribute("aria-label", waiting ? "Deck, begin " + view.players[view.chooser].name + "’s turn or decision"
    : shouldUseDeck(view) ? "Draw item from deck" : "Deck contents");
  if (view.nextType) deck.dataset.cardType = view.nextType;
  deck.append(el("span", "", "pile-art card-back"), el("strong", `Deck · ${view.deckSize}`));

  const discard = button("", () => showPiles(view, "discard"), "pile-button discard-pile", "Show cards and totals in the discard pile.");
  discard.id = "discard-card";
  discard.setAttribute("aria-label", "Discard totals");
  const last = view.discard.at(-1);
  if (last) discard.append(image(last.kind, "pile-art discard-art"));
  else discard.append(el("span", "", "pile-art discard-outline"));
  discard.append(el("strong", `Discard · ${view.discard.length}`));
  const browse = button("Browse piles", () => showPiles(view), "pile-browse", "Browse both piles and select a card to read its rules.");
  get("piles").replaceChildren(deck, discard, browse);
}

function isDrawPhase(view) {
  return view.phase === "draw" || view.phase === "rebuild";
}

function chosenItem(view) {
  return view.items.find(item => item.kind === choice.item);
}

function confirmed(key, label, hint, action, tone = "") {
  const armed = choice.mark === key;
  return {
    key,
    label: armed ? "Click again" : label,
    hint: armed ? `Click again to ${hint}` : `Select here to ${hint}`,
    armed, tone,
    activate: () => {
      if (busy) return;
      if (armed) perform(action);
      else choose({ mark: key }, key);
    }
  };
}

function towerAction(view, seat, id) {
  if (viewer === null || viewer !== view.chooser) return null;
  const key = "tower-" + id;
  const item = chosenItem(view);
  if (item) {
    if (item.kind === "revive") {
      const target = item.targets.find(target => target.id === choice.revive && target.tower === id);
      if (target) return confirmed(key, "Revive here", `revive ${CARDS[target.kind].name} here.`,
        { type: "item", kind: "revive", target: id, id: target.id });
    } else if (["switch", "delivery"].includes(item.kind) && item.targets?.includes(id)) {
      return confirmed(key, "Redirect here", `play ${CARDS[item.kind].name} and send the draw here.`,
        { type: "item", kind: item.kind, target: id });
    }
    return null;
  }
  if (isDrawPhase(view) && view.targets.includes(id)) {
    const next = (view.active + 1) % view.players.length;
    const kind = seat === view.active ? "own" : seat === next ? "force" : "retaliate";
    const label = { own: "Nominate", force: "Force", retaliate: "Retaliate" };
    const hints = { own: "draw a character for your tower.", force: "force your draw onto this player’s tower.",
      retaliate: "use your retaliation to draw for this tower." };
    return confirmed(key, label[kind], hints[kind], { type: "draw", target: id }, kind);
  }
  if (view.phase === "before" && view.nomination === id && view.pending && CARDS[view.pending.kind].type === "character") {
    return { key, label: "Place here", armed: true, tone: "own",
      hint: "Resolve the revealed character here, including any magnetic attraction or conflict.",
      activate: () => perform({ type: "resolve" }) };
  }
  if (view.phase === "combine") {
    const sources = view.combine.filter(([from]) => id === from);
    const destination = view.combine.some(([from, to]) => choice.starter === from && id === to);
    if (destination) return { key, label: "Combine here", armed: true,
      hint: "Move the selected starting card here and resolve its effects.",
      activate: () => perform({ type: "combine", from: choice.starter, target: id }) };
    if (sources.length) return { key, label: choice.starter === id ? "Selected" : "Move starter",
      armed: choice.starter === id, hint: "Select this starting card to move onto your other tower.",
      activate: () => { if (!busy) choose({ starter: choice.starter === id ? null : id }, key); } };
  }
  if (view.phase === "junction") {
    if (view.junction.tower === id) return confirmed(key, "Split", "split this tower into two branches.",
      { type: "junction", mode: "split" });
    if (view.junction.partners.includes(id)) return confirmed(key, "Join", "connect this tower to Sombribbit.",
      { type: "junction", mode: "join", target: id });
  }
  return null;
}

function shownUnits(units) {
  const result = [];
  for (const [index, entry] of units.entries()) {
    const ids = entry.cards.map(card => card.id);
    if (entry.kind === "glintine" && ["scruffle", "foravore"].includes(entry.copy) && result.at(-1)?.kind === entry.copy) {
      const below = result.pop();
      result.push({
        kind: entry.copy === "scruffle" ? "scrufford" : "chowrex",
        description: `${CARDS[below.kind].name} + Glintine`,
        rulesKind: "glintine",
        ids: [...below.ids, ...ids],
        index
      });
    } else {
      const description = entry.copy ? `Glintine copies ${CARDS[entry.copy].name}`
        : entry.cards.length > 1 ? entry.cards.map(card => CARDS[card.kind].name).join(" + ") : "";
      result.push({ kind: entry.kind, description, ids, index });
    }
  }
  return result;
}

function face(kind, description, control, className = "") {
  const definition = CARDS[kind];
  const hint = [definition.name, description, definition.description, control?.hint].filter(Boolean).join(". ");
  const card = control ? button("", control.activate, `card-face ${className}`, hint)
    : el("div", "", `card-face ${className}`);
  card.dataset.kind = kind;
  card.title = hint;
  card.dataset.colour = definition.colour?.toLowerCase() ?? "item";
  if (!control?.compact) {
    const art = el("span", "", "face-art");
    art.append(image(kind));
    card.append(art);
  }
  card.append(el("span", definition.name.toUpperCase(), "face-name"));
  if (control) {
    card.classList.add(control.information ? "card-inspectable" : "is-available");
    card.classList.toggle("is-armed", !!control.armed);
    if (control.key) card.dataset.focus = control.key;
    card.setAttribute("aria-label", control.hint);
    if (control.armed !== undefined) card.setAttribute("aria-pressed", String(control.armed));
  }
  return card;
}

function cardInformation(kind, context, { compact = false, effect, rulesKind } = {}) {
  return {
    compact,
    information: !effect,
    hint: `View ${CARDS[kind].name} details.${effect ? " " + effect.hint : ""}`,
    activate: () => showCardDetails(kind, { context, effect, rulesKind })
  };
}

function towerCard(entry, { compact = false, target, tower } = {}) {
  const name = CARDS[entry.kind].name;
  const effect = target && {
    label: target.cost === 2 ? "Use Max Repellent" : "Use Repellent",
    hint: `Remove ${name} using ${target.cost} Repellent${target.cost === 1 ? "" : "s"}.`,
    action: { type: "item", kind: "repellent", target: tower, index: entry.index }
  };
  const control = cardInformation(entry.kind, entry.description, { compact, effect, rulesKind: entry.rulesKind });
  const card = face(entry.kind, entry.description, control, compact ? "compact-card" : "tower-top");
  card.dataset.physical = entry.ids.join(" ");
  return card;
}

function towerSegment(view, player, node, proposedTower) {
  const box = el("section", "", "tower");
  box.dataset.tower = node.id;
  if (node.id === proposedTower) box.classList.add("computer-target");
  const action = towerAction(view, player.seat, node.id);
  if (action) {
    box.classList.add("is-available");
    if (action.armed) box.classList.add("is-armed");
    if (action.tone) box.dataset.tone = action.tone;
  }
  if (node.closed) box.classList.add("closed");
  if (node.kind !== "stack") {
    box.classList.add("junction");
    box.append(towerCard({
      kind: "sombribbit", description: node.kind === "join" ? "Joined towers" : "Split branches",
      ids: node.cards.flatMap(entry => entry.cards.map(card => card.id))
    }, { compact: true }));
    return box;
  }
  const heading = el("div", "", "tower-heading");
  heading.append(el("h3", node.label));
  if (node.closed || node.locked) heading.append(el("span", node.closed ? "Destroyed" : "Locked", "status"));
  box.append(heading);
  if (node.score) {
    const totals = el("p", "", "score");
    for (const [colour, goal] of [["Black", 4], ["Brown", 4], ["White", 7]]) {
      const score = el("span", `${colour} ${node.score[colour]}/${goal}`);
      score.dataset.colour = colour;
      totals.append(score);
    }
    box.append(totals);
  }
  const units = shownUnits(node.cards);
  const item = chosenItem(view);
  const targets = item?.kind === "repellent" ? item.targets.filter(entry => entry.tower === node.id) : [];
  const makeCard = (entry, compact) => towerCard(entry, {
    compact, target: targets.find(target => target.index === entry.index), tower: node.id
  });
  const stack = el("div", "", "tower-stack");
  stack.setAttribute("role", "group");
  stack.setAttribute("aria-label", `${node.label} cards, from top to base`);
  if (!units.length) stack.append(el("span", node.closed ? "Unavailable" : "Empty tower", "empty-tower"));
  else {
    stack.append(makeCard(units.at(-1), false));
    if (units.length > 1) {
      const history = el("div", "", "stack-history");
      history.title = "Cards beneath the top card. Scroll to view the full stack.";
      history.append(...units.slice(0, -1).reverse().map(entry => makeCard(entry, true)));
      stack.append(history);
    }
  }
  box.append(stack);
  if (action) {
    const trigger = button("", action.activate, "tower-trigger", action.hint);
    trigger.dataset.focus = action.key;
    trigger.setAttribute("aria-label", `${action.label} ${player.name}’s ${node.label}. ${action.hint}`);
    trigger.setAttribute("aria-pressed", String(action.armed));
    trigger.append(el("span", action.label));
    box.append(trigger);
    box.addEventListener("click", event => {
      if (!busy && !event.target.closest("button, .stack-history")) action.activate();
    });
  }
  return box;
}

const places = {
  2: ["south", "north"],
  3: ["south", "west", "east"],
  4: ["south", "west", "north", "east"]
};

function handFan(player) {
  const fan = el("div", "", "hand-fan");
  fan.id = `hand-seat-${player.seat}`;
  fan.title = `${player.name} has ${player.handSize} private item cards.`;
  fan.setAttribute("aria-label", fan.title);
  const cards = el("span", "", "fan-cards");
  cards.setAttribute("aria-hidden", "true");
  const visible = Math.min(player.handSize, 7);
  for (let index = 0; index < visible; index++) {
    const back = el("span", "", "mini-back");
    back.style.setProperty("--tilt", `${(index - (visible - 1) / 2) * 7}deg`);
    cards.append(back);
  }
  if (visible) fan.append(cards);
  if (!visible || player.handSize > visible) {
    fan.append(el("span", visible ? `+${player.handSize - visible}` : "Empty hand", "fan-label"));
  }
  return fan;
}

function renderBoard(view, plan) {
  const board = get("board");
  const focus = view.chooser ?? view.active;
  const count = view.players.length;
  const proposedTower = plan?.action.target ?? (plan?.action.type === "resolve" ? view.nomination :
    plan?.action.type === "junction" ? view.junction.tower : null);
  get("play-area").dataset.players = count;
  const players = [...view.players].sort((a, b) => (a.seat - focus + count) % count - (b.seat - focus + count) % count);
  board.replaceChildren(...players.map((player, index) => {
    const panel = el("section", "", "player");
    panel.dataset.playerSeat = player.seat;
    panel.dataset.position = places[count][index];
    if (player.seat === focus) panel.classList.add("front");
    const header = el("div", "", "player-header");
    const name = el("h2", player.name);
    if (isComputer(player.seat)) name.append(el("span", "Computer", "computer-tag"));
    header.append(name, handFan(player));
    panel.append(header);
    const components = el("div", "", "components");
    for (const group of getGroups(player)) {
      const connected = el("div", "", group.length === 1 ? "structure" : "structure connected");
      for (const tier of group) {
        const row = el("div", "", "structure-tier");
        for (const node of tier) row.append(towerSegment(view, player, node, proposedTower));
        connected.append(row);
      }
      components.append(connected);
    }
    panel.append(components);
    return panel;
  }));
}

function itemHint(item) {
  const choiceText = {
    switch: "Select Switch, then choose one of your highlighted towers.",
    delivery: "Select Delivery, then choose a highlighted tower.",
    revive: "Select Revive, then select a recent discard and its original tower.",
    repellent: "Select Repellent, then choose a highlighted blocker.",
    return: "Select Return, then click it again to draw a replacement for the original tower.",
    rebuild: "Select Rebuild, then click it again to clear your towers and begin the five draws.",
    inspect: `Select Inspect, then click it again to view up to ${INSPECT_LIMIT} cards.`
  };
  return choiceText[item.kind];
}

function selectItem(item, key) {
  if (busy) return;
  if (choice.item === item.kind && !item.targets) {
    perform({ type: "item", kind: item.kind });
    return;
  }
  const candidates = item.kind === "revive" ? new Set(item.targets.map(option => option.id)) : new Set();
  choose({ item: choice.item === item.kind ? null : item.kind, mark: null,
    revive: candidates.size === 1 ? [...candidates][0] : null }, key);
}

function renderHand(view) {
  const hand = get("hand");
  hand.hidden = viewer === null || ["junction", "combine", "won", "exhausted"].includes(view.phase);
  get("hand-closed").hidden = !hand.hidden;
  hand.replaceChildren();
  if (hand.hidden) return;
  const heading = el("div", "", "hand-heading");
  heading.append(el("h2", `${view.players[viewer].name}’s private hand`), button("Hide hand", () => {
    if (busy) return;
    viewer = null;
    choice = newChoice();
    render();
    focusChoice("deck");
  }, "quiet", "Hide card faces until this player clicks the deck again."));
  const cards = el("div", "", "hand-cards");
  cards.id = "hand-cards";
  cards.dataset.seat = viewer;
  const ordered = view.hand.toSorted((a, b) => CARDS[a.kind].name.localeCompare(CARDS[b.kind].name));
  for (const entry of ordered) {
    const item = view.items.find(item => item.kind === entry.kind);
    const key = "item-" + entry.id;
    const armed = choice.item === entry.kind;
    const hint = !item ? "" : !armed ? itemHint(item) : item.targets
      ? `Deselect ${CARDS[entry.kind].name} and return to your other choices.`
      : `Click again to play ${CARDS[entry.kind].name}.`;
    const control = item ? { key, hint, armed, activate: () => selectItem(item, key) } : cardInformation(entry.kind);
    cards.append(face(entry.kind, CARDS[entry.kind].timing === "before" ? "Before placement" : "End of turn", control));
  }
  if (!view.hand.length) cards.append(el("p", "No items in hand.", "muted"));
  hand.append(heading, cards);
}

function inspectionControls(view, panel) {
  if (inspection.length !== view.inspection.length || inspection.some(id => !view.inspection.some(card => card.id === id))) {
    inspection = view.inspection.map(card => card.id);
  }
  const list = el("ol", "", "inspection");
  for (const [index, id] of inspection.entries()) {
    const entry = el("li");
    const card = view.inspection.find(card => card.id === id);
    const position = `Position ${index + 1} from top`;
    entry.append(face(card.kind, position, cardInformation(card.kind, position)));
    const moves = el("div", "", "inspection-actions");
    for (const [label, offset] of [["←", -1], ["→", 1]]) {
      const hint = `Move ${CARDS[card.kind].name} ${offset < 0 ? "closer to" : "away from"} the top of the deck.`;
      const focus = `inspect-${id}-${offset}`;
      const move = button(label, () => {
        [inspection[index], inspection[index + offset]] = [inspection[index + offset], inspection[index]];
        render();
        focusChoice(focus);
      }, "secondary", hint);
      move.dataset.focus = focus;
      move.disabled = !inspection[index + offset];
      move.setAttribute("aria-label", hint);
      moves.append(move);
    }
    entry.append(moves);
    list.append(entry);
  }
  panel.append(list, button("Keep this order", () => perform({ type: "inspect", order: inspection }), "primary",
    "Save the private order, from left (top) to right."));
}

function reviveCards(view, panel) {
  const item = chosenItem(view);
  if (item?.kind !== "revive") return;
  const options = new Map(item.targets.map(option => [option.id, option]));
  if (options.size < 2) return;
  const row = el("div", "", "revive-cards");
  for (const option of options.values()) {
    const key = "revive-" + option.id;
    row.append(face(option.kind, "Recent discard", { key, armed: choice.revive === option.id,
      hint: `Select ${CARDS[option.kind].name} to revive, then choose the highlighted original tower.`,
      activate: () => { if (!busy) choose({ revive: option.id, mark: null }, key); } }));
  }
  panel.append(row);
}

function renderActions(view, plan) {
  const panel = get("actions");
  panel.replaceChildren();
  if (view.winner) {
    panel.append(button(`${view.players[view.winner.seat].name} wins · ${view.winner.condition}`, () => showVictory(view), "result",
      "Show the winning cards and replay the celebration."));
    return;
  }
  if (view.phase === "exhausted") {
    panel.append(el("p", "The deck and discard pile are empty.", "result"));
    return;
  }
  if (plan) {
    const explanation = el("section", "", "computer-proposal");
    explanation.setAttribute("aria-live", "polite");
    if (view.pending) {
      const draw = face(view.pending.kind, "Computer’s revealed draw", cardInformation(view.pending.kind), "revealed");
      draw.id = "reveal-card";
      explanation.append(draw);
    }
    explanation.append(el("h2", plan.title), el("p", plan.reason));
    const confirm = button("Confirm computer action", () => perform(plan.action, view.chooser), "primary",
      `Confirm this step. ${plan.title}.`);
    confirm.dataset.focus = "confirm-computer";
    explanation.append(confirm);
    panel.append(explanation);
    return;
  }
  if (viewer === null) return;
  if (view.phase === "combine") {
    panel.append(button("Keep separate", () => perform({ type: "keep" }), "secondary", "Skip combining and keep the starting cards in their own towers."));
  } else if (isDrawPhase(view) && view.nextType === "character" && !view.targets.length) {
    panel.append(button("Skip draw", () => perform({ type: "draw" }), "primary", "Continue to the end of the turn because no tower can receive a character."));
  } else if (view.phase === "before") {
    const card = face(view.pending.kind, "Revealed draw", cardInformation(view.pending.kind), "revealed");
    card.id = "reveal-card";
    panel.append(card);
    const item = CARDS[view.pending.kind].type === "item";
    panel.append(button(item ? "Keep item" : "Skip item", () => perform({ type: "resolve" }), "secondary",
      item ? "Keep the drawn item in your private hand." : "Resolve the character without playing an item."));
  } else if (view.phase === "end") {
    panel.append(button("End turn", () => perform({ type: "end" }), "primary", "Skip any optional item and pass clockwise."));
    reviveCards(view, panel);
  } else if (view.phase === "inspect") {
    inspectionControls(view, panel);
  }
  if (chosenItem(view)) panel.append(button("Cancel item", () => choose(newChoice(), "deck"), "quiet",
    "Deselect the item and return to the current turn options."));
}

function phaseHint(view) {
  if (view.chooser === null) return "";
  if (isComputer(view.chooser)) return `Review and confirm ${view.players[view.chooser].name}’s next action.`;
  if (viewer === null) return `Pass to ${view.players[view.chooser].name} and click the deck.`;
  const option = chosenItem(view);
  if (option) return itemHint(option);
  if (isDrawPhase(view)) {
    const rebuild = view.phase === "rebuild" ? `Rebuild · ${view.rebuildLeft} draws left. ` : "";
    if (view.nextType === "item") return rebuild + "Click the highlighted deck to draw an item.";
    if (!view.targets.length) return rebuild + "No eligible tower. Skip this character draw.";
    return rebuild + (choice.mark ? "Click the selected tower again to draw." : "Choose a highlighted tower before drawing.");
  }
  const hints = {
    combine: choice.starter ? "Choose the other highlighted tower to combine." : "Choose a starting card to move, or keep your towers separate.",
    junction: "Select a highlighted tower to split or join, then click again to confirm.",
    before: "Choose a highlighted item, place the revealed card, or skip the item.",
    end: "Play a highlighted item from your hand or end your turn.",
    inspect: "Arrange the cards from the top of the deck on the left."
  };
  return hints[view.phase] ?? "";
}

function render() {
  const view = readView();
  const plan = isComputer(view.chooser) ? planComputerTurn(game.view(view.chooser)) : null;
  const hint = get("turn-hint");
  hint.textContent = phaseHint(view);
  hint.hidden = !hint.textContent;
  renderPiles(view);
  renderBoard(view, plan);
  renderActions(view, plan);
  renderHand(view);
  get("activity").replaceChildren(...view.log.toReversed().map(event => {
    const item = el("li", event.message);
    item.dataset.kind = event.type;
    return item;
  }));
  return view;
}

setupInputs();
get("setup-form").addEventListener("submit", start);
get("new-game").addEventListener("click", () => {
  if (busy || (game.view().chooser !== null && !window.confirm("End this game and return to setup?"))) return;
  viewer = null;
  get("table").hidden = true;
  document.body.classList.remove("game-open");
  get("setup").hidden = false;
  get("new-game").hidden = true;
  report();
  window.scrollTo(0, 0);
});
