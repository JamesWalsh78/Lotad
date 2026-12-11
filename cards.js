const characters = [
  ["scruffle", "Scruffle", "Black", 1, 11, "Adds 1 Black point. It conflicts with Brown in its section of the tower."],
  ["scrufford", "Scrufford", "Black", 2, 1, "Adds 2 Black points. In a conflict, the whole card is discarded together."],
  ["foravore", "Foravore", "Brown", 1, 11, "Adds 1 Brown point. It conflicts with Black in its section of the tower."],
  ["chowrex", "Chowrex", "Brown", 2, 1, "Adds 2 Brown points. In a conflict, the whole card is discarded together."],
  ["dullfin", "Dullfin", "White", 1, 3, "Adds 1 White point. Black and Brown can conflict across it, and it is discarded with a destroyed section."],
  ["shinyfin", "Shinyfin", "White", 2, 1, "Adds 2 White points. A Glintine played on top copies both points."],
  ["toadl", "Toadl", "Blue", null, 2, "Positive blocker. You win when two Toadls touch, including a Toadl with Glintine copying it directly above."],
  ["glintine", "Glintine", "Blue", null, 1, "Copies the points or supported ability of the character below. It stays a positive blocker when copying points, and forms Crackorn or Magmax over Gruffnut or Minimite. With an empty tower or Sombribbit below, it acts as a positive blocker."],
  ["gruffnut", "Gruffnut", "Green", null, 2, "Negative blocker. An adjacent Gruffnut or Glintine on top transforms the pair into Crackorn."],
  ["crackorn", "Crackorn", "Green", null, 1, "Negative blocker that locks its tower while on top. Max Repellent removes it."],
  ["minimite", "Minimite", "Yellow", 1, 2, "Negative blocker and strength-1 magnet. It attracts Red cards even when buried. A Minimite or Glintine on top transforms it into Magmax."],
  ["magmax", "Magmax", "Yellow", 2, 1, "Negative blocker and strength-2 magnet. It takes priority over all Minimites, locks its tower while on top, and requires Max Repellent to remove."],
  ["zaporb", "Zaporb", "Red", 1, 2, "Explodes down through the nearest blocker. If attracted, it goes through the selected magnet instead. Sombribbit can change which branches are destroyed."],
  ["detenorb", "Detenorb", "Red", 2, 1, "Destroys the whole connected tower it reaches, including every branch and junction. It follows the Red magnet rules."],
  ["sombribbit", "Sombribbit", "Blue", null, 1, "Positive blocker. The tower owner chooses to join two towers into one placement point or split this tower into two branches."]
];

const items = [
  ["repellent", "Repellent", 6, "end", "Remove one Gruffnut or Minimite from your towers. Spend two together as Max Repellent to remove one Crackorn or Magmax. Resolve exposed conflict and scoring immediately."],
  ["return", "Return", 5, "before", "Discard the revealed draw and take the next card. Keep the original nominated tower for a character replacement. After returning an item, choose an eligible tower of your own before revealing a character replacement."],
  ["switch", "Switch", 4, "before", "Redirect a revealed character to a different eligible tower of your own before its effects resolve."],
  ["revive", "Revive", 3, "end", "Bring back one physical character discarded from your own tower during this turn’s resolution. Return it to an eligible origin tower and resolve its ability again."],
  ["rebuild", "Rebuild", 2, "end", "Discard all your towers and restore two empty ones. Take up to five draws, placing characters on your own towers and keeping drawn items."],
  ["delivery", "Delivery", 1, "before", "Send a revealed character to any eligible tower, or send the drawn item privately to another player’s hand. Delivery gives no retaliation right."],
  ["inspect", "Inspect", 1, "end", "Privately look at up to three cards from the top of the deck and return them in any order. Use only cards still in the deck."]
];

export const CATALOG = Object.freeze([
  ...characters.map(([id, name, colour, value, quantity, description]) => Object.freeze({
    id, name, type: "character", colour, value, quantity, description
  })),
  ...items.map(([id, name, quantity, timing, description]) => Object.freeze({
    id, name, type: "item", timing, quantity, description
  }))
]);

export const CARDS = Object.freeze(Object.fromEntries(CATALOG.map(card => [card.id, card])));
export const DEFAULT_COUNTS = Object.freeze(Object.fromEntries(CATALOG.map(card => [card.id, card.quantity])));
export const isRed = id => CARDS[id]?.colour === "Red";
export const POINT_COLOURS = Object.freeze(["Black", "Brown", "White"]);
export const WIN_POINTS = Object.freeze({ Black: 4, Brown: 4, White: 7 });
