"use strict";

const byId = id => document.getElementById(id);
const board = byId("board");
const divider = byId("divider");
const buttons = [];
const decimals = [];

// Store each octet as a number. The screen is rebuilt from these values.
const initialAddress = [192, 168, 10, 130];
let address = [...initialAddress];
let prefix = 24;

// Convert a whole IPv4 number back to four base-256 digits.
function dotted(number) {
  return [3, 2, 1, 0].map(power => Math.floor(number / 256 ** power) % 256).join(".");
}

function calculateSubnet(octets, length) {
  // Ordinary arithmetic avoids the signed 32-bit limit of JS bitwise operators.
  let ip = 0;
  for (const octet of octets) {
    ip = ip * 256 + octet;
  }

  const size = 2 ** (32 - length);
  const start = Math.floor(ip / size) * size;
  const end = start + size - 1;
  const reserved = length < 31;

  // A point-to-point /31 uses both endpoints. A /32 identifies one host.
  const first = reserved ? start + 1 : start;
  const last = reserved ? end - 1 : end;
  return {
    mask: dotted(2 ** 32 - size),
    network: dotted(start),
    broadcast: reserved ? dotted(end) : "None",
    hosts: last - first + 1,
    range: first === last ? dotted(first) : dotted(first) + " – " + dotted(last)
  };
}

// Create the buttons once so they keep keyboard focus after a change.
function buildEditor() {
  for (let octet = 0; octet < 4; octet++) {
    const group = document.createElement("div");
    const decimal = document.createElement("div");
    decimal.className = "decimal";
    decimals.push(decimal);
    const row = document.createElement("div");
    row.className = "bits";
    group.append(decimal, row);
    byId("octets").append(group);

    for (let column = 0; column < 8; column++) {
      const weight = 2 ** (7 - column);
      const cell = document.createElement("div");
      cell.className = "cell";
      const button = document.createElement("button");
      button.setAttribute("aria-label", "Octet " + (octet + 1) + ", weight " + weight);
      button.addEventListener("click", () => {
        // XOR flips only the bit marked by this weight.
        address[octet] ^= weight;
        render();
      });
      buttons.push(button);
      cell.append(button, String(weight));
      row.append(cell);
    }
  }
}

// Measure the real gaps, including the wider spaces between octets.
function boundaries() {
  const boxes = buttons.map(button => button.getBoundingClientRect());
  const points = [boxes[0].left - 4];
  for (let i = 1; i < boxes.length; i++) {
    points.push((boxes[i - 1].right + boxes[i].left) / 2);
  }
  points.push(boxes[31].right + 4);
  return points;
}

function positionDivider() {
  divider.style.left = (boundaries()[prefix] - board.getBoundingClientRect().left) + "px";
}

function render() {
  byId("ip").textContent = address.join(".");
  byId("cidr").textContent = "/" + prefix;
  byId("prefix").textContent = "/" + prefix;
  byId("minus").disabled = prefix === 0;
  byId("plus").disabled = prefix === 32;
  byId("networkCount").textContent = prefix;
  byId("hostCount").textContent = 32 - prefix;

  address.forEach((value, index) => {
    decimals[index].textContent = value;
    const binary = value.toString(2).padStart(8, "0");
    for (let column = 0; column < 8; column++) {
      const bit = index * 8 + column;
      const button = buttons[bit];
      button.className = bit < prefix ? "bit network" : "bit host";
      button.textContent = binary[column];
      button.setAttribute("aria-pressed", binary[column] === "1");
    }
  });

  const result = calculateSubnet(address, prefix);
  for (const [key, value] of Object.entries(result)) {
    byId(key).textContent = value.toLocaleString("en-US");
  }
  let note = "The first address identifies the network. The last is reserved for broadcast.";
  if (prefix === 31) note = "A /31 point-to-point link uses both addresses as endpoints.";
  if (prefix === 32) note = "A /32 host route identifies exactly one address.";
  byId("note").textContent = note;
  divider.setAttribute("aria-valuenow", prefix);
  positionDivider();
}

function setPrefix(value) {
  prefix = Math.max(0, Math.min(32, value));
  render();
  divider.scrollIntoView({ block: "nearest", inline: "nearest" });
}

byId("minus").onclick = () => setPrefix(prefix - 1);
byId("plus").onclick = () => setPrefix(prefix + 1);
byId("reset").onclick = () => {
  address = [...initialAddress];
  setPrefix(24);
};

divider.addEventListener("keydown", event => {
  const targets = {
    ArrowLeft: prefix - 1, ArrowDown: prefix - 1,
    ArrowRight: prefix + 1, ArrowUp: prefix + 1,
    Home: 0, End: 32
  };
  if (Object.hasOwn(targets, event.key)) {
    event.preventDefault();
    setPrefix(targets[event.key]);
  }
});

// Pointer capture keeps the drag active even outside the thin line.
divider.addEventListener("pointerdown", event => {
  divider.setPointerCapture(event.pointerId);
});
divider.addEventListener("pointermove", event => {
  if (!divider.hasPointerCapture(event.pointerId)) return;
  const points = boundaries();
  let nearest = 0;
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(event.clientX - points[i]) < Math.abs(event.clientX - points[nearest])) {
      nearest = i;
    }
  }
  if (nearest !== prefix) setPrefix(nearest);
});

buildEditor();
render();
window.addEventListener("resize", positionDivider);
