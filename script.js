"use strict";

const byId = id => document.getElementById(id);
const board = byId("board");
const editorScroll = board.parentElement;
const startDivider = byId("startDivider");
const divider = byId("divider");
const buttons = [];
const decimals = [];

// Shared IPv4 state. The editor, Reset and Subnet Map all use these values.
const initialAddress = [192, 168, 10, 130];
let address = [...initialAddress];
let startingPrefix = 24;
let prefix = 24;

const startingSelect = byId("startingPrefix");
for (let length = 0; length <= 32; length++) {
  startingSelect.add(new Option("/" + length, length));
}

// Convert a whole IPv4 number back to four base-256 digits.
function dotted(number) {
  return [3, 2, 1, 0].map(power => Math.floor(number / 256 ** power) % 256).join(".");
}

function addressNumber(octets) {
  // Ordinary arithmetic avoids the signed 32-bit limit of JS bitwise operators.
  let ip = 0;
  for (const octet of octets) {
    ip = ip * 256 + octet;
  }

  return ip;
}

// Map details and Overview share the same /31 and /32 rules.
function subnetBounds(ip, length) {
  const size = 2 ** (32 - length);
  const start = Math.floor(ip / size) * size;
  const end = start + size - 1;
  const reserved = length < 31;

  // A point-to-point /31 uses both endpoints. A /32 identifies one host.
  const first = reserved ? start + 1 : start;
  const last = reserved ? end - 1 : end;
  return { start, end, first, last, size, reserved };
}

