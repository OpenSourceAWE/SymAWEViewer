import { marked } from "marked";

/** `markdown` as HTML, each heading given its text, lower case with dashes between words, as its id. */
export function renderMarkdown(markdown: string): string {
  return marked
    .parse(markdown, { async: false })
    .replace(/<h(\d)>(.*?)<\/h\1>/g, (_, level: string, title: string) => {
      const id = title
        .replace(/<[^>]*>|&[^;]*;/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      return `<h${level} id="${id}">${title}</h${level}>`;
    });
}
