import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import Ajv from "ajv";
import standaloneCode from "ajv/dist/standalone/index.js";
import { compile } from "json-schema-to-typescript";
import { parse } from "yaml";

const STRUCTURE_SCHEMA = "schema/structure_schema.yml";
const SETTINGS_SCHEMA = "schema/settings_schema.yml";
const SETTINGS_DIR = "settings/";
const DEFAULT_SETTINGS = "symawe";
const OUT_DIR = new URL("../src/generated/", import.meta.url);

const readYaml = (path) => parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const banner = (source) => `/* Generated from ${source} by scripts/generate-types.mjs. */`;

/** The leading headers and units a table block requires, as the schema lists them. */
function requiredColumns(block) {
  const { properties } = block.allOf.find((part) => part.properties?.headers);
  const consts = (row) => properties[row].items.map((item) => item.const);
  return { headers: consts("headers"), units: consts("units") };
}

async function structureModule() {
  const schema = readYaml(STRUCTURE_SCHEMA);
  const types = await compile(schema, schema.title, {
    bannerComment: banner(STRUCTURE_SCHEMA),
    additionalProperties: false,
  });
  const blocks = Object.entries(schema.properties).filter(([name]) => name !== "metadata");
  const columns = Object.fromEntries(
    blocks.map(([name, block]) => [name, requiredColumns(block)]),
  );
  return `${types}
/** The blocks a structure document must carry. */
export const REQUIRED_BLOCKS = ${JSON.stringify(schema.required)} as const;

/** Every block the schema defines, with the headers and units it requires, in order. */
export const BLOCK_COLUMNS = ${JSON.stringify(columns, null, 2)} as const;
`;
}

/** `schema` with every property of every object it defines required, as a complete file has. */
function everyFieldRequired(schema) {
  if (Array.isArray(schema)) return schema.map(everyFieldRequired);
  if (schema === null || typeof schema !== "object") return schema;
  const out = Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [key, everyFieldRequired(value)]),
  );
  if (schema.properties) out.required = Object.keys(schema.properties);
  return out;
}

/** What is wrong with `settings` by `validate`, one line per error, or nothing. */
function problems(validate, settings) {
  if (validate(settings)) return "";
  return validate.errors
    .map(({ instancePath, message, params }) =>
      `${instancePath || "/"} ${message} ${JSON.stringify(params)}`)
    .join("\n");
}

async function settingsModules() {
  const schema = readYaml(SETTINGS_SCHEMA);
  const complete = everyFieldRequired(schema);
  const types = await compile(complete, schema.title, {
    bannerComment: banner(SETTINGS_SCHEMA),
    additionalProperties: false,
  });

  const ajv = new Ajv({ allErrors: true, code: { source: true, esm: true } });
  const validate = ajv.compile(schema);
  const validateComplete = new Ajv({ allErrors: true }).compile(complete);

  const files = readdirSync(new URL(`../${SETTINGS_DIR}`, import.meta.url))
    .filter((file) => file.endsWith(".yml"))
    .map((file) => [file.slice(0, -4), readYaml(`${SETTINGS_DIR}${file}`)]);
  for (const [name, settings] of files) {
    const wrong =
      problems(validate, settings) ||
      (name === DEFAULT_SETTINGS ? problems(validateComplete, settings) : "");
    if (wrong) throw new Error(`${SETTINGS_DIR}${name}.yml:\n${wrong}`);
  }
  const builtIns = Object.fromEntries(files);

  const defaults = JSON.stringify(builtIns[DEFAULT_SETTINGS], null, 2);
  const settings = `${types}
/** The settings each field left out comes from, ${SETTINGS_DIR}${DEFAULT_SETTINGS}.yml. */
export const DEFAULT_SETTINGS: ViewerSettings = ${defaults};

/** Each settings file of ${SETTINGS_DIR}, by its name. */
export const BUILT_IN_FILES: Record<string, unknown> = ${JSON.stringify(builtIns, null, 2)};
`;
  const check = standaloneCode(ajv, validate);
  const required = check.match(/require\([^)]*\)/);
  if (required) {
    const why = `its compiled check needs ${required[0]}, which a browser lacks`;
    throw new Error(`${SETTINGS_SCHEMA}: ${why}`);
  }
  const validator = `// @ts-nocheck
${banner(SETTINGS_SCHEMA)}
${check}`;
  return { settings, validator };
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(new URL("structure.ts", OUT_DIR), await structureModule());
const { settings, validator } = await settingsModules();
writeFileSync(new URL("settings.ts", OUT_DIR), settings);
writeFileSync(new URL("validateSettings.ts", OUT_DIR), validator);