function calculateSubnet(ip, length) {
  const { start, end, first, last, size, reserved } = subnetBounds(ip, length);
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

// Measure gaps in board coordinates so scrolling does not change snap points.
// Both handles use the same 33 positions, including the wider octet gaps.
let snapPoints = [];

function measureEditor() {
  const box = board.getBoundingClientRect();
  const cells = buttons.map(button => button.getBoundingClientRect());
  const gap = cells[1].left - cells[0].right;
  snapPoints = [cells[0].left - gap / 2 - box.left];
  for (let i = 1; i < cells.length; i++) {
    snapPoints.push((cells[i - 1].right + cells[i].left) / 2 - box.left);
  }
  snapPoints.push(cells[31].right + gap / 2 - box.left);
  board.style.setProperty("--row-top", (cells[0].top - box.top) + "px");
  board.style.setProperty("--half-bit", (cells[0].height / 2) + "px");
  positionDividers();
}

function positionDividers() {
  board.classList.toggle("coincident", startingPrefix === prefix);
  startDivider.setAttribute("aria-valuemax", prefix);
  divider.setAttribute("aria-valuemin", startingPrefix);
  for (const handle of [startDivider, divider]) {
    const value = handle === startDivider ? startingPrefix : prefix;
    handle.setAttribute("aria-valuenow", value);
    handle.setAttribute("aria-valuetext", "/" + value);
    handle.firstElementChild.textContent = "/" + value;
    handle.style.left = snapPoints[value] + "px";
  }
}

// Scroll only the binary strip, never the whole page.
function revealHandle(handle) {
  const x = handle.offsetLeft;
  const left = editorScroll.scrollLeft;
  const width = editorScroll.clientWidth;
  if (x < left + 40) editorScroll.scrollLeft = x - 40;
  else if (x > left + width - 40) editorScroll.scrollLeft = x + 40 - width;
}

// Use superscript digits so even multi-digit powers stay compact.
function powerEquation(exponent) {
  const digits = String(exponent).split("").map(digit => "⁰¹²³⁴⁵⁶⁷⁸⁹"[digit]);
  return "2" + digits.join("") + " = " + (2 ** exponent).toLocaleString("en-US");
}

function renderBreakdown(usableHosts) {
  const borrowed = prefix - startingPrefix;
  const hostBits = 32 - prefix;
  const addresses = 2 ** hostBits;
  // /31 and /32 reserve no addresses for network and broadcast.
  const reserved = addresses - usableHosts;

  byId("borrowedMath").textContent = `${prefix} − ${startingPrefix} = ${borrowed}`;
  byId("subnetMath").textContent = powerEquation(borrowed);
  byId("hostMath").textContent = `32 − ${prefix} = ${hostBits}`;
  byId("addressMath").textContent = powerEquation(hostBits);
  byId("usableMath").textContent =
    `${addresses.toLocaleString("en-US")} − ${reserved} = ${usableHosts.toLocaleString("en-US")}`;
}

// The editor and the AND rows use the same prefix boundaries.
function bitCategory(bit) {
  if (bit < startingPrefix) return "network";
  if (bit < prefix) return "borrowed";
  return "host";
}

const rowNames = ["IPv4 Address", "Subnet Mask", "Network Address (AND result)"];
const andRows = [];
let selectedBit = 0;
let locked = false;

// Build the squares once. Each row has one tab stop and supports arrow keys.
function buildAndRows() {
  for (const name of rowNames) {
    const label = document.createElement("div");
    label.className = "and-label";
    const decimal = document.createElement("span");
    label.append(name + " ", decimal);

    const octets = document.createElement("div");
    octets.className = "and-octets";
    byId("andRows").append(label, octets);
    const cells = [];
    andRows.push({ name, decimal, cells });

    for (let group = 0; group < 4; group++) {
      const octet = document.createElement("div");
      octet.className = "bits";
      octets.append(octet);
      for (let i = 0; i < 8; i++) {
        const bit = group * 8 + i;
        const cell = document.createElement("button");
        // Only the selected column belongs in the sequential tab order.
        cell.tabIndex = -1;
        cell.setAttribute("aria-pressed", "false");
        cell.addEventListener("focus", () => {
          if (!locked && selectedBit !== bit) selectBit(bit);
        });
        cell.addEventListener("mouseenter", () => {
          if (locked || selectedBit === bit) return;
          // If a row already owns focus, keep its focused bit in sync.
          const focusedRow = andRows.find(row => row.cells.includes(document.activeElement));
          if (focusedRow) focusedRow.cells[bit].focus({ preventScroll: true });
          else selectBit(bit);
        });
        cell.addEventListener("click", () => {
          locked = !locked || selectedBit !== bit;
          selectBit(bit);
        });
        cell.addEventListener("keydown", event => {
          if (event.key === "Escape") {
            locked = false;
            selectBit(bit);
            return;
          }
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const row = andRows.findIndex(item => item.cells === cells);
            const step = event.key === "ArrowUp" ? -1 : 1;
            andRows[row + step]?.cells[bit].focus();
            return;
          }
          const targets = { ArrowLeft: bit - 1, ArrowRight: bit + 1, Home: 0, End: 31 };
          if (!Object.hasOwn(targets, event.key)) return;
          event.preventDefault();
          if (locked) return;
          const next = Math.max(0, Math.min(31, targets[event.key]));
          cells[next].focus();
        });
        cells.push(cell);
        octet.append(cell);
      }
    }
  }
}

function renderAnd(result) {
  // Display the same mask and network as Overview, one octet at a time.
  const values = [address, result.mask.split(".").map(Number), result.network.split(".").map(Number)];

  andRows.forEach((row, index) => {
    row.decimal.textContent = values[index].join(".");
    const bits = values[index].map(value => value.toString(2).padStart(8, "0")).join("");
    row.cells.forEach((cell, bit) => {
      const category = bitCategory(bit);
      cell.textContent = bits[bit];
      cell.className = "bit " + category;
      cell.classList.toggle("one", bits[bit] === "1");
      cell.setAttribute("aria-label", `${row.name}, ${category} bit ${bit + 1}: ${bits[bit]}`);
    });
  });
  selectBit(selectedBit);
}

