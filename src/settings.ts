import { parse } from "yaml";
import {
  BUILT_IN_FILES,
  DEFAULT_SETTINGS,
  type Theme,
  type ViewerSettings,
} from "./generated/settings";
import { validate as validateSchema } from "./generated/validateSettings";
import { isRecord } from "./topology";

export { DEFAULT_SETTINGS };
export type {
  Controls,
  FontTheme,
  ForceColours,
  GridTheme,
  PlotTheme,
  SceneTheme,
  StructureColours,
  SurfaceTheme,
  TextColours,
  Theme,
  ReferenceTheme,
  TrailTheme,
  ViewerSettings,
} from "./generated/settings";

type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** Settings that may leave out any field, as a settings file does. */
export type PartialSettings = DeepPartial<ViewerSettings>;

/** Where settings come from: a built-in's name, the URL of a settings file, or the settings. */
export type SettingsSource = string | PartialSettings;

/** The names of the settings files that ship with the viewer. */
export const BUILT_IN_SETTINGS = Object.keys(BUILT_IN_FILES);

/** The theme every field a host leaves out takes its value from. */
export const DEFAULT_THEME: Theme = DEFAULT_SETTINGS.theme;

interface SchemaError {
  instancePath: string;
  keyword: string;
  message?: string;
  params: Record<string, unknown>;
}

/** The schema's check, which leaves what it refused in `errors`. */
const validate = validateSchema as ((settings: unknown) => boolean) & { errors?: SchemaError[] };

/** The value at a JSON pointer `path` into `settings`, which holds it. */
function valueAt(settings: unknown, path: string): unknown {
  return path
    .split("/")
    .slice(1)
    .reduce((value, key) => (value as Record<string, unknown>)[key], settings);
}

/** One line on what is wrong with the field an `error` of the schema points at. */
function describe(settings: unknown, { instancePath, keyword, message, params }: SchemaError) {
  const field = instancePath.slice(1).replaceAll("/", ".");
  if (keyword === "additionalProperties") {
    const name = [field, params.additionalProperty].filter(Boolean).join(".");
    return `${name} is not a settings field`;
  }
  const value = JSON.stringify(valueAt(settings, instancePath));
  const must =
    keyword === "pattern"
      ? "must be a colour as #rrggbb"
      : keyword === "enum"
        ? `must be one of ${(params.allowedValues as unknown[]).join(", ")}`
        : message;
  return field ? `${field} is ${value}, but ${must}` : `settings ${must}`;
}

/** What is wrong with `settings`, a line per field refused; empty where valid. */
export function settingsProblems(settings: unknown): string[] {
  if (!validate(settings)) return (validate.errors ?? []).map((error) => describe(settings, error));
  return relationProblems(merged(DEFAULT_SETTINGS, settings));
}

/** The most grid cells along a section. */
const MOST_CELLS = 1000;

/** A line per field that the schema allows alone but that contradicts another field. */
function relationProblems({ theme: { scene } }: ViewerSettings): string[] {
  const problems: string[] = [];
  if (scene.fog && scene.fog.near >= scene.fog.far) {
    problems.push(`theme.scene.fog.near is ${scene.fog.near}, but must be below far, ${scene.fog.far}`);
  }
  const { cell_size, section_size } = scene.grid;
  const cells = section_size / cell_size;
  if (Math.round(cells) < 1 || Math.abs(cells - Math.round(cells)) > 1e-6) {
    problems.push(
      `theme.scene.grid.section_size is ${section_size}, but must be a multiple of cell_size, ${cell_size}`,
    );
  } else if (cells > MOST_CELLS) {
    problems.push(
      `theme.scene.grid.cell_size is ${cell_size}, but must fit at most ${MOST_CELLS} times in section_size, ${section_size}`,
    );
  }
  return problems;
}

/** `override` over `base`, object by object; anything else `override` gives replaces. */
function merged<T>(base: T, override: unknown): T {
  if (!isRecord(base) || !isRecord(override)) {
    return (override === undefined ? base : override) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) out[key] = merged(base[key], value);
  return out as T;
}

/** `settings` checked against the schema, each field left out taken from `DEFAULT_SETTINGS`. */
export function resolveSettings(settings: unknown): ViewerSettings {
  const problems = settingsProblems(settings);
  if (problems.length > 0) throw new Error(`settings refused: ${problems.join("; ")}`);
  return merged(DEFAULT_SETTINGS, settings);
}

/** Whether `source` names a settings file by URL rather than a built-in by name. */
export function isSettingsUrl(source: string): boolean {
  return /[/.:]/.test(source);
}

/** The built-in settings `name`, resolved. */
export function builtInSettings(name: string): ViewerSettings {
  if (!Object.hasOwn(BUILT_IN_FILES, name)) {
    throw new Error(
      `no built-in settings are named "${name}"; there are ${BUILT_IN_SETTINGS.join(", ")}`,
    );
  }
  return resolveSettings(BUILT_IN_FILES[name]);
}

/** The settings `source` gives: a built-in by name, a YAML or JSON file by URL, or settings. */
export async function loadSettings(source: SettingsSource): Promise<ViewerSettings> {
  if (typeof source !== "string") return resolveSettings(source);
  if (!isSettingsUrl(source)) return builtInSettings(source);
  const response = await fetch(source);
  if (!response.ok) {
    throw new Error(`settings ${source}: ${response.status} ${response.statusText}`);
  }
  try {
    return resolveSettings(parse(await response.text()) ?? {});
  } catch (error) {
    throw new Error(`settings ${source}: ${(error as Error).message}`, { cause: error });
  }
}
