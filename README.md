# @symawe/viewer

> **Work in progress.** Early and unstable. The component API, the run format and the package name all change without notice. Not on npm — pin a git tag if you depend on it.

Browser viewer for SymbolicAWEModels runs. Reads the `.arrow` files SymAWE exports: frame columns plus an awesIO structure topology carried in the schema metadata.

Consumed by `symawe.com`. See it run live on the test fixtures at [opensourceawe.github.io/SymAWEViewer](https://opensourceawe.github.io/SymAWEViewer/).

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

The viewer fills a parent that has a height. In one without, it is as tall as its views and panels, so a page that scrolls has no second scroll bar inside it. Everything inside its box is the viewer's; the host places the box, picks the run and the [settings](settings/symawe.yml), and reads and sets what it shows through one view object.

## Documentation

- [The live viewer](https://opensourceawe.github.io/SymAWEViewer/) runs on the test fixtures, and under it says what it draws, how it colours the lines and draws the forces, which quantities the panels show, what inspecting a part gives and how a run plays.
- [Using SymAWEViewer from your own software](https://opensourceawe.github.io/SymAWEViewer/guide.html) covers installing it, loading a run by URL, as bytes or behind a login, a run that is still growing, the props and callbacks, the view, comparing runs and sweeps, settings, hosts that are not React, the run format and every export, with examples that run live.

## Development

```sh
pnpm install
pnpm test        # generates the types, then runs vitest
pnpm typecheck
pnpm site        # builds the documentation site and its examples into site/dist
pnpm screenshots # writes the site's images into site/dist/images
```

`pnpm generate`, which the scripts above run first, writes the TypeScript types of the structure and settings schemas, the compiled settings check and the built-in settings into `src/generated/`.

The site's pages are `site/viewer.md`, under the live viewer, and `site/guide.md`. `test/fixtures/v3_psm_sim.arrow` is 3 s of real V3 flight. `scripts/export_v3_fixture.jl` flies it and `scripts/v3_fixture_document.mjs` brings its document to the vendored schema.

`pnpm exec playwright install chromium` fetches the browser the screenshots need. Every push to `main` builds the site and its images and publishes them with GitHub Pages.

## Versioning

Consumers pin a git tag. The site repo records which viewer tag it was built against, so a site tag identifies exactly one viewer build.

## License

MIT — see [LICENSE](LICENSE).
