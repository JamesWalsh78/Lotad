import { CARDS, POINT_COLOURS, WIN_POINTS, isRed } from "./cards.js";
import {
  detonate, joinOptions, magneticTarget, makeJunction, openTower, placeCharacter, placementPoints,
  repel, scoring, winningTower
} from "./towers.js";

const WIN = 100;
const quietEffects = {
  check() {},
  discard() {},
  log() {},
  label: () => "",
  playerName: () => ""
};

function publicBoards(view) {
  return view.players.map(({ seat, bases, nodes }) => ({
    seat,
    board: {
      seat,
      bases,
      nextId: Math.max(0, ...nodes.map(node => Number(node.id.match(/-s(\d+)$/)?.[1] ?? 0))),
      nodes: Object.fromEntries(nodes.map(node => [node.id, node]))
    }
  }));
}

function owner(boards, id) {
  return boards.find(player => Object.hasOwn(player.board.nodes, id));
}

function label(view, id) {
  const player = view.players.find(player => player.nodes.some(node => node.id === id));
  return `${player.name}’s ${player.nodes.find(node => node.id === id).label}`;
}

function strength(board) {
  let best = 0;
  let total = 0;
  let choices = 0;
  for (const node of placementPoints(board)) {
    const scores = scoring(board, node.id);
    const progress = Math.max(...POINT_COLOURS.map(colour => (scores[colour] / WIN_POINTS[colour]) ** 2));
    const open = openTower(node);
    const threat = progress * (open ? 1 : .52) + (open && scores.endsInToadl ? .21 : 0);
    best = Math.max(best, threat);
    total += threat;
    if (open) choices++;
  }
  return best + .12 * total + .05 * choices;
}

function value(boards, seat) {
  const winner = boards.find(player => winningTower(player.board));
  if (winner) return winner.seat === seat ? WIN : -WIN;
  const own = strength(boards[seat].board);
  const opponents = boards.filter(player => player.seat !== seat);
  return own - .82 * Math.max(...opponents.map(player => strength(player.board)));
}

function best(options) {
  return options.reduce((top, option) => !top || option.score > top.score ? option : top, null);
}

function junctionChoices(boards, seat, cardId, partners) {
  const options = [{ mode: "split" }, ...partners.map(target => ({ mode: "join", target }))];
  return options.map(option => {
    const next = structuredClone(boards);
    makeJunction(next[seat].board, cardId, option.mode, option.target, quietEffects);
    return { ...option, boards: next, score: value(next, seat) };
  });
}

function previewPlacement(boards, id, kind, seat) {
  let next = structuredClone(boards);
  const card = { id: -1, kind };
  if (isRed(kind)) {
    const magnet = magneticTarget(next, id);
    const target = magnet?.id ?? id;
    detonate(owner(next, target).board, target, card, magnet, quietEffects);
  } else {
    const player = owner(next, id);
    placeCharacter(player.board, id, card, quietEffects);
    if (kind === "sombribbit" && player.board.nodes[id]?.cards.some(entry => entry.cards.some(member => member.id === card.id))) {
      const partners = joinOptions(player.board, id).map(node => node.id);
      next = best(junctionChoices(next, player.seat, card.id, partners)).boards;
    }
  }
  return value(next, seat);
}

function forecast(view, boards, id) {
  let count = 0;
  let score = 0;
  let wins = 0;
  let losses = 0;
  for (const [kind, quantity] of Object.entries(view.deckAvailability.characters)) {
    const result = previewPlacement(boards, id, kind, view.chooser);
    count += quantity;
    score += result * quantity;
    if (result === WIN) wins += quantity;
    if (result === -WIN) losses += quantity;
  }
  return { score: count ? score / count : value(boards, view.chooser), count, wins, losses };
}

function proposal(action, title, reason) {
  return { action, title, reason };
}

function drawDecision(view, boards) {
  if (view.nextType === "item") {
    return proposal({ type: "draw" }, "Draw an item", "The card back shows an item, so it can be drawn without choosing a tower.");
  }
  if (!view.targets.length) {
    return proposal({ type: "draw" }, "Skip this draw", "There are no eligible towers for a character draw.");
  }
  const choice = best(view.targets.map(target => ({ target, ...forecast(view, boards, target) })));
  const chance = number => `${Math.round(100 * number / choice.count)}%`;
  const results = [];
  if (choice.wins) results.push(`${chance(choice.wins)} chance of an immediate win`);
  if (choice.losses) results.push(`${chance(choice.losses)} chance of an immediate loss`);
  const details = results.length ? ` It estimates a ${results.join(" and a ")}.` : "";
  return proposal({ type: "draw", target: choice.target }, `Nominate ${label(view, choice.target)} and draw`,
    `This tower gives the best average outcome across ${choice.count} possible character draws.${details}`);
}

