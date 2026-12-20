"use strict";

// The shared editor supplies the IP and prefixes. Only navigation and selection
// belong to the map. All offsets and block sizes are ordinary JavaScript numbers.
function createSubnetMap(exploreAddress) {
  const grid = byId("mapGrid");
  const detail = byId("mapDetail");
  const format = number => number.toLocaleString("en-US");
  let model;
  let selected;
  let view;
  const parents = [];
  let needsDraw = false;
  let focusedPreview = null;

  function update(ip, startPrefix, length, result) {
    const root = subnetBounds(ip, startPrefix);
    const borrowed = length - startPrefix;
    const size = 2 ** (32 - length);
    const count = 2 ** borrowed;
    const current = Math.floor((ip - root.start) / size);
    const previous = model;
    model = { root, startPrefix, length, borrowed, size, count, current, result };

    const sameRoot = previous && previous.root.start === root.start &&
      previous.startPrefix === startPrefix;
    if (!sameRoot || previous.length !== length) {
      view = { start: root.start, depth: startPrefix };
      parents.length = 0;
    }
    selected = current;
    const network = dotted(root.start) + "/" + startPrefix;
    byId("mapRoot").textContent = network;
    byId("mapPrefix").textContent = "/" + length;
    byId("mapBorrowed").textContent = borrowed;
    byId("mapTotal").textContent = format(count);
    byId("mapSize").textContent = format(size);
    byId("mapUsable").textContent = format(result.hosts);

    const division = borrowed === 0
      ? "No bits borrowed. The starting network is one subnet"
      : `Borrowing ${borrowed} ${borrowed === 1 ? "bit" : "bits"} divides /${startPrefix} into ${format(count)} equal /${length} subnets`;
    let capacity = `${format(size)} addresses per subnet. Theoretical capacity: ${format(result.hosts)} usable hosts.`;
    if (length === 31) capacity = "2 usable endpoints per point-to-point link, no broadcast.";
    if (length === 32) capacity = "1 host address per subnet, no broadcast.";
    byId("mapLesson").textContent = division + ". " + capacity;
    if (startPrefix === 0) byId("mapLesson").textContent += " " + fullSpaceNote;

    if (sameRoot && previous.length === length && !containsCurrent(view.start, view.depth)) {
      locate();
    } else {
      draw(sameRoot ? length - previous.length : 0);
    }
  }

  function containsCurrent(start, depth) {
    const network = model.root.start + model.current * model.size;
    return network >= start && network < start + 2 ** (32 - depth);
  }

  // Reserve the last six bits for individual subnets. Earlier levels show
  // groups, each holding a contiguous range of subnet numbers.
  function visibleBits() {
    const remaining = model.length - view.depth;
    return remaining <= 6 ? remaining : Math.min(6, remaining - 6);
  }

  function locate() {
    parents.length = 0;
    view = { start: model.root.start, depth: model.startPrefix };
    const network = model.root.start + model.current * model.size;
    while (model.length - view.depth > 6) {
      parents.push(view);
      const depth = view.depth + visibleBits();
      const size = 2 ** (32 - depth);
      view = { start: Math.floor(network / size) * size, depth };
    }
    selected = model.current;
    draw();
  }

  function identifier(index) {
    return model.borrowed ? index.toString(2).padStart(model.borrowed, "0") : "None";
  }

  function subnet(index) {
    const start = model.root.start + index * model.size;
    return subnetBounds(start, model.length);
  }

  // Keep hover previews temporary. Explore always acts on the clicked subnet.
  function showDetails(index, preview = false) {
    const bounds = subnet(index);
    const fields = [
      ["Borrowed ID", identifier(index), "map-id"],
      ["Network", dotted(bounds.start) + "/" + model.length],
      ["Subnet mask", model.result.mask],
      ["Wildcard mask", dotted(model.size - 1)],
      ["First usable", dotted(bounds.first)],
      ["Last usable", dotted(bounds.last)],
      ["Broadcast", model.length < 31 ? dotted(bounds.end) : "None"],
      ["Total addresses", format(model.size)],
      ["Usable hosts", format(model.result.hosts), "map-host"]
    ];
    const status = preview ? "Preview" : "Selected";
    detail.innerHTML = `<h2>${status} · Subnet ${format(index + 1)}</h2>
      <dl>${fields.map(([name, value, color = ""]) =>
        `<div><dt>${name}</dt><dd class="${color}">${value}</dd></div>`
      ).join("")}</dl>`;
  }

  function showRegion(start, depth) {
    const size = 2 ** (32 - depth);
    const first = (start - model.root.start) / model.size;
    const count = size / model.size;
    detail.innerHTML = `<h2>Region · ${dotted(start)}/${depth}</h2>
      <p>${dotted(start)} – ${dotted(start + size - 1)}</p>
      <p>Subnets ${format(first + 1)} – ${format(first + count)}</p>
      <p>${format(count)} subnets at /${model.length}.</p>
      <p>Open a dashed region to zoom in, or use Locate IP to jump to the current subnet.</p>`;
  }

  function restoreDetails() {
    if (view.depth + visibleBits() < model.length) showRegion(view.start, view.depth);
    else showDetails(selected);
  }

  function choose(button, index) {
    selected = index;
    for (const block of grid.children) {
      block.setAttribute("aria-pressed", block === button);
    }
    showDetails(index);
  }

  function createBlock(start, depth, position) {
    const button = document.createElement("button");
    const group = depth < model.length;
    const index = (start - model.root.start) / model.size;
    const current = containsCurrent(start, depth);
    const cidr = dotted(start) + "/" + depth;
    const number = format(index + 1);
    const short = number.length > 5 ? "…" + String(index + 1).slice(-3) : number;
    button.className = "map-block";
    button.classList.toggle("current", current);
    if (current) button.setAttribute("aria-current", "true");

    if (group) {
      const count = format(2 ** (model.length - depth));
      button.classList.add("region");
      button.innerHTML = `<span class="map-number">Region ${position + 1} +</span>
        <small>+${position + 1}</small><span class="map-id">${count} subnets</span>
        <span class="map-address">${cidr}</span>`;
      button.setAttribute("aria-label", `Zoom into region ${cidr}, ${count} subnets`);
      button.onclick = () => {
        parents.push(view);
        view = { start, depth };
        selected = containsCurrent(start, depth) ? model.current : index;
        draw();
        grid.querySelector('[tabindex="0"]').focus({ preventScroll: true });
      };
    } else {
      const bounds = subnet(index);
      const id = identifier(index);
      const hosts = model.length === 32 ? "1 host" : format(model.result.hosts) + " usable hosts";
      const broadcast = model.length < 31 ? "Broadcast: " + dotted(bounds.end) : "No broadcast";
      button.innerHTML = `<span class="map-number">Subnet ${number}</span><small><b>${number}</b><i>${short}</i></small>
        <span class="map-id">${model.borrowed ? id : "No borrowed bits"}</span>
        <span class="map-address">${cidr}</span>
        <span class="map-host">${broadcast}</span><span class="map-host">${hosts}</span>`;
      button.setAttribute("aria-label", `Subnet ${number}, borrowed ID ${id}, ${cidr}, ${broadcast}, ${hosts}`);
      button.setAttribute("aria-pressed", index === selected);
      button.onclick = () => choose(button, index);
    }

    function preview() {
      if (group) showRegion(start, depth);
      else showDetails(index, index !== selected);
    }
    button.onmouseenter = preview;
    // One tab stop for the grid. Arrow keys move focus within it.
    button.tabIndex = -1;
    button.onfocus = () => {
      for (const block of grid.children) block.tabIndex = block === button ? 0 : -1;
      focusedPreview = preview;
      preview();
    };
    // A temporary mouse preview should never discard keyboard context.
    button.onmouseleave = () => {
      if (focusedPreview) focusedPreview();
      else restoreDetails();
    };
    button.onblur = () => {
      focusedPreview = null;
      restoreDetails();
    };
    return button;
  }

  // Avoid creating invisible buttons during slider drags on other tabs.
  function refresh() {
    if (needsDraw && !byId("mapPanel").hidden) draw();
  }

  function draw(change = 0) {
    needsDraw = byId("mapPanel").hidden;
    if (needsDraw) return;
    const bits = visibleBits();
    const depth = view.depth + bits;
    const end = view.start + 2 ** (32 - view.depth) - 1;
    const grouped = depth < model.length;
    byId("visibleRange").textContent = (grouped ? "Regions" : "Visible") +
      " · " + dotted(view.start) + " – " + dotted(end);
    byId("zoomOut").disabled = byId("mapHome").disabled = !parents.length;
    byId("explore").hidden = grouped;
    focusedPreview = null;
    grid.replaceChildren();
    const animate = change &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Walk only the visible tree. Each split consumes one bit, alternating
    // left/right and top/bottom. Six splits produce at most 64 buttons.
    function partition(start, level, x, y, width, height) {
      if (level < bits) {
        const half = 2 ** (32 - view.depth - level - 1);
        if (level % 2 === 0) width /= 2;
        else height /= 2;
        partition(start, level + 1, x, y, width, height);
        if (level % 2 === 0) x += width;
        else y += height;
        partition(start + half, level + 1, x, y, width, height);
        return;
      }

      const block = createBlock(start, depth, grid.childElementCount);
      block.style.left = x + "%";
      block.style.top = y + "%";
      block.style.width = `calc(${width}% - 3px)`;
      block.style.height = `calc(${height}% - 3px)`;
      grid.append(block);
      if (animate) {
        const split = change > 0;
        const horizontal = (split ? bits - 1 : bits) % 2 === 0;
        const axis = horizontal ? "X" : "Y";
        const origin = grid.childElementCount % 2 ? "0%" : "100%";
        block.style.transformOrigin = horizontal ? origin + " center" : "center " + origin;
        block.animate([
          { transform: `scale${axis}(${split ? 1.85 : 0.55})`, opacity: 0.45 },
          { transform: "none", opacity: 1 }
        ], { duration: 190, easing: "ease-out" });
      }
    }
    partition(view.start, 0, 0, 0, 100, 100);
    const entry = grid.querySelector('[aria-pressed="true"]') ||
      grid.querySelector(".current") || grid.firstElementChild;
    entry.tabIndex = 0;
    restoreDetails();
  }

  // Arrow keys follow the visual grid, which differs from subnet number order.
  grid.addEventListener("keydown", event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!Object.hasOwn(step, event.key)) return;
    event.preventDefault();
    const [dx, dy] = step[event.key];
    const bits = visibleBits();
    const x = parseFloat(event.target.style.left) + dx * 100 / 2 ** Math.ceil(bits / 2);
    const y = parseFloat(event.target.style.top) + dy * 100 / 2 ** Math.floor(bits / 2);
    for (const block of grid.children) {
      if (parseFloat(block.style.left) === x && parseFloat(block.style.top) === y) block.focus();
    }
  });

  byId("zoomOut").onclick = () => {
    view = parents.pop();
    draw();
  };
  byId("mapHome").onclick = () => {
    parents.length = 0;
    view = { start: model.root.start, depth: model.startPrefix };
    draw();
  };
  byId("locateIp").onclick = locate;
  byId("explore").onclick = () => exploreAddress(subnet(selected).first);
  return { update, refresh };
}
