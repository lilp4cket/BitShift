# BitShift

BitShift is an interactive IPv4 subnetting visualizer that shows how individual bits and the CIDR prefix determine a subnet’s boundaries and usable host range.

**Version** v0.4 · **Author** [Adrian Perez (@SkillaWade)](https://github.com/SkillaWade)

## Purpose and motivation

I built BitShift while studying for the Cisco CCNA certification. I wanted a way to check subnet calculations by hand, then change one bit at a time to see why the results changed.

## Features

- Toggle any of the 32 IPv4 bits across four octets.
- Adjust the prefix from `/0` to `/32` with a draggable divider, the **−** and **+** buttons, or the arrow keys when the divider has focus.
- See the subnet mask, network address, broadcast address, usable host count, and host range update immediately.
- Explore `/31` point-to-point links with two usable endpoints and `/32` single-host routes. Neither has a broadcast address.
- Select **Reset** to restore `192.168.10.130/24`.

## Navigating the tabs

**Overview** (`#overview`) shows subnet details and the mathematical breakdown. **Binary AND** (`#and`) shows how the mask determines the network address. Both tabs share the editor and Reset button. Reset restores the default address and both prefixes to `/24` while keeping the current tab open.

Use the left and right arrows, Home, or End when a tab has focus. Browser Back and Forward also switch views without changing the address, prefixes, or locked column. The URL identifies the view only. Missing or unknown hashes open Overview.

## How the visualization works

Each octet displays its decimal value above eight binary digits. The weights below the digits run from 128 to 1. Add the weights of the bits set to `1` to get the decimal value.

Choose a **Starting prefix** to define the original network (cyan). The divider sets the current CIDR prefix. Bits between the two prefixes are borrowed subnet bits (purple). The remaining bits are host bits (amber).

The subnetting breakdown shows how many subnets fit in the original network and how many addresses each contains. If the prefixes cross, the other prefix follows the one you changed. Moving it one position to the right adds one network bit and halves the number of addresses in each subnet. With the prefix fixed, flipping a host bit keeps the address in the same subnet. Flipping a network or borrowed bit moves it to a different subnet.

## Binary AND Operation

Select **Binary AND** to compare the IPv4 address, subnet mask, and network address. A mask bit of 1 keeps the corresponding address bit. A mask bit of 0 clears it. The three rows scroll together on narrow screens.

Hover over a bit to see its equation and the matching truth table entry. Click or tap to lock a column and repeat to unlock. With the keyboard, Tab into a row, use the left and right arrows to explore, and press Enter or Space to lock or unlock. Escape releases the lock.

## Worked example — 192.168.0.120/27

To follow along from the default address, turn off all bits in the third octet. In the fourth, leave only the bits weighted 64, 32, 16, and 8 on. They add up to 120. Move the divider to `/27`.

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
git clone https://github.com/SkillaWade/BitShift.git
cd BitShift
```

Open `index.html` in Firefox. BitShift runs locally without external dependencies, a build step, or a web server.

## Project file structure

```text
BitShift/
├── index.html    Page structure and subnet results
├── style.css     Layout, colors, and typography
├── script.js     Binary editor, divider controls, and subnet calculations
├── favicon.svg   Browser tab icon
└── README.md     Project documentation
```

## Asset versioning

For each release, update the CSS and JavaScript URLs in `index.html` together. Use the release number without the leading `v`, as in `style.css?v=0.4` and `script.js?v=0.4`. Changing the query string gives browsers a new cache key. Keep the filenames unchanged and the paths relative so the assets work locally and under the GitHub Pages project path.

## Development roadmap

- [ ] Editable IPv4 address in dotted-decimal notation
- [x] Binary subnet mask visualization
- [x] Highlighting for borrowed network bits
- [ ] Wildcard mask
- [x] Binary AND operation visualization
- [ ] Interactive subnet division map
- [ ] Variable-length subnet mask (VLSM) calculator
- [ ] Subnetting practice mode
