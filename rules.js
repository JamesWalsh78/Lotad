import { CATALOG } from "./cards.js";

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
