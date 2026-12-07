# Using SymAWEViewer from your own software

SymAWEViewer is a window onto a simulation run. Your application decides where the window goes and how large it is, and hands it a run. Everything inside the window is the viewer's: the 3D scene, the camera and its controls, the overlay and legend, and what a click on the kite highlights. You change what it shows through its props, never by reaching into it.

Every example on this page is a file the site's own build compiles and serves, so none of them can drift from the component. Each one runs live: open it beside the code.

## Install

The package is not on npm. Install it from a git tag, which builds it on install:

```sh
pnpm add github:OpenSourceAWE/SymAWEViewer#<tag>
```

`react`, `react-dom`, `three`, `@react-three/fiber` and `@react-three/drei` are peer dependencies, so the viewer uses your application's copies rather than bringing its own. A bundle holding two copies of three.js has two `THREE` namespaces, and every `instanceof` check between them fails without an error. Tell your bundler to keep one copy of each; with Vite:

```ts
export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "three", "@react-three/fiber", "@react-three/drei"],
  },
});
```

A host that is not React needs none of this: see Hosts that are not React, below.

## A React host

[Run it live.](examples/react.html)

<!-- example: examples/react.tsx -->

**Size the parent, not the viewer.** The viewer fills its parent and sets `height: 100%` inline, which a `className` cannot override: `<SymAWEViewer className="h-dvh" />` collapses to nothing. Give the parent a height, as above, or pass `style`, which does win. The viewer warns on the console when it lands in a box of zero height.

## Loading a run

There are three ways to hand it a run:

- **By URL**: `src="/runs/flight.arrow"`. The viewer fetches it.
- **With credentials**: `src` plus `fetchOptions`, which go to that `fetch` unchanged, such as `{ credentials: "include" }` for a cookie session or `{ headers: { Authorization: "Bearer …" } }`.
- **As bytes**: `data`, an `ArrayBuffer` or `Uint8Array` you fetched yourself, for a request your own client makes, such as one behind a token it refreshes. `data` wins over `src`.

[Run it live.](examples/bytes.html)

<!-- example: examples/bytes.tsx -->

Changing `src` or `data` loads the new run and resets what was highlighted. A run that fails to load, decode or verify shows its reason in the window and goes to `onError`.

## Props and callbacks

| Prop | What it does |
| --- | --- |
| `src`, `data`, `fetchOptions` | The run, as above. |
| `frame` | Which of the run's frames to draw, from 0. Past the last frame it draws the last. |
| `onLoad(run)` | Called once a run is decoded, with its topology and frames: use it for the frame count, the kite's name or the connectivity hash. |
| `onError(error)` | Called when a run fails to load, decode or verify. |
| `palette` | Recolours any part: segment roles, tubes, canopy, anchors, highlight. |
| `background` | The scene's background colour. |
| `showOverlay` | The name, counts and legend over the top-left corner; on by default. |
| `className`, `style` | On the viewer's outer box. |
| `children` | Your own chrome, drawn over the scene inside the viewer's box. |

The `Run` that `onLoad` gives you is the decoded file. `decodeRun` and `loadRun` give you the same without a viewer, for a host that wants a run's numbers.

## Where a run comes from

A run is the `.arrow` log [SymbolicAWEModels](https://github.com/OpenSourceAWE/SymbolicAWEModels.jl) writes for a simulation:

```julia
save_log(logger, sys_struct, "flight"; path = "runs")   # writes runs/flight.arrow
```

It is one uncompressed Arrow IPC file. Its columns hold one row per frame, with `X`, `Y` and `Z` the world-frame position of every point. Its schema metadata holds, under the key `topology`, the kite's structure as an [awesIO structure document](https://github.com/1-Bart-1/awesIO): its points, segments, tethers, winches, bodies, tubes and canopy, which is what the viewer draws the frames on. The viewer reads that document against the awesIO schema it vendors, and refuses a file whose structure does not hash to the connectivity hash it carries, or that is compressed. The [README](https://github.com/OpenSourceAWE/SymAWEViewer#run-format) gives the format in full.

## Hosts that are not React

`mount` puts a viewer into any element and takes the same props as the component. It returns `update`, which replaces the props, and `unmount`, which removes the viewer and frees its canvas.

The standalone build is the whole viewer in one ES module, React and three.js included, so a page that loads it bundles nothing and installs nothing. The site serves the build of `main` as [`symawe-viewer.js`](symawe-viewer.js); an install from a git tag has the tagged build at `dist/standalone.js`, which a host imports as `@symawe/viewer/standalone`.

### A plain HTML page

[Run it live.](examples/plain.html)

<!-- example: public/examples/plain.html -->

### A three.js application

The viewer draws in its own canvas, so it sits beside your scene or over it, never inside it. [Run it live.](examples/three.html)

<!-- example: examples/three.ts -->

The standalone build carries its own three.js, separate from yours. The two never share an object, so the only sign of it is three.js warning once on the console that it was loaded twice. A host that already bundles React and dedupes three.js imports `mount` from `@symawe/viewer` instead, and loads three.js once.

## The boundary

The viewer owns everything inside its box. It frames the camera on the run when it loads, orbits, pans and zooms under the pointer, highlights what is clicked and draws its own overlay, legend and error. None of that state reaches the host, and no prop sets it.

The host owns everything outside: where the box goes and how large it is, which run it shows and which frame, its colours, and the chrome around it, or over it through `children`. For chrome the viewer does not draw, `Structure` is the kite alone as a `@react-three/fiber` object, to put in a `Canvas` of your own.
