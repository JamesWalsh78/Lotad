import { CARDS, CATALOG } from "./cards.js";

function textElement(tag, text, className = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function details(card) {
  if (card.type === "item") return [card.timing === "before" ? "Before placement" : "End of turn", `×${card.quantity}`].join(" · ");
  const value = card.colour === "Red" ? `Explosion type ${card.value}`
    : card.colour === "Yellow" ? `Magnet strength ${card.value}`
    : card.id === "glintine" ? "Copies the card below"
    : card.value === null ? "Blocker" : `${card.value} ${card.value === 1 ? "point" : "points"}`;
  return [card.colour, value, `×${card.quantity}`].join(" · ");
}

for (const card of CATALOG) {
  const entry = document.createElement("article");
  entry.className = "reference-card";
  entry.id = card.id;
  entry.dataset.colour = card.colour?.toLowerCase() ?? "item";
  const art = document.createElement("div");
  art.className = "card-art";
  const image = document.createElement("img");
  image.src = `assets/rules/${card.id}.jpg`;
  image.alt = "";
  image.width = 384;
  image.height = 476;
  image.loading = "lazy";
  image.decoding = "async";
  art.append(image);
  const copy = document.createElement("div");
  copy.className = "card-copy";
  copy.append(
    textElement("h3", card.name),
    textElement("p", details(card), "card-details"),
    textElement("p", card.description)
  );
  entry.append(art, copy);
  document.getElementById(`${card.type}-reference`).append(entry);
}

const lessons = [
  {
    title: "Start with two towers",
    text: "Each player receives a character on each of their two towers. You may move one starting card onto the other and leave an empty tower available.",
    examples: [["scruffle", "First tower"], ["toadl", "Second tower"]]
  },
  {
    title: "Nominate before you draw",
    text: "A character back means you choose a tower first. You can pick your own tower or force the draw onto the next player clockwise. An item back means you draw into your hand.",
    examples: [["character-back", "Choose a tower first"], ["item-back", "Draw into your hand"]]
  },
  {
    title: "Resolve the tower",
    text: "Black and Brown conflict in the same section. In this example, a new Scruffle meets Foravore above Toadl. Discard the new Scruffle, Foravore and Toadl. The original Scruffle beneath Toadl stays.",
    examples: [["scruffle", "Base stays"], ["toadl", "Blocker discarded"], ["foravore", "Discarded"], ["scruffle", "New draw discarded"]]
  },
  {
    title: "Choose when to use items",
    text: "You can play one item action per turn. Use Switch, Return or Delivery before a character lands only when you nominated your own tower. Return immediately draws a replacement for that same tower. End-of-turn items come after the draw resolves.",
    examples: [["return", "Before own placement"], ["revive", "End of turn"]]
  },
  {
    title: "Reach a winning tower",
    text: "Build at least 4 Black, 4 Brown or 7 White eligible points in a single scoring path, or put two Toadls directly together. Positive blockers preserve points below them. Negative blockers cut those points off.",
    examples: [["scrufford", "Black 4 to win"], ["chowrex", "Brown 4 to win"], ["shinyfin", "White 7 to win"], ["toadl", "Two adjacent Toadls"]]
  },
  {
    title: "Try a game",
    text: "Choose Human or Computer for each seat in setup. Computer players propose moves from the visible board and the remaining card mix. They can also use Inspect privately. Confirm each proposed action to see it happen.",
    examples: []
  }
];

const panel = document.getElementById("tutorial-slide");
const previous = document.getElementById("tutorial-previous");
const next = document.getElementById("tutorial-next");
const progress = document.getElementById("tutorial-count");
let step = 0;

function tutorialCard(kind, caption) {
  const example = document.createElement("figure");
  if (CARDS[kind]) {
    const art = document.createElement("img");
    art.src = `assets/rules/${kind}.jpg`;
    art.alt = CARDS[kind].name;
    art.width = 384;
    art.height = 476;
    example.append(art);
  } else {
    const back = textElement("span", kind === "item-back" ? "Item" : "Character", `tutorial-back ${kind}`);
    example.append(back);
  }
  example.append(textElement("figcaption", caption));
  return example;
}

function showLesson() {
  const lesson = lessons[step];
  panel.replaceChildren(textElement("h3", lesson.title), textElement("p", lesson.text));
  if (lesson.examples.length) {
    const figures = document.createElement("div");
    figures.className = "tutorial-figures";
    figures.append(...lesson.examples.map(([kind, caption]) => tutorialCard(kind, caption)));
    panel.append(figures);
  } else {
    const play = textElement("a", "Play Toadl", "tutorial-play");
    play.href = "game.html";
    panel.append(play);
  }
  progress.textContent = `${step + 1} of ${lessons.length}`;
  previous.disabled = step === 0;
  next.disabled = step === lessons.length - 1;
}

function moveLesson(amount) {
  const target = step + amount;
  if (target < 0 || target >= lessons.length) return;
  const active = document.activeElement;
  step = target;
  showLesson();
  if (next.disabled && active === next) panel.querySelector("a")?.focus();
  if (previous.disabled && active === previous) next.focus();
}

previous.addEventListener("click", () => moveLesson(-1));
next.addEventListener("click", () => moveLesson(1));
panel.parentElement.addEventListener("keydown", event => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  moveLesson(event.key === "ArrowLeft" ? -1 : 1);
});
showLesson();
