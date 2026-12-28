import type { PDFDocument, PDFObject } from "mupdf";

/*
 * After pages are taken out, other parts of the file still talk about them:
 * bookmarks, links and the reading tags for screen readers. Those parts would
 * lead nowhere, and tags can even hold words from the missing pages.
 */

/** One part of the reading tags, with the pages it appears on. */
interface TagNode {
  pages: Set<number>;
  kids: TagNode[];
}

const isElement = (tag: PDFObject) => tag.isDictionary() && !tag.get("S").isNull();
const kidsOf = (tag: PDFObject): PDFObject[] => {
  const kids = tag.get("K");
  if (kids.isArray()) return Array.from({ length: kids.length }, (_, index) => kids.get(index));
  return kids.isNull() ? [] : [kids];
};

/** Reads the tags of the original once, so that many new files can be made from it. */
export function readTags(source: PDFDocument): TagNode | undefined {
  const root = source.getTrailer().get("Root", "StructTreeRoot");
  if (!root.isDictionary()) return undefined;
  const pageAt = new Map<number, number>();
  for (let index = 0; index < source.countPages(); index++) pageAt.set(source.findPage(index).asIndirect(), index);
  const seen = new Set<number>();

  const read = (tag: PDFObject, outerPage: number | undefined): TagNode => {
    const own = tag.isDictionary() ? tag.get("Pg") : undefined;
    const page = own && !own.isNull() ? pageAt.get(own.asIndirect()) : outerPage;
    const id = tag.isIndirect() ? tag.asIndirect() : 0;
    const again = id > 0 && seen.has(id);
    seen.add(id);
    const element = !again && (isElement(tag) || tag.asIndirect() === root.asIndirect());
    const kids = element ? kidsOf(tag).map((kid) => read(kid, page)) : [];
    const pages = new Set(kids.flatMap((kid) => [...kid.pages]));
    if (kids.length === 0 && page !== undefined) pages.add(page);
    return { pages, kids };
  };
  return read(root, undefined);
}

function forgetTags(result: PDFDocument, tags: TagNode, kept: Set<number>) {
  const root = result.getTrailer().get("Root", "StructTreeRoot");
  const surviving = new Set<number>();
  const stays = (node: TagNode) => {
    for (const page of node.pages) if (kept.has(page)) return true;
    return false;
  };
  const prune = (tag: PDFObject, node: TagNode) => {
    if (tag.isIndirect()) surviving.add(tag.asIndirect());
    if (node.kids.length === 0) return;
    const kids = kidsOf(tag);
    const left = result.newArray();
    node.kids.forEach((kid, index) => {
      const object = kids[index];
      if (!object || !stays(kid)) return;
      prune(object, kid);
      left.push(object);
    });
    tag.put("K", left);
  };
  prune(root, tags);

  // The list that leads from a page back to its tags.
  const pageKeys = new Set<number>();
  for (let index = 0; index < result.countPages(); index++) {
    const key = result.findPage(index).get("StructParents");
    if (key.isNumber()) pageKeys.add(key.asNumber());
  }
  const numbers = result.newArray();
  const collect = (node: PDFObject, depth: number) => {
    const entries = node.get("Nums");
    for (let index = 0; index + 1 < entries.length; index += 2) {
      const key = entries.get(index).asNumber();
      const value = entries.get(index + 1);
      if (value.isArray() ? !pageKeys.has(key) : !surviving.has(value.asIndirect())) continue;
      numbers.push(key);
      numbers.push(value);
    }
    const branches = node.get("Kids");
    if (depth < 32) for (let index = 0; index < branches.length; index++) collect(branches.get(index), depth + 1);
  };
  const parents = root.get("ParentTree");
  if (parents.isDictionary()) {
    collect(parents, 0);
    const flat = result.newDictionary();
    flat.put("Nums", numbers);
    root.put("ParentTree", flat);
  }
  root.delete("IDTree");
}

