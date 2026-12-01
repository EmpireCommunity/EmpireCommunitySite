// HTML read as a browser reads it: parse5 implements the HTML Standard's tree construction, so a check on this tree sees the
// page as built, never a hand-made reading of the text (a quote, a comment, a character reference or a nested tag that a regular
// expression reads differently; scripts/lib/donations-checks.ts tells the story of the two scanners that were bypassed that way).
// Shared by the checks of the built site (dist-checks.ts, donations-checks.ts). Pure: HTML text in, tree or text out.
import { parse, serialize } from 'parse5';
import type { DefaultTreeAdapterMap } from 'parse5';

export type Node = DefaultTreeAdapterMap['node'];
export type Element = DefaultTreeAdapterMap['element'];

export interface Item {
  element: Element;
  /** Lower-case tag name. */
  name: string;
  /** Attribute names lower-cased, values decoded; the first of a duplicate wins, as in a browser. */
  attrs: Map<string, string>;
}

export const isElement = (node: Node): node is Element => 'tagName' in node;

export function attrsOf(element: Element): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const attribute of element.attrs) {
    const name = attribute.name.toLowerCase();
    if (!attrs.has(name)) attrs.set(name, attribute.value);
  }
  return attrs;
}

export const childrenOf = (node: Node): Node[] => ('childNodes' in node ? node.childNodes : []);
export const contentOf = (node: Node): Node | undefined => (node as { content?: Node }).content;

/** Every element of a tree in document order, the content of `template` elements included. */
export function elementsOf(root: Node): Item[] {
  const items: Item[] = [];
  const visit = (node: Node): void => {
    if (isElement(node)) items.push({ element: node, name: node.tagName.toLowerCase(), attrs: attrsOf(node) });
    const content = contentOf(node);
    if (content !== undefined) visit(content);
    for (const child of childrenOf(node)) visit(child);
  };
  visit(root);
  return items;
}

/** The HTML inside an element, as the standard serializes it (character references re-encoded, comments kept). */
export const innerHtml = (element: Element): string => serialize(element);

export function textOf(node: Node): string {
  if (node.nodeName === '#text') return (node as { value: string }).value;
  const content = contentOf(node);
  return [...(content === undefined ? [] : [content]), ...childrenOf(node)].map(textOf).join('');
}

export interface ParsedReading {
  document: Node;
  /** The codes of the parse errors the standard names. */
  parseErrors: string[];
}

/** The two readings of a page: scripting on and off (what a `noscript` element means differs between them). */
export function parsedReadings(html: string): ParsedReading[] {
  return [true, false].map((scriptingEnabled) => {
    const parseErrors: string[] = [];
    const document = parse(html, { scriptingEnabled, onParseError: (error) => parseErrors.push(error.code) });
    return { document, parseErrors };
  });
}

/**
 * Everything a page publishes, as the browser decodes it: the text and comments of every node, and the names and decoded values
 * of every attribute, one per line. A character reference is already a character here (`chat&#x000002e;whatsapp.com` reads as the
 * host), and both readings count, so a finding in either is a finding.
 */
export function publishedText(html: string): string {
  const parts: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeName === '#text') parts.push((node as { value: string }).value);
    else if (node.nodeName === '#comment') parts.push((node as { data: string }).data);
    else if (isElement(node)) {
      parts.push(node.tagName);
      for (const attribute of node.attrs) parts.push(attribute.name, attribute.value);
    }
    const content = contentOf(node);
    if (content !== undefined) visit(content);
    for (const child of childrenOf(node)) visit(child);
  };
  for (const { document } of parsedReadings(html)) visit(document);
  return parts.join('\n');
}