function beforeDecision(view, boards) {
  const kind = view.pending.kind;
  if (CARDS[kind].type === "item") {
    return proposal({ type: "resolve" }, "Keep the item", "Item draws go into the computer player’s private hand.");
  }
  const seat = view.chooser;
  const baseline = previewPlacement(boards, view.nomination, kind, seat);
  const alternatives = [];
  for (const item of view.items) {
    if (item.kind === "return" && view.deckSize) {
      const estimate = view.nextType === "item" ? value(boards, seat) + .08
        : forecast(view, boards, view.nomination).score;
      alternatives.push({
        score: estimate - .11,
        action: { type: "item", kind: "return" },
        title: `Play Return on ${CARDS[kind].name}`,
        reason: `The replacement has a better expected outcome on ${label(view, view.nomination)}.`
      });
    } else if (["switch", "delivery"].includes(item.kind)) {
      for (const target of item.targets) {
        alternatives.push({
          score: previewPlacement(boards, target, kind, seat) - .08,
          action: { type: "item", kind: item.kind, target },
          title: `Play ${CARDS[item.kind].name} to target ${label(view, target)}`,
          reason: `${CARDS[kind].name} improves the visible position more at this destination.`
        });
      }
    }
  }
  const alternative = best(alternatives);
  if (alternative && alternative.score > baseline) return alternative;
  return proposal({ type: "resolve" }, `Resolve ${CARDS[kind].name} at ${label(view, view.nomination)}`,
    "Continue with the nominated tower and apply any card effects.");
}

function setupDecision(view, boards) {
  const seat = view.chooser;
  const options = view.combine.map(([from, target]) => {
    const next = structuredClone(boards);
    const board = next[seat].board;
    const { cards: [card] } = board.nodes[from].cards.pop();
    placeCharacter(board, target, card, quietEffects);
    return { from, target, score: value(next, seat) };
  });
  const move = best(options);
  if (move && move.score > value(boards, seat) + .015) {
    return proposal({ type: "combine", from: move.from, target: move.target },
      `Move ${label(view, move.from)} onto ${label(view, move.target)}`, "Combining improves the starting position.");
  }
  return proposal({ type: "keep" }, "Keep the starting towers separate", "Keeping both starting cards in place gives as good a starting position.");
}

function endDecision(view, boards) {
  const seat = view.chooser;
  const baseline = value(boards, seat);
  const options = [];
  for (const item of view.items) {
    if (item.kind === "revive") {
      for (const target of item.targets) options.push({
        score: previewPlacement(boards, target.tower, target.kind, seat) - .08,
        action: { type: "item", kind: "revive", target: target.tower, id: target.id },
        title: `Revive ${CARDS[target.kind].name}`,
        reason: `Returning it to ${label(view, target.tower)} improves the visible position.`
      });
    } else if (item.kind === "repellent") {
      for (const target of item.targets) {
        const next = structuredClone(boards);
        repel(next[seat].board, target, quietEffects);
        options.push({
          score: value(next, seat) - .06 * target.cost,
          action: { type: "item", kind: "repellent", target: target.tower, index: target.index },
          title: `Use ${target.cost === 2 ? "Max Repellent" : "Repellent"} on ${CARDS[target.kind].name}`,
          reason: `Removing it from ${label(view, target.tower)} improves the visible position.`
        });
      }
    } else if (item.kind === "rebuild" && view.deckSize >= 4 && strength(boards[seat].board) < .28) {
      options.push({
        score: baseline + .13,
        action: { type: "item", kind: "rebuild" },
        title: "Play Rebuild",
        reason: "The current towers have little scoring progress, so the extra draws are worth trying."
      });
    } else if (item.kind === "inspect" && view.deckSize >= 2) {
      options.push({
        score: baseline + .06,
        action: { type: "item", kind: "inspect" },
        title: "Play Inspect",
        reason: "Looking at up to five cards gives the computer a chance to leave a less favourable draw on top for the next player."
      });
    }
  }
  const item = best(options);
  if (item && item.score > baseline) return item;
  return proposal({ type: "end" }, "End the turn", "Keep the remaining items for later and pass clockwise.");
}

function inspectDecision(view, boards) {
  const successor = (view.chooser + 1) % boards.length;
  const neighbour = (successor + 1) % boards.length;
  const targets = [successor, neighbour].flatMap(seat =>
    placementPoints(boards[seat].board).filter(openTower).map(node => node.id));
  const currentValue = value(boards, successor);
  const rated = view.inspection.map(card => {
    const score = CARDS[card.kind].type === "item" ? currentValue + .08 : targets.length
      ? Math.max(...targets.map(target => previewPlacement(boards, target, card.kind, successor)))
      : currentValue;
    return { id: card.id, score };
  });
  const order = rated.sort((a, b) => a.score - b.score).map(card => card.id);
  return proposal({ type: "inspect", order }, `Reorder ${order.length} inspected ${order.length === 1 ? "card" : "cards"}`,
    "The computer moves the draw it estimates is least helpful to the next player to the top. The inspected cards stay private.");
}

// The order is visible to the computer only while resolving its own Inspect action.
export function planComputerTurn(view) {
  const boards = publicBoards(view);
  switch (view.phase) {
    case "combine":
      return setupDecision(view, boards);
    case "junction": {
      const { tower, partners } = view.junction;
      const connector = boards[view.chooser].board.nodes[tower].cards.find(entry => entry.kind === "sombribbit").cards[0];
      const choice = best(junctionChoices(boards, view.chooser, connector.id, partners));
      const title = choice.mode === "join" ? `Join with ${label(view, choice.target)}` : "Split into two branches";
      return proposal({ type: "junction", mode: choice.mode, target: choice.target }, title,
        "This gives the stronger scoring position from the available connections.");
    }
    case "draw":
    case "rebuild":
      return drawDecision(view, boards);
    case "before":
      return beforeDecision(view, boards);
    case "inspect":
      return inspectDecision(view, boards);
    case "end":
      return endDecision(view, boards);
    default:
      return null;
  }
}
