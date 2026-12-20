"""Run with python3 tests/regression.py. Requires Firefox, geckodriver and Git."""
import base64
import http.server
import ipaddress
import json
import os
from pathlib import Path
import random
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from functools import partial
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {"index.html", "style.css", "script.js", "map.js", "favicon.svg"}


@contextmanager
def candidate():
    """Use Git's file list but copy current working files, including unstaged fixes."""
    tracked = subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).splitlines()
    missing = ASSETS.difference(tracked)
    assert not missing, f"Missing from Git index: {missing}"
    with tempfile.TemporaryDirectory() as folder:
        for name in ASSETS:
            shutil.copyfile(ROOT / name, Path(folder) / name)
        handler = partial(http.server.SimpleHTTPRequestHandler, directory=folder)
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                yield f"http://127.0.0.1:{server.server_port}/index.html"
            finally:
                server.shutdown()


def request(path, data=None, method=None):
    body = None if data is None else json.dumps(data).encode()
    req = Request(endpoint + path, body, {"Content-Type": "application/json"}, method=method)
    with urlopen(req, timeout=90) as response:
        return json.load(response)["value"]


def js(source, *args):
    return request("/execute/sync", {"script": source, "args": args})


def value(expression):
    return js("return " + expression)


@contextmanager
def firefox():
    global endpoint
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    endpoint = f"http://127.0.0.1:{port}"
    driver = subprocess.Popen(["geckodriver", "--port", str(port), "--log", "warn"])
    try:
        for _ in range(100):
            try:
                request("/status")
                break
            except OSError:
                time.sleep(.05)
        options = {"webSocketUrl": True, "moz:firefoxOptions": {"args": ["-headless"]}}
        session = request("/session", {"capabilities": {"alwaysMatch": options}})
        endpoint += "/session/" + session["sessionId"]
        try:
            request("/timeouts", {"script": 80000})
            # WebDriver sizes the outer window. Compensate for browser chrome.
            resize(1366, 768)
            yield session["capabilities"]["webSocketUrl"]
        finally:
            request("", method="DELETE")
    finally:
        driver.terminate()
        driver.wait(timeout=10)


