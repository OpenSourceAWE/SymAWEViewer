import { marked } from "marked";

/** `markdown` as HTML, each heading given its title, lower case and dashed, as its id. */
export function renderMarkdown(markdown: string): string {
  return marked
    .parse(markdown, { async: false })
    .replace(/<h(\d)>(.*?)<\/h\1>/g, (_, level: string, title: string) => {
      const id = title.toLowerCase().replaceAll(" ", "-");
      return `<h${level} id="${id}">${title}</h${level}>`;
    });
}
