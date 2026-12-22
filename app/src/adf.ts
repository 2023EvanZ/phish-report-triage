// Jira returns rich-text fields as Atlassian Document Format (ADF). The triage core reads
// plain text, so this flattens ADF and writes links as Markdown "[text](href)", which the
// core's link extractor reads exactly, keeping the visible text next to the real target.

interface AdfNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
}

const BLOCKS = new Set(["paragraph", "heading", "blockquote", "listItem", "codeBlock", "tableRow", "panel", "rule"]);

const linkHref = (n: AdfNode): unknown => (n.type === "text" ? n.marks?.find((m) => m.type === "link")?.attrs?.href : undefined);

/** Bold or colour inside a link splits it into several text nodes; join them so its whole label is read. */
function joinLinkText(nodes: AdfNode[]): AdfNode[] {
  const out: AdfNode[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    const href = linkHref(n);
    if (prev && typeof href === "string" && linkHref(prev) === href) out[out.length - 1] = { ...prev, text: `${prev.text ?? ""}${n.text ?? ""}` };
    else out.push(n);
  }
  return out;
}

function walk(node: AdfNode, out: string[]): void {
  if (node.type === "text" && typeof node.text === "string") {
    const link = node.marks?.find((m) => m.type === "link");
    const href = typeof link?.attrs?.href === "string" ? link.attrs.href : null;
    // Jira's editor turns 'From: "Name" <a@b.example>' into a mailto link and drops the angle
    // brackets. Put them back, or the sender can't be read and no sender check runs.
    const mail = href?.match(/^mailto:([^?\s]+@[^?\s]+)/i)?.[1];
    if (mail) {
      const label = node.text.trim().replace(/^<|>$/g, "");
      out.push(label.toLowerCase() === mail.toLowerCase() ? `<${mail}>` : `${node.text} <${mail}>`);
      return;
    }
    out.push(href && href !== node.text ? `[${node.text.replace(/[[\]]/g, "")}](${href})` : node.text);
    return;
  }
  if (node.type === "hardBreak") {
    out.push("\n");
    return;
  }
  if (node.type === "inlineCard" || node.type === "blockCard" || node.type === "embedCard") {
    const url = node.attrs?.url;
    if (typeof url === "string") out.push(` ${url} `);
    return;
  }
  if (node.type === "mention" && typeof node.attrs?.text === "string") {
    out.push(node.attrs.text);
    return;
  }
  // Mail clients paste headers as a table: "From:" in one cell, the address in the next. Keep
  // them on one line, or the sender can't be read. Other tables keep their own line breaks.
  if (node.type === "tableRow" && (node.content?.length ?? 0) >= 2) {
    const cells = (node.content ?? []).map((cell) => {
      const inner: string[] = [];
      walk(cell, inner);
      return inner.join("").trim();
    });
    if (/^[^\n:]{1,40}:$/.test(cells[0])) {
      out.push(`${cells.join(" ").replace(/\n+/g, " ")}\n`);
      return;
    }
  }
  for (const child of joinLinkText(node.content ?? [])) walk(child, out);
  if (BLOCKS.has(node.type)) out.push("\n");
}

/** Plain text from an ADF document, a plain string (older APIs), or nothing. */
export function adfToText(doc: unknown): string {
  if (typeof doc === "string") return doc;
  if (!doc || typeof doc !== "object") return "";
  const out: string[] = [];
  walk(doc as AdfNode, out);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim();
}
