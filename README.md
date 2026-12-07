# @symawe/viewer

> **Work in progress.** Early and unstable. The component API, the run format
> and the package name all change without notice. Not on npm — pin a git tag
> if you depend on it.

Browser viewer for SymbolicAWEModels runs. Reads the `.arrow` files SymAWE
exports: frame columns plus an awesIO structure topology carried in the schema
metadata.

Consumed by `symawe.com`. See it run live on the test fixtures at
[opensourceawe.github.io/SymAWEViewer](https://opensourceawe.github.io/SymAWEViewer/).

| V3 kite, beam model | V3 kite, point-mass model |
| --- | --- |
| ![The V3 kite's beam model: wing tubes, canopy and bridle above the tether](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_kite.png) | ![The V3 kite's point-mass model: wing points, canopy and bridle above the tether](https://opensourceawe.github.io/SymAWEViewer/images/v3_psm_kite.png) |

## Use

```tsx
import { SymAWEViewer } from "@symawe/viewer";

<div style={{ height: "100dvh" }}>
  <SymAWEViewer src="/sim/v3_beam_pose.arrow" />
</div>;
```

Size the parent: the viewer fills it. [Using SymAWEViewer from your own
software](https://opensourceawe.github.io/SymAWEViewer/guide.html) covers
installing it, loading a run by URL, as bytes or behind a login, its callbacks,
and hosts that are not React, such as a plain HTML page or a three.js app, with
examples that run live.

## What it draws

Everything is read from the structure document, and nothing is guessed from
names:

- **Segments by role.** A segment of a tether some winch reels is the power
  path; of a tether no winch reels, a tether; one of the pair a pulley trades
  length between, a pulley line; anything else, fixed bridle.
- **Tubes** as cylinders at their `diameter`, between their two bodies, or as
  lines where the file gives no `diameter`. Frames carry points only, so a body
  moves with the mean displacement of the points fixed to it, and a body with
  none with the bodies its tubes join it to.
- **Canopy faces** as a translucent surface over their corners.
- **Each `fixed` point** as a cone: the ground anchor.
- **Bodies and spanwise stations** as groups of points. Clicking a point
  highlights its body, clicking again each station it belongs to.

`palette` recolors any of these; the overlay carries a legend of the roles the
run has.

![The V3 beam model's bridle up close, pulley lines and fixed bridle in their role colours beside the legend](https://opensourceawe.github.io/SymAWEViewer/images/v3_beam_bridle.png)

For custom chrome, drop `Structure` into your own `Canvas`, with `highlight`
and `onPick` for the groups:

```tsx
import { framing, loadRun, Structure } from "@symawe/viewer";
```

## Run format

A run is one Arrow IPC file, uncompressed. `decodeRun` refuses a compressed one
by name: arrow-js decodes only codecs the host registers, and this viewer
registers none.

- Schema metadata key `topology` holds an awesIO structure document as JSON:
  `headers`/`units`/`data` blocks referencing each other by name.
- Columns `X`, `Y`, `Z` hold one world-frame position list per row, one row per
  frame, one position per row of the `points` block.

The document is read against `schema/structure_schema.yml`, vendored from
1-Bart-1/awesIO@99a36e2, awesIO 0.1.0; `pnpm generate` writes its TypeScript
types to `src/generated/`. `decodeRun` refuses an unknown major `awesIO_version`
and warns on an unknown minor, reads an absent optional block as an empty one
and an absent optional column as absent, and refuses a document whose
`connectivity_sha` its own blocks do not hash to.

## Development

```sh
pnpm install
pnpm test        # generates the types, then runs vitest
pnpm typecheck
pnpm site        # builds the documentation site and its examples into site/dist
pnpm screenshots # writes the README's images into site/dist/images
```

`pnpm exec playwright install chromium` fetches the browser the screenshots
need. Every push to `main` builds the site and its images and publishes them
with GitHub Pages.

## Versioning

Consumers pin a git tag. The site repo records which viewer tag it was built
against, so a site tag identifies exactly one viewer build.

## License

MIT — see [LICENSE](LICENSE).
