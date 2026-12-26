# TokenTrack design

Deep dark by request: a near-black ink green. Operate mode: the person is checking and comparing numbers. It was written with the [Impeccable](https://github.com/pbakaus/impeccable) guidance and replaces the earlier card-based design.

## Ideas

1. **The year is the control.** The 365-day map is always on screen. Pressing a day or dragging across days chooses the period, and presets move the same outline.
2. **The total is a sum.** Input + output = without cache; + cache write + cache read = with cache. It is one line of arithmetic, stacked like a column sum on phones.
3. **One comparison table.** Tools and models down, accounts across, combined first. Its headers are the filters.

## Colour

| Role | Value |
|---|---|
| Ground, control area, raised | `#07130f`, `#030a08`, `#10271f` |
| Rules, control borders | `#1d3a30`, `#5f8a77` |
| Text, secondary text | `#f1f5ea`, `#a9c7b4` |
| Marker yellow | `#f3dc5c`: what is selected or counted, links, focus. Never decoration |
| Claude Code, Codex, Gemini CLI | `#eb7842`, `#5b9df5`, `#d977b5`, checked for colour-blind separation and contrast on the ground |
| Year map | `#0c1f19` to `#e4f5dc`, by quartile of active days |

## Type

- **Besley** for page titles and section headings only.
- **Atkinson Hyperlegible Next** for everything else, and its **Mono** for every number: its digits are drawn to be hard to confuse.

## Rules

- No cards. Areas are separated by ground colour and space; thin rules appear only between table rows.
- Corners are 4px on controls. No pill buttons, no gradients, no glows. Only tooltips have a shadow.
- Icons are drawn as SVG, never text symbols.
- Motion shows a change of state, lasts under 350 ms, and is off for reduced motion.
- Every number that is shortened shows its full value in a tooltip or table.
