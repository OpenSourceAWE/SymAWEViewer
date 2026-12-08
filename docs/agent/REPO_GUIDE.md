# SymAWEViewer repo guide

## The viewer owns its window

Everything inside a viewer's box belongs to SymAWEViewer: the 3D scene, the 2D panels, the scrubber and playback controls, the readout, the inspector, the legend, every button, and how all of them look. A host only places the box. It chooses the run and the settings, adds its own buttons as `actions`, and reacts to callbacks such as `onFrameChange`, `onLoad` and `onError`.

So a feature a host would otherwise draw is built here, as part of the viewer and themed by its settings, never left to the host. A new look or a control a host may switch off is a field of `schema/settings_schema.yml` with its value in `settings/symawe.yml`, never a new prop. The low-level parts, such as `Structure` and `TimePanel`, stay exported for software that builds something other than a run viewer.

## Settings

- `schema/settings_schema.yml` defines every field; `settings/*.yml` are the built-ins, `symawe.yml` the default and complete.
- `pnpm generate` writes the types, a compiled check and the built-ins into `src/generated/`, and fails on a built-in the schema refuses or a default missing a field.
- A colour, width or font is read from the theme, never written inline in a component.
