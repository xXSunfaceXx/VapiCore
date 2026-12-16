const MAX_NOTE_LENGTH = 100_000;
const MAX_OUTPUT_DEPTH = 64;
const MAX_VISITED_NODES = 100_000;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

const formattingTags = new Set([
  "p",
  "div",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "strike",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "small",
  "big",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "span",
  "font"
]);
const discardedTags = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "svg",
  "math",
  "template",
  "link",
  "meta",
  "base",
  "noscript",
  "noembed",
  "noframes",
  "img",
  "picture",
  "source",
  "video",
  "audio",
  "track",
  "canvas",
  "form",
  "input",
  "textarea",
  "button",
  "select",
  "option",
  "optgroup",
  "datalist",
  "output"
]);
const recognizedTags = new Set([
  ...formattingTags,
  ...discardedTags,
  "a",
  "abbr",
  "address",
  "article",
  "aside",
  "bdi",
  "bdo",
  "body",
  "caption",
  "center",
  "cite",
  "col",
  "colgroup",
  "dd",
  "del",
  "details",
  "dfn",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "head",
  "header",
  "hr",
  "html",
  "ins",
  "kbd",
  "label",
  "legend",
  "main",
  "mark",
  "nav",
  "q",
  "rp",
  "rt",
  "ruby",
  "section",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "tt",
  "var",
  "wbr"
]);
const hasHtml = (value: string) => {
  for (const match of value.matchAll(/<\/?([a-z][a-z0-9-]*)(?=[\t\n\f\r />])[^<>]*>/gi)) {
    if (recognizedTags.has(match[1]!.toLowerCase())) return true;
  }
  return false;
};

type NoteSize = "small" | "normal" | "large";
const noteSize = (element: Element): NoteSize | undefined => {
  if (element.localName === "small") return "small";
  if (element.localName === "big") return "large";
  if (element.localName === "font") {
    const size = element.getAttribute("size")?.trim();
    return size === "2" ? "small" : size === "3" ? "normal" : size === "5" ? "large" : undefined;
  }
  if (element.localName === "span") {
    const size = element.getAttribute("data-note-size");
    if (size === "small" || size === "normal" || size === "large") return size;
  }
  return undefined;
};

const tagName = (name: string) => {
  if (name === "b") return "strong";
  if (name === "i") return "em";
  if (name === "strike") return "s";
  if (name === "font" || name === "small" || name === "big") return "span";
  return name;
};

/** Build fresh passive note nodes. Parsed source nodes never enter the live document. */
export function noteFragment(value: string, doc: Document = document): DocumentFragment {
  if (value.length > MAX_NOTE_LENGTH) throw new RangeError("Note exceeds the supported length");
  const result = doc.createDocumentFragment();
  if (!value) return result;
  if (!hasHtml(value)) {
    const paragraph = doc.createElement("div");
    const lines = value.split(/\r\n?|\n/);
    for (const [index, line] of lines.entries()) {
      if (index) paragraph.append(doc.createElement("br"));
      paragraph.append(doc.createTextNode(line));
    }
    result.append(paragraph);
    return result;
  }

  // Template contents belong to a separate inert document, without a browsing context.
  // Never insert the template or adopt/clone any of its untrusted content.
  const template = doc.createElement("template");
  template.innerHTML = value;
  type Entry = { source: Node; parent: DocumentFragment | HTMLElement; depth: number };
  const pending: Entry[] = [];
  const enqueue = (source: Node, parent: Entry["parent"], depth: number) => {
    for (let child = source.lastChild; child; child = child.previousSibling) {
      pending.push({ source: child, parent, depth });
    }
  };
  enqueue(template.content, result, 0);
  let visited = 0;
  while (pending.length) {
    if (++visited > MAX_VISITED_NODES) throw new RangeError("Note exceeds the supported complexity");
    const { source, parent, depth } = pending.pop()!;
    if (source.nodeType === 3) {
      parent.append(doc.createTextNode(source.nodeValue ?? ""));
      continue;
    }
    if (source.nodeType !== 1) continue;
    const element = source as Element;
    const name = element.localName;
    if (element.namespaceURI !== HTML_NAMESPACE || discardedTags.has(name)) continue;
    if (!formattingTags.has(name) || depth >= MAX_OUTPUT_DEPTH) {
      // Flatten excess nesting iteratively, still rejecting every active descendant.
      enqueue(source, parent, depth);
      continue;
    }
    const clean = doc.createElement(tagName(name));
    const size = noteSize(element);
    if (size) clean.setAttribute("data-note-size", size);
    parent.append(clean);
    enqueue(source, clean, depth + 1);
  }

  // Keep serialized text/entity-only results unambiguous when opened again.
  if (result.childNodes.length && !result.childElementCount) {
    const paragraph = doc.createElement("div");
    while (result.firstChild) paragraph.append(result.firstChild);
    result.append(paragraph);
  }
  return result;
}

export function noteHtml(value: string, doc: Document = document): string {
  const holder = doc.createElement("div");
  holder.append(noteFragment(value, doc));
  return holder.innerHTML;
}
