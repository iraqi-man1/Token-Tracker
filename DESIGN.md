# TokenTrack design

True dark by request: neutral black, grey and white with no colour tint. Operate mode: the person is checking and comparing numbers. It was written with the [Impeccable](https://github.com/pbakaus/impeccable) guidance and replaces the earlier card-based design.

## Ideas

1. **The year is the control.** The 365-day map is always on screen. Pressing a day or dragging across days chooses the period, and presets move the same outline.
2. **The total is a sum.** Input + output = without cache; + cache write + cache read = with cache. It is one line of arithmetic, stacked like a column sum on phones.
   The two results are buttons: they choose whether the page counts cache.
3. **One comparison table.** Tools and models down, accounts across, all accounts first. Its names are the filters, so there are no filter menus, and choosing one never hides the others.
4. **One page.** Sessions, projects and the cost estimate show the essentials and open in place. Only Settings is separate.

## Colour

| Role | Value |
|---|---|
| Ground, control area, raised | `#0c0c0d`, `#050505`, `#1b1b1e` |
| Rules, control borders | `#2a2a2e`, `#7f7f87` |
| Text, secondary text | `#f5f5f6`, `#b3b3ba` |
| Marker yellow | `#f3dc5c`: what is selected or counted, links, focus. Never decoration |
| Claude Code, Codex, Gemini CLI, Antigravity | `#eb7842`, `#5b9df5`, `#d977b5`, `#17a37a`, checked for colour-blind separation and contrast on the ground |
| Year map | `#19191b` to `#f5f5f6`, by quartile of active days |

## Type

- **Besley** for page titles and section headings only.
- **Atkinson Hyperlegible Next** for everything else, and its **Mono** for every number: its digits are drawn to be hard to confuse.

## Rules

- No cards. Areas are separated by ground colour and space; thin rules appear only between table rows.
- Corners are 4px on controls. No pill buttons, no gradients, no glows. Only tooltips have a shadow.
- Icons are drawn as SVG, never text symbols.
- Motion shows a change of state, lasts under 350 ms, and is off for reduced motion.
- Every number that is shortened shows its full value in a tooltip or table.