function selectBit(bit) {
  for (const row of andRows) {
    const previous = row.cells[selectedBit];
    previous.classList.remove("selected");
    previous.tabIndex = -1;
    previous.setAttribute("aria-pressed", "false");
    const current = row.cells[bit];
    current.classList.add("selected");
    current.tabIndex = 0;
    current.setAttribute("aria-pressed", locked);
  }
  selectedBit = bit;

  const [ip, mask, result] = andRows.map(row => row.cells[bit].textContent);
  const category = bitCategory(bit);
  byId("columnStatus").textContent = `Bit ${bit + 1} · ${category} · ${locked ? "Locked" : "Unlocked"}`;
  byId("operands").textContent = `IP bit: ${ip} · Mask bit: ${mask} · Result: ${result}`;
  byId("equation").className = category;
  byId("equation").textContent = `${ip} AND ${mask} = ${result}`;
  byId("reason").textContent = mask === "0"
    ? "The mask clears this host bit to zero to form the network address."
    : `The mask keeps this ${category} bit unchanged in the network address.`;

  // The table is ordered 00, 01, 10, 11.
  const table = byId("truth");
  table.className = category;
  const match = Number(ip) * 2 + Number(mask);
  Array.from(table.tBodies[0].rows).forEach((row, index) => {
    row.setAttribute("aria-current", index === match);
  });
}

const fullSpaceNote = "/0 covers all IPv4 addresses, including reserved and special-purpose ranges. It is commonly used for the default route.";

const subnetMap = createSubnetMap(firstUsable => {
  address = dotted(firstUsable).split(".").map(Number);
  render();
});

// Calculate once per edit. Every view receives the same subnet, even when hidden.
function render() {
  const ip = addressNumber(address);
  const result = calculateSubnet(ip, prefix);
  renderEditor();
  renderOverview(result);
  renderAnd(result);
  subnetMap.update(ip, startingPrefix, prefix, result);
}

function renderEditor() {
  byId("ip").textContent = address.join(".");
  byId("cidr").textContent = "/" + prefix;
  byId("prefix").textContent = "/" + prefix;
  byId("minus").disabled = prefix === 0;
  byId("plus").disabled = prefix === 32;
  startingSelect.value = startingPrefix;
  byId("networkCount").textContent = startingPrefix;
  byId("borrowedCount").textContent = prefix - startingPrefix;
  byId("hostCount").textContent = 32 - prefix;

  address.forEach((value, index) => {
    decimals[index].textContent = value;
    const binary = value.toString(2).padStart(8, "0");
    for (let column = 0; column < 8; column++) {
      const bit = index * 8 + column;
      const button = buttons[bit];
      const category = bitCategory(bit);
      button.className = "bit " + category;
      button.setAttribute("aria-description", category + " bit");
      button.textContent = binary[column];
      button.setAttribute("aria-pressed", binary[column] === "1");
    }
  });

  positionDividers();
}

function renderOverview(result) {
  for (const [key, value] of Object.entries(result)) {
    byId(key).textContent = value.toLocaleString("en-US");
  }
  renderBreakdown(result.hosts);
  let note = "Host capacity is theoretical. The first address identifies the network and the last is reserved for broadcast.";
  if (prefix === 0) note = fullSpaceNote + " Host capacity is theoretical.";
  if (prefix === 31) note = "A /31 point-to-point link uses both addresses as endpoints.";
  if (prefix === 32) note = "A /32 host route identifies exactly one address.";
  byId("note").textContent = note;
}

function setPrefix(value, active = divider) {
  prefix = Math.max(0, Math.min(32, value));
  // Toolbar shortcuts can lower the starting prefix to keep the pair valid.
  startingPrefix = Math.min(startingPrefix, prefix);
  render();
  revealHandle(active);
}

startingSelect.addEventListener("change", () => {
  startingPrefix = Number(startingSelect.value);
  // Raising the starting prefix may also move the divider right.
  setPrefix(Math.max(prefix, startingPrefix), startDivider);
});

const help = byId("help");
function showTip(visible) {
  byId("tip").hidden = !visible;
  help.setAttribute("aria-expanded", visible);
}

help.addEventListener("mouseenter", () => showTip(true));
help.addEventListener("mouseleave", () => {
  if (document.activeElement !== help) showTip(false);
});
help.addEventListener("focus", () => showTip(true));
help.addEventListener("blur", () => showTip(false));
help.addEventListener("click", () => showTip(true));
document.addEventListener("keydown", event => {
  if (event.key === "Escape") showTip(false);
});
document.addEventListener("pointerdown", event => {
  if (event.target !== help) showTip(false);
});

byId("minus").onclick = () => setPrefix(prefix - 1);
byId("plus").onclick = () => setPrefix(prefix + 1);
byId("reset").onclick = () => {
  // Clear the old column before moving the selection back to bit one.
  locked = false;
  selectBit(0);
  byId("andScroll").scrollLeft = 0;
  address = [...initialAddress];
  startingPrefix = 24;
  setPrefix(24);
};

