/**
 * Strict XML 1.0 well-formedness check for generated engine files (tests only):
 * one root element, matched tags, quoted and unique attributes, known
 * entities, no stray "<" or "&". Returns the element names it saw.
 */
export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
}

const NAME = /^[A-Za-z_:][A-Za-z0-9_.:-]*$/;
const ENTITY = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g;

function decode(s: string, where: string): string {
  if (/&/.test(s.replace(ENTITY, ""))) throw new Error(`Bad entity in ${where}: ${s.slice(0, 60)}`);
  return s.replace(ENTITY, (e) => ({ "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" })[e] ?? "?");
}

export function parseXml(src: string): XmlElement {
  let i = 0;
  if (src.startsWith("﻿")) i = 1;
  if (src.startsWith("<?xml", i)) {
    const end = src.indexOf("?>", i);
    if (end < 0) throw new Error("Unclosed XML declaration");
    i = end + 2;
  }
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  while (i < src.length) {
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i);
      if (end < 0) throw new Error("Unclosed comment");
      i = end + 3;
      continue;
    }
    if (src[i] === "<") {
      const end = src.indexOf(">", i);
      if (end < 0) throw new Error("Unclosed tag");
      const raw = src.slice(i + 1, end);
      i = end + 1;
      if (raw.startsWith("/")) {
        const name = raw.slice(1).trim();
        const open = stack.pop();
        if (!open || open.name !== name) throw new Error(`Mismatched </${name}> (open: ${open?.name ?? "none"})`);
        continue;
      }
      const selfClosing = raw.endsWith("/");
      const body = selfClosing ? raw.slice(0, -1) : raw;
      const m = /^([^\s/>]+)([\s\S]*)$/.exec(body);
      if (!m || !NAME.test(m[1]!)) throw new Error(`Bad element name: <${raw.slice(0, 40)}>`);
      const el: XmlElement = { name: m[1]!, attrs: {}, children: [], text: "" };
      let rest = m[2]!;
      const attr = /^\s+([^\s=]+)\s*=\s*"([^"<]*)"/;
      for (;;) {
        const a = attr.exec(rest);
        if (!a) break;
        if (!NAME.test(a[1]!)) throw new Error(`Bad attribute name ${a[1]}`);
        if (a[1]! in el.attrs) throw new Error(`Duplicate attribute ${a[1]} on <${el.name}>`);
        el.attrs[a[1]!] = decode(a[2]!, `${el.name}@${a[1]}`);
        rest = rest.slice(a[0].length);
      }
      if (rest.trim()) throw new Error(`Junk in <${el.name}>: ${rest.slice(0, 40)}`);
      if (stack.length) stack[stack.length - 1]!.children.push(el);
      else if (root) throw new Error("More than one root element");
      else root = el;
      if (!selfClosing) stack.push(el);
      continue;
    }
    const next = src.indexOf("<", i);
    const text = src.slice(i, next < 0 ? src.length : next);
    i = next < 0 ? src.length : next;
    if (!stack.length) {
      if (text.trim()) throw new Error(`Text outside the root: ${text.trim().slice(0, 40)}`);
      continue;
    }
    stack[stack.length - 1]!.text += decode(text, stack[stack.length - 1]!.name);
  }
  if (stack.length) throw new Error(`Unclosed <${stack[stack.length - 1]!.name}>`);
  if (!root) throw new Error("No root element");
  return root;
}

export function walk(el: XmlElement, fn: (e: XmlElement) => void) {
  fn(el);
  for (const c of el.children) walk(c, fn);
}
