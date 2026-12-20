# BitShift
[![Live Demo](https://img.shields.io/badge/▶_Launch-BitShift-00C853?style=for-the-badge)](https://lilp4cket.github.io/BitShift/)
BitShift is an interactive IPv4 subnetting visualizer that shows how individual bits and the CIDR prefix determine a subnet’s boundaries and usable host range.

**Version** v0.6 · **Author** [Adrian Perez (@lilp4cket)](https://github.com/lilp4cket)

## Purpose and motivation

I built BitShift while studying for the Cisco CCNA certification. I wanted a way to check subnet calculations by hand, then change one bit at a time to see why the results changed.

## Features

- Toggle any of the 32 IPv4 bits across four octets.
- Adjust two prefix dividers from `/0` through `/32` using a mouse, touch, or the keyboard.
- See the subnet mask, network address, broadcast address, usable host count, and host range update immediately.
- Explore `/31` point-to-point links with two usable endpoints and `/32` single-host routes. Neither has a broadcast address.
- Select **Reset** to restore `192.168.10.130/24`.

## Navigating the tabs

**Overview** (`#overview`) shows subnet details and the mathematical breakdown. **Binary AND** (`#and`) shows how the mask determines the network address. **Subnet Map** (`#map`) visualizes the entire starting network. All tabs share the editor and Reset button. Reset restores the default address and both prefixes to `/24` while keeping the current tab open.

Use the left and right arrows, Home, or End when a tab has focus. Browser Back and Forward also switch views without changing the address, prefixes, or locked column. The URL identifies the view only. Missing or unknown hashes open Overview.

## How the visualization works

Each octet displays its decimal value above eight binary digits. The weights below the digits run from 128 to 1. Add the weights of the bits set to `1` to get the decimal value.

Drag the **cyan handle above the bits** to set the starting network prefix. Drag the **amber handle below the bits** to set the current CIDR prefix. Cyan bits belong to the original network, purple bits between the dividers are borrowed, and amber bits remain for hosts.

Each handle snaps to a bit boundary and stops at the other handle. Both can share a boundary when no bits are borrowed. Focus either slider and use the arrow keys to move one bit at a time, or Home and End to jump to its allowed limits.

The starting prefix dropdown and **−** / **+** buttons remain available. These toolbar controls move the other prefix along if needed to keep the starting prefix at or below the current prefix.

The subnetting breakdown shows how many subnets fit in the original network and how many addresses each contains. Moving the amber divider one position to the right adds one network bit and halves the number of addresses in each subnet. With the prefix fixed, flipping a host bit keeps the address in the same subnet. Flipping a network or borrowed bit moves it to a different subnet.

Host counts describe theoretical subnet capacity. A `/0` covers all IPv4 addresses, including reserved and special-purpose ranges. The prefix `0.0.0.0/0` is commonly used for the default route.

## Binary AND Operation

Select **Binary AND** to compare the IPv4 address, subnet mask, and network address. A mask bit of 1 keeps the corresponding address bit. A mask bit of 0 clears it. The three rows scroll together on narrow screens.

For a directly connected subnet, a device can AND both its local IP and the destination IP with the local subnet mask, then compare the results. For example, `192.168.10.130` and `192.168.10.200` both yield `192.168.10.0` with a `/24` mask.

Hover over a bit to see its equation and the matching truth table entry. Click or tap to lock a column and repeat to unlock. Tab and Shift+Tab move between rows at the selected column. Left and Right change columns, Up and Down change rows, and Enter or Space toggles the lock. Escape releases the lock.

## Subnet Map

Each borrowed bit splits rectangles in half, alternating between left/right and top/bottom. Cyan marks the current IP and purple marks your selection. Hover or focus a block to preview it. Click, tap, or press Enter to select it. Arrow keys move between neighboring blocks.

For `192.168.10.130` with a starting prefix of `/24` and a subnet prefix of `/27`, the current subnet is number **5**. Its three borrowed bits are `100` (decimal 4) because subnet numbers start at 1 and identifiers start at 0. **Explore this subnet** sets the shared IP to the first usable address without changing either prefix.

The map displays at most 64 rectangles. Open a dashed region to zoom in. **Zoom out** returns one level, **Starting network** returns to the full range, and **Locate IP** jumps to the current subnet. The details panel shows the full identifier and address range even when the blocks only have room for short labels.

The layout uses 96% of the desktop width up to 2480 pixels. On narrow screens the editor initially shows both handles. Scroll sideways to see all four octets, or hold a dragged handle near an edge to pan. Use **Editor**, **Map**, and **Details** to move within the map tab without changing the URL or selection.

## Worked example — 192.168.0.120/27

To follow along from the default address, turn off all bits in the third octet. In the fourth, leave only the bits weighted 64, 32, 16, and 8 on. They add up to 120. Leave the cyan handle at `/24` and move the amber handle to `/27`.

The vertical bar marks the boundary after 27 network bits, leaving 5 host bits.

```text
IP address   11000000.10101000.00000000.011|11000
Network      11000000.10101000.00000000.011|00000
Broadcast    11000000.10101000.00000000.011|11111
```

Setting all five host bits to zero gives the network address. Setting them to one gives the broadcast address. The subnet contains 2⁵ = 32 addresses, of which 32 − 2 = 30 are usable by hosts.

| Property | Value |
| --- | --- |
| Subnet mask | `255.255.255.224` |
| Network address | `192.168.0.96` |
| Broadcast address | `192.168.0.127` |
| Usable host range | `192.168.0.97` – `192.168.0.126` |
| Usable hosts | 30 |

## Technologies used

- HTML for the page structure and controls
- CSS for the responsive layout and bit colors
- Vanilla JavaScript for subnet calculations and interaction

## Installation and local usage

Clone the repository or download and extract the ZIP from GitHub.

```sh
git clone https://github.com/lilp4cket/BitShift.git
cd BitShift
```

Open `index.html` in Firefox. BitShift runs locally without external dependencies, a build step, or a web server.

## Project file structure

```text
BitShift/
├── index.html    Page structure and subnet results
├── style.css     Layout, colors, and typography
├── script.js     Binary editor, divider controls, and subnet calculations
├── map.js        Subnet partitioning, zoom, and selection
├── favicon.svg   Browser tab icon
├── tests/regression.py   Firefox release checks
└── README.md     Project documentation
```

## Release checks

Run the suite from a Git checkout with Python 3, Firefox and geckodriver on your path. These tools are only used for testing.

```sh
python3 tests/regression.py
```

The suite checks that Git knows about all five runtime files, copies their current working versions into a temporary directory, and serves that directory on loopback. It compares calculations with Python’s `ipaddress`, exercises all 561 prefix pairs, checks independent slider movement, keyboard input and reset behavior, and tests desktop and phone layouts in headless Firefox. A failed assertion stops the run.

Before publishing, verify the intended commit includes the tested versions of `index.html`, `style.css`, `map.js`, `script.js` and `favicon.svg`. The suite also tests unstaged edits to tracked files.

## Asset versioning

For each release, update the CSS and JavaScript URLs in `index.html` together. Use the release number without the leading `v`, as in `style.css?v=0.6`, `map.js?v=0.6` and `script.js?v=0.6`. Changing the query string gives browsers a new cache key. Keep the filenames unchanged and the paths relative so the assets work locally and under the GitHub Pages project path.

## Development roadmap

- [ ] Editable IPv4 address in dotted-decimal notation
- [x] Binary subnet mask visualization
- [x] Highlighting for borrowed network bits
- [x] Wildcard mask in subnet details on the map
- [x] Binary AND operation visualization
- [x] Interactive subnet division map
- [ ] Variable-length subnet mask (VLSM) calculator
- [ ] Subnetting practice mode