@contextmanager
def console_monitor(url):
    """Subscribe before navigation. Only a single short BiDi command is sent."""
    ws = urlsplit(url)
    with socket.create_connection((ws.hostname, ws.port), timeout=10) as sock:
        nonce = base64.b64encode(os.urandom(16)).decode()
        sock.sendall((f"GET {ws.path} HTTP/1.1\r\nHost: {ws.netloc}\r\n"
                      "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                      f"Sec-WebSocket-Key: {nonce}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        stream = sock.makefile("rb")
        assert b"101" in stream.readline(), "Firefox WebSocket unavailable"
        while stream.readline().strip():
            pass
        command = b'{"id":1,"method":"session.subscribe","params":{"events":["log.entryAdded"]}}'
        mask = os.urandom(4)
        masked = bytes(byte ^ mask[i % 4] for i, byte in enumerate(command))
        sock.sendall(bytes([129, 128 + len(command)]) + mask + masked)

        def receive():
            length = stream.read(2)[1] & 127
            if length >= 126:
                length = int.from_bytes(stream.read(2 if length == 126 else 8), "big")
            return json.loads(stream.read(length))

        assert receive()["type"] == "success"
        yield
        js("console.info('BitShift regression complete')")
        while True:
            entry = receive()["params"]
            assert entry["level"] != "error", entry
            if entry["text"] == "BitShift regression complete":
                break
        stream.close()
        print("PASS Firefox console")


def calculations():
    rng = random.Random(47511)
    cases = [(ip, p) for ip in (0, 0xffffffff, 0xc0a80a82) for p in range(33)]
    cases.extend((rng.getrandbits(32), rng.randrange(33)) for _ in range(10000))
    for offset in range(0, len(cases), 500):
        batch = cases[offset:offset + 500]
        actual = js("""
          return arguments[0].map(([ip, prefix]) => {
            const octets = dotted(ip).split(".").map(Number);
            return [addressNumber(octets), calculateSubnet(ip, prefix)];
          });
        """, batch)
        assert len(actual) == len(batch)
        for (ip, prefix), result in zip(batch, actual):
            net = ipaddress.IPv4Network((ip, prefix), strict=False)
            first, last = (net[1], net[-2]) if prefix < 31 else (net[0], net[-1])
            expected = dict(network=str(net[0]), mask=str(net.netmask),
                            broadcast=str(net[-1]) if prefix < 31 else "None",
                            hosts=int(last) - int(first) + 1,
                            range=str(first) if first == last else f"{first} – {last}")
            assert result == [ip, expected], (ip, prefix, result, expected)
    print("PASS 10,000 seeded random + 99 boundary and default address cases")


def prefix_pairs():
    ip = ipaddress.IPv4Address("192.168.10.130")
    js("document.getElementById('mapTab').click()")
    for start in range(33):
        root = ipaddress.IPv4Network((ip, start), strict=False)
        rows = js("""
          const get = id => document.getElementById(id);
          const start = arguments[0];
          get("startingPrefix").value = start;
          get("startingPrefix").dispatchEvent(new Event("change"));
          const cells = Array.from(document.querySelectorAll("#octets button"), b => b.getBoundingClientRect());
          const origin = get("board").getBoundingClientRect().left;
          const gap = cells[1].left - cells[0].right;
          const points = [cells[0].left - gap / 2];
          for (let i = 1; i < 32; i++) points.push((cells[i-1].right + cells[i].left) / 2);
          points.push(cells[31].right + gap / 2);
          const results = [];
          for (let p = start; p <= 32; p++) {
            setPrefix(p);
            for (const [name, n] of [["startDivider", start], ["divider", p]]) {
              const expected = points[n] - origin;
              if (Math.abs(get(name).offsetLeft - expected) > 1) return [name, start, p, expected];
            }
            const grid = get("mapGrid");
            const count = grid.childElementCount;
            const grouped = grid.querySelectorAll(".region").length;
            if (grouped) get("locateIp").click();
            const fields = Array.from(get("mapDetail").querySelectorAll("dd"), d => d.textContent);
            const rows = Array.from(document.querySelectorAll(".and-octets"), row => row.textContent);
            results.push([count, grouped, grid.childElementCount, get("mapRoot").textContent,
              get("mapTotal").textContent, fields, rows, grid.querySelector(".current")?.ariaPressed]);
          }
          return results;
        """, start)
        assert len(rows) == 33 - start and isinstance(rows[0], list), rows[:4]
        for p, row in enumerate(rows, start):
            net = ipaddress.IPv4Network((ip, p), strict=False)
            bits = p - start
            count = 2 ** bits
            index = (int(net[0]) - int(root[0])) // net.num_addresses
            first, last = (net[1], net[-2]) if p < 31 else (net[0], net[-1])
            fields = [format(index, f"0{bits}b") if bits else "None", str(net),
                      str(net.netmask), str(net.hostmask), str(first), str(last),
                      str(net[-1]) if p < 31 else "None", f"{net.num_addresses:,}",
                      f"{int(last) - int(first) + 1:,}"]
            binary = [f"{int(v):032b}" for v in (ip, net.netmask, net[0])]
            blocks = count if bits <= 6 else 2 ** min(6, bits - 6)
            expected = [blocks, blocks if count > 64 else 0, min(count, 64),
                        str(root), f"{count:,}", fields, binary, "true"]
            assert row == expected, (start, p, row, expected)
    js("setPrefix(0)")
    for name in ("note", "mapLesson"):
        text = js("return document.getElementById(arguments[0]).textContent", name)
        assert "default route" in text and "special-purpose" in text and "theoretical" in text.lower()
    print("PASS 561 prefix pairs, map bounds, selected details and all AND rows")


def keys(*codes):
    actions = [{"type": "keyDown", "value": code} for code in codes]
    actions.extend({"type": "keyUp", "value": code} for code in reversed(codes))
    request("/actions", {"actions": [{"type": "key", "id": "keys", "actions": actions}]})


def resize(width, height):
    dx, dy = value("[outerWidth - innerWidth, outerHeight - innerHeight]")
    request("/window/rect", {"width": width + dx, "height": height + dy})
    # Let ResizeObserver process the new geometry before reading handle positions.
    request("/execute/async", {
        "script": "const done = arguments[0]; requestAnimationFrame(() => requestAnimationFrame(() => done(true)));",
        "args": []
    })
    assert value("[innerWidth, innerHeight]") == [width, height]


def desktop():
    previous = [0] * 4
    for width, height in [(1366, 768), (1920, 1080), (2560, 1440)]:
        resize(width, height)
        sizes = []
        for tab in ("overview", "and", "map"):
            bounds = js("""
              const tab = arguments[0];
              document.getElementById(tab + "Tab").click();
              const panel = document.getElementById(tab + "Panel");
              const root = document.documentElement;
              const board = document.getElementById("board");
              const editor = document.getElementById("editor");
              return [panel.offsetWidth, panel.getBoundingClientRect().bottom,
                root.scrollWidth, board.offsetWidth, editor.clientWidth];
            """, tab)
            panel, bottom, page, board, editor = bounds
            assert abs(panel - .96 * width) <= 1 and bottom <= height, (tab, bounds)
            assert page == width and board == editor, (tab, bounds)
            if tab == "overview":
                sizes.append(value("document.querySelector('#octets button').offsetWidth"))
            elif tab == "and":
                sizes.append(value("document.querySelector('.and-octets button').offsetWidth"))
            else:
                sizes += value("[document.getElementById('mapGrid').offsetWidth, "
                               "document.getElementById('subnetDetails').offsetWidth]")
        assert all(a > b for a, b in zip(sizes, previous)), (sizes, previous)
        previous = sizes
        print(f"PASS {width}x{height}, panel {panel}px, editor/AND/grid/details widths {sizes}")
    assert value("document.querySelectorAll('.map-block').length") == 1
    resize(1366, 768)
    js("document.getElementById('overviewTab').click()")


def verify_pair(start, current):
    actual = js("""
      const get = id => document.getElementById(id);
      const sliders = Array.from(document.querySelectorAll("#board [role=slider]"));
      const bits = Array.from(document.querySelectorAll("#octets button"), b => b.getBoundingClientRect());
      const gap = bits[1].left - bits[0].right;
      const boundaries = [bits[0].left - gap / 2];
      for (let i = 1; i < 32; i++) boundaries.push((bits[i-1].right + bits[i].left) / 2);
      boundaries.push(bits[31].right + gap / 2);
      const handles = sliders.map(s => {
        const rect = s.querySelector("span").getBoundingClientRect();
        const center = rect.left + rect.width / 2;
        const bit = Number(s.getAttribute("aria-valuenow"));
        return [bit, Number(s.getAttribute("aria-valuemin")), Number(s.getAttribute("aria-valuemax")),
          s.textContent.trim(), Math.abs(center - boundaries[bit]) < 1,
          Boolean(s.getAttribute("aria-label"))];
      });
      const upper = sliders[0].firstElementChild.getBoundingClientRect();
      const lower = sliders[1].firstElementChild.getBoundingClientRect();
      const decimal = document.querySelector(".decimal").getBoundingClientRect();
      const weights = document.querySelector(".cell").getBoundingClientRect();
      const clear = upper.top >= decimal.bottom && upper.bottom < bits[0].top &&
        lower.top > weights.bottom;
      return [handles, clear, get("startingPrefix").value, get("prefix").textContent,
        get("mapRoot").textContent, get("mapPrefix").textContent, get("mapTotal").textContent,
        document.querySelectorAll(".and-octets .borrowed").length,
        document.querySelectorAll("#octets .borrowed").length,
        document.querySelectorAll(".and-label span")[1].textContent,
        get("mapGrid").childElementCount];
    """)
    network = ipaddress.IPv4Network(("192.168.10.130", start), strict=False)
    mask = ipaddress.IPv4Network((0, current)).netmask
    borrowed = current - start
    blocks = 2 ** (borrowed if borrowed <= 6 else min(6, borrowed - 6))
    expected = [[[start, 0, current, f"/{start}", True, True],
                 [current, start, 32, f"/{current}", True, True]],
                True, str(start), f"/{current}", str(network), f"/{current}",
                f"{2 ** borrowed:,}", 3 * borrowed, borrowed, str(mask), blocks]
    assert actual == expected, (actual, expected)


def drag(handle, target, pointer="mouse"):
    # Target real cell gaps rather than reading application snap points.
    x, y, end = js("""
      const grip = document.querySelector("#" + arguments[0] + " span").getBoundingClientRect();
      const cells = document.querySelectorAll("#octets button");
      const n = arguments[1];
      let end;
      if (n === "edge") end = document.querySelector("#editor .scroll").getBoundingClientRect().left + 8;
      else if (n === 0) end = cells[0].getBoundingClientRect().left - 2;
      else if (n === 32) end = cells[31].getBoundingClientRect().right + 2;
      else end = (cells[n-1].getBoundingClientRect().right + cells[n].getBoundingClientRect().left) / 2;
      return [grip.left + grip.width / 2, grip.top + grip.height / 2, end].map(Math.round);
    """, handle, target)
    request("/actions", {"actions": [{
        "type": "pointer", "id": pointer, "parameters": {"pointerType": pointer},
        "actions": [
            {"type": "pointerMove", "x": x, "y": y},
            {"type": "pointerDown", "button": 0},
            {"type": "pointerMove", "x": end, "y": y, "duration": 120},
            {"type": "pause", "duration": 2400 if target == "edge" else 0},
            {"type": "pointerUp", "button": 0}
        ]
    }]})


def sliders():
    js("document.getElementById('mapTab').click()")
    verify_pair(24, 24)
    for handle, target, start, current in [
        ("startDivider", 16, 16, 24), ("divider", 27, 16, 27),
        ("startDivider", 31, 27, 27), ("divider", 15, 27, 27),
        ("startDivider", 0, 0, 27), ("divider", 0, 0, 0),
        ("divider", 32, 0, 32), ("startDivider", 32, 32, 32)
    ]:
        drag(handle, target)
        verify_pair(start, current)

    js("document.getElementById('reset').click(); document.getElementById('startDivider').focus()")
    verify_pair(24, 24)
    keys("\ue014")  # Cannot cross the other handle.
    verify_pair(24, 24)
    keys("\ue012")
    verify_pair(23, 24)
    keys("\ue004")
    assert value("document.activeElement.id") == "divider"
    keys("\ue011")
    verify_pair(23, 23)
    keys("\ue013")
    verify_pair(23, 24)
    keys("\ue010")
    verify_pair(23, 32)
    keys("\ue008", "\ue004")
    keys("\ue010")
    verify_pair(32, 32)
    keys("\ue011")
    verify_pair(0, 32)
    js("document.getElementById('reset').click()")
    verify_pair(24, 24)
    js("document.getElementById('plus').click()")
    verify_pair(24, 25)
    js("document.getElementById('minus').click()")
    verify_pair(24, 24)
    js("""
      const select = document.getElementById("startingPrefix");
      select.value = 26;
      select.dispatchEvent(new Event("change"));
    """)
    verify_pair(26, 26)
    js("document.getElementById('reset').click()")
    print("PASS independent mouse drags, collisions, extremes, toolbar, keyboard and reset")


def keyboard():
    js("document.getElementById('andTab').click()")
    assert value("document.querySelectorAll('.and-octets button').length") == 96
    assert value("document.querySelectorAll('.and-octets button[tabindex=\"0\"]').length") == 3

    def check(row, bit, locked=False):
        state = js("""
          const rows = Array.from(document.querySelectorAll(".and-octets"));
          const cells = rows.map(row => Array.from(row.querySelectorAll("button")));
          const values = cells.map(list => list[arguments[0]].textContent);
          const equation = values[0] + " AND " + values[1] + " = " + values[2];
          return [cells.map(list => list.flatMap((b,i) => b.tabIndex === 0 ? [i] : [])),
            cells.map(list => list.findIndex(b => b.classList.contains("selected"))),
            cells.map(list => list.flatMap((b,i) => b.ariaPressed === "true" ? [i] : [])),
            cells[arguments[1]][arguments[0]] === document.activeElement,
            document.getElementById("equation").textContent === equation,
            document.querySelector("#truth [aria-current=true]").textContent === values.join("")];
        """, bit, row)
        assert state == [[[bit]] * 3, [bit] * 3, [[bit] if locked else []] * 3,
                         True, True, True], (row, bit, locked, state)

    js("document.querySelector('.and-octets button').focus()")
    check(0, 0)
    keys("\ue014")  # Right
    check(0, 1)
    keys("\ue004")  # Tab
    check(1, 1)
    keys("\ue004")
    check(2, 1)
    keys("\ue008", "\ue004")  # Shift+Tab
    check(1, 1)
    keys("\ue013")  # Up
    check(0, 1)
    keys("\ue015")  # Down
    check(1, 1)
    keys("\ue012")  # Left
    check(1, 0)
    keys("\ue010")  # End
    check(1, 31)
    keys("\ue007")  # Enter
    check(1, 31, True)
    keys("\ue012")
    check(1, 31, True)
    keys(" ")
    check(1, 31)
    keys(" ")
    check(1, 31, True)
    keys("\ue00c")  # Escape
    check(1, 31)
    keys("\ue011")  # Home
    check(1, 0)
    js("""
      document.querySelectorAll(".and-octets button")[11].click();
      document.getElementById("reset").click();
      document.querySelector(".and-octets button").focus();
    """)
    check(0, 0)
    assert value('document.querySelectorAll(".and-octets [aria-pressed=true]").length') == 0
    print("PASS keyboard, focus, locks, truth table and reset")


def map_preview():
    js("""
      document.getElementById("mapTab").click();
      setPrefix(25);
      document.querySelector(".map-block.current").focus();
    """)
    keys("\ue012")
    assert value("document.querySelector('#mapDetail h2').textContent") == "Preview · Subnet 1"
    for event, label in [("mouseenter", "Selected · Subnet 2"), ("mouseleave", "Preview · Subnet 1")]:
        js("document.querySelector('.current').dispatchEvent(new MouseEvent(arguments[0]))", event)
        assert value("document.querySelector('#mapDetail h2').textContent") == label
    js("document.getElementById('reset').click()")
    print("PASS keyboard map preview after simulated hover")


def mobile(url, width, height):
    # A borderless frame avoids Firefox's minimum desktop window width.
    js("""
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;inset:0;border:0;z-index:100";
      frame.width = arguments[1];
      frame.height = arguments[2];
      frame.src = arguments[0] + "#map";
      document.body.prepend(frame);
    """, url, width, height)
    try:
        for _ in range(100):
            if value("!!document.querySelector('iframe').contentDocument?.querySelector('.map-block')"):
                break
            time.sleep(.05)
        request("/frame", {"id": 0})
        verify_pair(24, 24)
        drag("startDivider", 22, "touch")
        verify_pair(22, 24)
        drag("divider", 26, "touch")
        verify_pair(22, 26)
        drag("startDivider", "edge", "touch")
        verify_pair(0, 26)
        js("document.getElementById('reset').click()")
        geometry = js("""
          const grips = Array.from(document.querySelectorAll(".divider span"), g => g.getBoundingClientRect());
          const scroller = document.querySelector("#editor .scroll");
          const box = scroller.getBoundingClientRect();
          scroller.scrollLeft = 37;
          document.querySelector("#octets button").click();
          return [innerWidth, innerHeight, document.documentElement.scrollWidth,
            grips.every(g => g.left >= box.left && g.right <= box.right),
            grips.every(g => g.width >= 44 && g.height >= 44), scroller.scrollLeft,
            document.querySelectorAll("#octets button").length];
        """)
        assert geometry == [width, height, width, True, True, 37, 32], geometry
        for tab in ("overview", "and", "map"):
            js("document.getElementById(arguments[0] + 'Tab').click()", tab)
            assert value("document.documentElement.scrollWidth <= innerWidth"), tab
        for target in ("mapControls", "subnetDetails", "editor"):
            ok = js("""
              const id = arguments[0];
              const button = document.querySelector('[data-target="' + id + '"]');
              if (!button.offsetWidth) return false;
              button.click();
              const rect = document.getElementById(id).getBoundingClientRect();
              return document.activeElement.id === id && location.hash === "#map" &&
                rect.top >= -1 && rect.bottom <= innerHeight + 1;
            """, target)
            assert ok, (width, target)
    finally:
        request("/frame", {"id": None})
        js("document.querySelector('iframe').remove()")
    print(f"PASS {width}x{height} viewport, grip, manual scroll and local jumps")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Run without -O so assertions are enabled")
    with candidate() as url, firefox() as socket_url, console_monitor(socket_url):
        request("/url", {"url": url})
        assert value("document.querySelectorAll('#octets button').length") == 32
        assert value("document.getElementById('ip').textContent") == "192.168.10.130"
        assert value("getComputedStyle(document.body).backgroundColor") == "rgb(16, 19, 23)"
        references = value('Array.from(document.querySelectorAll("link,script"), el => el.href || el.src)')
        assert {urlsplit(ref).path[1:] for ref in references} == ASSETS - {"index.html"}
        for ref in references:
            with urlopen(ref, timeout=5) as response:
                assert response.status == 200
        print("PASS clean candidate assets and startup")
        desktop()
        sliders()
        keyboard()
        map_preview()
        calculations()
        prefix_pairs()
        mobile(url, 390, 844)
        mobile(url, 360, 800)
