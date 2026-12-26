# TokenTrack design

Based on the MongoDB analysis in [awesome-design-md](https://github.com/VoltAgent/awesome-design-md) (MIT). It borrows tokens and component rules only: TokenTrack is not affiliated with MongoDB and uses none of its names, logos or licensed fonts.

| Role | Value | Rule |
|---|---|---|
| Canvas | `#001e2b` | Page background. Cards `#062a38`, sidebar `#001722` |
| Hairline | `#16404f`, strong `#4a7080` | 1px borders. No shadows except tooltips |
| Green | `#00ed64` | One solid button per screen (Sync now), focus rings, links, the final double rule |
| Platform green | `#00684a` | The total card only |
| Text | `#ffffff`, soft `#a8b9c2`, on green `#c3f0d2` | Never coloured by data |
| Shape | Cards 12px, total card 16px, inputs 8px, buttons fully round | |
| Spacing | Multiples of 4px; card padding 24px, gaps 20px | |

**Changed from the source:** headings are serif (Newsreader), numbers are monospace (Source Code Pro), and Figtree replaces Euclid Circular A, which is commercial. The app is dark throughout.

**Data colours:** Claude Code `#e8693a`, Codex `#3f8ae8`, Gemini CLI `#d45fa8`. Checked for colour-blind separation and contrast on the card colour. A tool keeps its colour in every view. The heatmap uses the green ramp from `#0d3442` to `#d8fbe4`.

**Signature:** the total is written as a ledger sum. Input and output add up to "without cache"; cache is added below; a double rule closes "with cache".
