const get = id => document.getElementById(id);
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const rect = node => node?.isConnected ? node.getBoundingClientRect() : null;
const center = box => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 });

function cardLocations() {
  const cards = new Map();
  for (const element of document.querySelectorAll("#play-area [data-physical]")) {
    const box = rect(element);
    const clips = [rect(element.closest(".stack-history")), rect(element.closest(".components"))];
    const visible = clips.every(clip => !clip || (box.bottom > clip.top && box.top < clip.bottom));
    for (const id of element.dataset.physical.split(" ").map(Number)) {
      cards.set(id, { element, kind: element.dataset.kind, box: visible ? box : null });
    }
  }
  return cards;
}

function seatLocations() {
  return new Map(Array.from(document.querySelectorAll("[data-player-seat]"), element =>
    [element.dataset.playerSeat, { element, box: rect(element) }]));
}

function towerLocations() {
  return new Map(Array.from(document.querySelectorAll("[data-tower]"), element =>
    [element.dataset.tower, rect(element)]));
}

export function captureTable() {
  return {
    cards: cardLocations(),
    seats: seatLocations(),
    towers: towerLocations(),
    deck: rect(get("deck-card")),
    discard: rect(get("discard-card")),
    reveal: rect(get("reveal-card"))
  };
}

function fly(kind, start, end, { collapse = false, delay = 0, turn = 0 } = {}) {
  if (!start || !end || reducedMotion()) return Promise.resolve();
  const from = center(start);
  const to = center(end);
  const width = Math.min(92, Math.max(52, start.width));
  const mover = document.createElement(kind ? "img" : "span");
  mover.className = `flying-card${kind ? "" : " flying-back"}`;
  if (kind) {
    mover.src = `assets/rules/${kind}.jpg`;
    mover.alt = "";
  }
  Object.assign(mover.style, {
    left: `${from.x}px`,
    top: `${from.y}px`,
    width: `${width}px`
  });
  get("animation-layer").append(mover);
  const x = to.x - from.x;
  const y = to.y - from.y;
  const animation = mover.animate([
    { transform: "translate(-50%, -50%) scale(.82)", opacity: .95 },
    { transform: `translate(calc(-50% + ${x * .5}px), calc(-50% + ${y * .5 - 34}px)) rotate(${turn}deg) scale(1.08)`, opacity: 1 },
    { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) rotate(${collapse ? turn * 1.6 : 0}deg) scale(${collapse ? .48 : .84})`,
      opacity: collapse ? .12 : 1 }
  ], { delay, duration: collapse ? 510 : 440, easing: "cubic-bezier(.23,.75,.32,1)", fill: "both" });
  return animation.finished.catch(() => {}).finally(() => mover.remove());
}

function rotateSeats(previous, current) {
  const animations = [];
  for (const [seat, { element, box }] of current.seats) {
    const earlier = previous.seats.get(seat)?.box;
    if (!earlier || !box) continue;
    const x = earlier.left - box.left;
    const y = earlier.top - box.top;
    if (Math.abs(x) + Math.abs(y) < 15) continue;
    const animation = element.animate([
      { transform: `translate(${Math.sign(x) * 7}px, ${Math.sign(y) * 7}px)`, opacity: .72 },
      { transform: "translate(0, 0) scale(1)", opacity: 1 }
    ], { duration: 390, easing: "cubic-bezier(.2,.75,.34,1)" });
    animations.push(animation.finished.catch(() => {}));
  }
  return animations;
}

function handTarget(seat) {
  const privateHand = get("hand-cards");
  return rect(privateHand?.dataset.seat === String(seat) ? privateHand : get(`hand-seat-${seat}`));
}

export async function animateTable(before, after, previous, action) {
  if (reducedMotion()) return;
  const current = captureTable();
  const last = before.log.at(-1)?.id ?? 0;
  const events = after.log.filter(event => event.id > last);
  const tasks = before.chooser !== after.chooser ? rotateSeats(previous, current) : [];

  if (after.pending && after.pending.id !== before.pending?.id) {
    tasks.push(fly(after.pending.kind, previous.deck, current.reveal));
  } else {
    const grew = after.players.find(player => player.handSize > before.players[player.seat].handSize);
    if (grew) {
      const source = action.kind === "return" ? previous.deck : previous.reveal ?? previous.deck;
      tasks.push(fly(null, source, handTarget(grew.seat)));
    }
    const placement = events.findLast(event => event.type === "place");
    const candidates = placement && [...current.cards].filter(([id, card]) =>
      card.element.closest("[data-tower]")?.dataset.tower === placement.tower &&
      previous.cards.get(id)?.element.closest("[data-tower]")?.dataset.tower !== placement.tower
    );
    if (candidates?.length) {
      const [id, card] = candidates.at(-1);
      const reveal = action.kind === "return" ? null : previous.reveal;
      const source = previous.cards.get(id)?.box ?? reveal ?? (action.kind === "revive" ? previous.discard : previous.deck);
      const kind = before.pending?.id === id ? before.pending.kind : card.kind;
      card.element.classList.add("landing");
      tasks.push(fly(kind, source, card.box).finally(() => card.element.classList.remove("landing")));
    }
  }

  if (after.actionDiscards.length) {
    const impact = events.findLast(event => ["conflict", "explosion"].includes(event.type));
    const incoming = impact && before.pending && after.actionDiscards.find(card => card.id === before.pending.id);
    const landing = incoming && (current.towers.get(impact.tower) ?? previous.towers.get(impact.tower));
    if (landing) await fly(incoming.kind, previous.reveal ?? previous.deck, landing);
    const impacted = new Set();
    for (const [index, card] of after.actionDiscards.slice(0, 10).entries()) {
      const source = previous.cards.get(card.id)?.box ??
        (card.id === incoming?.id ? landing ?? previous.reveal : null) ??
        previous.towers.get(card.tower) ?? previous.deck;
      if (card.tower) impacted.add(card.tower);
      tasks.push(fly(card.kind, source, current.discard, { collapse: true, delay: index * 38, turn: index % 2 ? -19 : 21 }));
    }
    for (const tower of impacted) {
      const element = document.querySelector(`[data-tower="${tower}"]`);
      element?.animate([{ transform: "translateX(0)" }, { transform: "translateX(-5px)" },
        { transform: "translateX(4px)" }, { transform: "translateX(0)" }], { duration: 380 });
    }
  }

  await Promise.all(tasks);
  const evolution = events.findLast(event => event.type === "transform");
  if (evolution) {
    const target = document.querySelector(`[data-tower="${evolution.tower}"] .tower-top`);
    if (target) {
      const shine = target.animate([
        { transform: "scale(.78)", filter: "brightness(1.7) drop-shadow(0 0 14px #d7ec9b)" },
        { transform: "scale(1.15)", filter: "brightness(1.18) drop-shadow(0 0 9px #d7ec9b)" },
        { transform: "scale(1)", filter: "none" }
      ], { duration: 530, easing: "ease-out" });
      await shine.finished.catch(() => {});
    }
  }
}
