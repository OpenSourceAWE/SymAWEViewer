/// <reference types="vite/client" />
import { marked } from "marked";
import guide from "./guide.md?raw";

const EXAMPLES: Record<string, string> = import.meta.glob(
  ["./examples/*.{tsx,ts}", "./public/examples/*.{html,yml}"],
  { query: "?raw", import: "default", eager: true },
);

const LANGUAGE: Record<string, string> = { ts: "ts", tsx: "tsx", html: "html", yml: "yaml" };

/** `guide.md` with each `<!-- example: <path> -->` replaced by that file's code. */
function withExamples(markdown: string): string {
  return markdown.replace(/<!-- example: (\S+) -->/g, (_, path: string) => {
    const code = EXAMPLES[`./${path}`];
    if (code === undefined) throw new Error(`guide.md names a missing example: ${path}`);
    const language = LANGUAGE[path.split(".").pop()!];
    return `\`\`\`${language}\n${code.trimEnd()}\n\`\`\``;
  });
}

document.getElementById("guide")!.innerHTML = marked.parse(withExamples(guide), {
  async: false,
});