// A drag or slider key changes only its own boundary. The toolbar still
// allows a direct jump to any prefix, moving both bounds together if needed.
function moveHandle(handle, target) {
  if (handle === startDivider) {
    const next = Math.max(0, Math.min(prefix, target));
    if (next === startingPrefix) return;
    startingPrefix = next;
  } else {
    const next = Math.max(startingPrefix, Math.min(32, target));
    if (next === prefix) return;
    prefix = next;
  }
  render();
}

function connectSlider(handle) {
  const isStart = handle === startDivider;
  const value = () => isStart ? startingPrefix : prefix;
  handle.addEventListener("focus", () => revealHandle(handle));
  handle.addEventListener("keydown", event => {
    const targets = {
      ArrowLeft: value() - 1, ArrowDown: value() - 1,
      ArrowRight: value() + 1, ArrowUp: value() + 1,
      Home: 0, End: 32
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    moveHandle(handle, targets[event.key]);
    revealHandle(handle);
  });

  // Preserve the grab point even when the user presses the edge of a grip.
  let grabOffset = 0;
  let pointerX = 0;
  let frame = 0;

  function drag() {
    const x = pointerX - grabOffset - board.getBoundingClientRect().left;
    let nearest = 0;
    for (let i = 1; i < snapPoints.length; i++) {
      if (Math.abs(x - snapPoints[i]) < Math.abs(x - snapPoints[nearest])) nearest = i;
    }
    moveHandle(handle, nearest);

    // Keep panning a narrow editor while the pointer is held at its edge.
    const box = editorScroll.getBoundingClientRect();
    const limit = pointerX < box.left + 22 ? (isStart ? 0 : startingPrefix)
      : pointerX > box.right - 22 ? (isStart ? prefix : 32) : value();
    if (value() === limit) return;
    const before = editorScroll.scrollLeft;
    editorScroll.scrollLeft += Math.sign(limit - value()) * 10;
    if (editorScroll.scrollLeft !== before) frame = requestAnimationFrame(drag);
  }

  handle.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    grabOffset = event.clientX - board.getBoundingClientRect().left - snapPoints[value()];
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener("pointermove", event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    pointerX = event.clientX;
    cancelAnimationFrame(frame);
    drag();
  });
  handle.addEventListener("lostpointercapture", () => {
    cancelAnimationFrame(frame);
    revealHandle(handle);
  });
}

connectSlider(startDivider);
connectSlider(divider);

// The URL selects a panel. Changing tabs never rebuilds the editor or its data.
// Hash names differ from panel IDs so Firefox won't scroll past the controls.
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));

function showCurrentTab() {
  const active = tabs.find(tab => tab.dataset.hash === location.hash) || tabs[0];
  const focusOnTab = tabs.includes(document.activeElement);
  for (const tab of tabs) {
    const selected = tab === active;
    tab.setAttribute("aria-selected", selected);
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute("aria-controls")).hidden = !selected;
  }
  subnetMap.refresh();
  if (focusOnTab) active.focus({ preventScroll: true });
}

tabs.forEach((tab, index) => {
  tab.addEventListener("click", () => {
    location.hash = tab.dataset.hash;
    showCurrentTab();
  });

  tab.addEventListener("keydown", event => {
    const targets = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    const next = tabs[targets[event.key]];
    next.focus();
    next.click();
  });
});

window.addEventListener("hashchange", showCurrentTab);
showCurrentTab();

buildEditor();
buildAndRows();
measureEditor();
render();

// Center both dividers once on narrow screens. Leave manual scrolling alone
// during subsequent bit edits, tab switches and resize events.
if (board.offsetWidth > editorScroll.clientWidth) {
  editorScroll.scrollLeft = divider.offsetLeft - editorScroll.clientWidth / 2;
}

// Local jumps preserve the tab hash and browser history.
for (const link of document.querySelectorAll(".map-jumps button")) {
  link.addEventListener("click", () => {
    const target = byId(link.dataset.target);
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
}
new ResizeObserver(measureEditor).observe(board);