/** Lists the named places in a file, and drops the ones on missing pages. */
function forgetNames(result: PDFDocument): (target: PDFObject) => boolean {
  const root = result.getTrailer().get("Root");
  /** True when an address inside this file has lost its page. qpdf leaves "nothing" in the page's place. */
  const lost = (target: PDFObject): boolean => {
    const place = target.isDictionary() ? target.get("D") : target;
    if (!place.isArray()) return false;
    const page = place.get(0);
    return !page.isNumber() && !page.isDictionary();
  };
  const gone = new Set<string>();

  const tree = root.get("Names", "Dests");
  if (tree.isDictionary()) {
    const names = result.newArray();
    const collect = (node: PDFObject, depth: number) => {
      const entries = node.get("Names");
      for (let index = 0; index + 1 < entries.length; index += 2) {
        const name = entries.get(index);
        const target = entries.get(index + 1);
        if (lost(target)) gone.add(name.asString());
        else {
          names.push(name);
          names.push(target);
        }
      }
      const branches = node.get("Kids");
      if (depth < 32) for (let index = 0; index < branches.length; index++) collect(branches.get(index), depth + 1);
    };
    collect(tree, 0);
    const flat = result.newDictionary();
    flat.put("Names", names);
    root.get("Names").put("Dests", flat);
  }

  const old = root.get("Dests");
  if (old.isDictionary()) {
    const lostKeys: string[] = [];
    old.forEach((target, key) => {
      if (lost(target)) lostKeys.push(String(key));
    });
    for (const key of lostKeys) {
      old.delete(key);
      gone.add(key);
    }
  }

  return (target) => (target.isString() ? gone.has(target.asString()) : target.isName() ? gone.has(target.asName()) : lost(target));
}

/** Drops bookmarks to missing pages. One that holds other bookmarks stays, as a heading. */
function forgetBookmarks(result: PDFDocument, leadsNowhere: (item: PDFObject) => boolean) {
  const root = result.getTrailer().get("Root");
  const outlines = root.get("Outlines");
  if (!outlines.isDictionary()) return;
  const seen = new Set<number>();

  /** Returns how many bookmarks are visible below this one. */
  const prune = (parent: PDFObject): number => {
    const left: PDFObject[] = [];
    let visible = 0;
    for (let item = parent.get("First"); item.isDictionary() && !seen.has(item.asIndirect()); item = item.get("Next")) {
      seen.add(item.asIndirect());
      const open = item.get("Count").asNumber() > 0;
      const inside = prune(item);
      if (leadsNowhere(item)) {
        if (inside === 0) continue;
        item.delete("Dest");
        item.delete("A");
      }
      if (inside > 0) item.put("Count", open ? inside : -inside);
      left.push(item);
      visible += 1 + (open ? inside : 0);
    }
    left.forEach((item, index) => {
      const before = left[index - 1];
      const after = left[index + 1];
      if (before) item.put("Prev", before);
      else item.delete("Prev");
      if (after) item.put("Next", after);
      else item.delete("Next");
    });
    const first = left[0];
    const last = left.at(-1);
    if (first && last) {
      parent.put("First", first);
      parent.put("Last", last);
    } else for (const key of ["First", "Last", "Count"]) parent.delete(key);
    return visible;
  };

  const visible = prune(outlines);
  if (visible > 0) outlines.put("Count", visible);
  else root.delete("Outlines");
}

function forgetLinks(result: PDFDocument, leadsNowhere: (item: PDFObject) => boolean) {
  for (let index = 0; index < result.countPages(); index++) {
    const page = result.findPage(index);
    const notes = page.get("Annots");
    if (!notes.isArray()) continue;
    const left = result.newArray();
    for (let number = 0; number < notes.length; number++) {
      const note = notes.get(number);
      if (note.get("Subtype").asName() !== "Link" || !leadsNowhere(note)) left.push(note);
    }
    if (left.length < notes.length) page.put("Annots", left);
  }
}

/** Removes everything that still points to pages which are no longer in the file. */
export function forgetMissingPages(result: PDFDocument, tags: TagNode | undefined, kept: Set<number>) {
  const lostTarget = forgetNames(result);
  const leadsNowhere = (item: PDFObject) => {
    const action = item.get("A");
    if (!item.get("Dest").isNull()) return lostTarget(item.get("Dest"));
    return action.isDictionary() && action.get("S").asName() === "GoTo" && lostTarget(action.get("D"));
  };
  forgetBookmarks(result, leadsNowhere);
  forgetLinks(result, leadsNowhere);

  const root = result.getTrailer().get("Root");
  const opening = root.get("OpenAction");
  if (opening.isArray() ? lostTarget(opening) : opening.isDictionary() && lostTarget(opening.get("D"))) root.delete("OpenAction");

  if (!tags) return;
  try {
    forgetTags(result, tags, kept);
  } catch {
    // Better no tags than tags with words from the pages that were taken out.
    root.delete("StructTreeRoot");
    root.delete("MarkInfo");
  }
}
