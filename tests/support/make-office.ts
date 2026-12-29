import { createCipheriv, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";

type Bytes = Uint8Array<ArrayBuffer>;

/** Files that only Microsoft Office can write: old formats, and real passwords ("p4ss-word"). They hold no personal data. */
export const officeSample = (name: "letter.doc" | "locked.doc" | "locked.docx" | "slides.ppt" | "wide.xls" | "locked.xls" | "structure.xls"): Bytes =>
  new Uint8Array(readFileSync(path.join(import.meta.dirname, "office", name)));

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

async function pack(parts: Record<string, string>, main: string, types: Record<string, string>): Promise<Bytes> {
  const zip = new JSZip();
  const overrides = Object.entries(types).map(([part, type]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`);
  zip.file(
    "[Content_Types].xml",
    `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`,
  );
  zip.file("_rels/.rels", links({ rId1: ["officeDocument", main] }));
  for (const [name, text] of Object.entries(parts)) zip.file(name, text);
  return (await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })) as Bytes;
}

const links = (list: Record<string, [type: string, target: string]>) =>
  `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${Object.entries(list)
    .map(([id, [type, target]]) => `<Relationship Id="${id}" Type="${RELS}/${type}" Target="${target}"/>`)
    .join("")}</Relationships>`;

/** Every text becomes a paragraph. With "ownPages", each one starts a new page. */
export function makeDocx(texts: string[], { font = "Calibri", ownPages = false, body }: { font?: string; ownPages?: boolean; body?: string } = {}) {
  const paragraphs = texts.map(
    (text) =>
      `<w:p>${ownPages ? "<w:pPr><w:pageBreakBefore/></w:pPr>" : ""}<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr><w:t>${text}</w:t></w:r></w:p>`,
  );
  return pack(
    { "word/document.xml": body ?? `${HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join("")}</w:body></w:document>` },
    "word/document.xml",
    { "word/document.xml": "wordprocessingml.document.main" },
  );
}

export function makePptx(slides: { text: string; hidden?: boolean }[]) {
  const spaces = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RELS}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  const tree = (inside: string) =>
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inside}</p:spTree></p:cSld>`;
  const box = (text: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Text"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="600000" y="600000"/><a:ext cx="6000000" cy="800000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="en" sz="2400"><a:latin typeface="Verdana" pitchFamily="34"/></a:rPr><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const map = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const colors = ["dk1", "lt1", "dk2", "lt2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"].map(
    (name, index) => `<a:${name}><a:srgbClr val="${index === 0 ? "000000" : index % 2 ? "FFFFFF" : "336699"}"/></a:${name}>`,
  );
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const fonts = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const parts: Record<string, string> = {
    "ppt/presentation.xml": `${HEAD}<p:presentation ${spaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId0"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": links({
      rId0: ["slideMaster", "slideMasters/slideMaster1.xml"],
      ...Object.fromEntries(slides.map((_, index) => [`rId${index + 1}`, ["slide", `slides/slide${index + 1}.xml`] as [string, string]])),
    }),
    "ppt/slideMasters/slideMaster1.xml": `${HEAD}<p:sldMaster ${spaces}>${tree("")}${map}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": links({ rId1: ["slideLayout", "../slideLayouts/slideLayout1.xml"], rId2: ["theme", "../theme/theme1.xml"] }),
    "ppt/slideLayouts/slideLayout1.xml": `${HEAD}<p:sldLayout ${spaces} type="blank">${tree("")}</p:sldLayout>`,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": links({ rId1: ["slideMaster", "../slideMasters/slideMaster1.xml"] }),
    "ppt/theme/theme1.xml": `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Test"><a:themeElements><a:clrScheme name="Test">${colors.join("")}</a:clrScheme><a:fontScheme name="Test"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme><a:fmtScheme name="Test"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
  };
  const types: Record<string, string> = {
    "ppt/presentation.xml": "presentationml.presentation.main",
    "ppt/slideMasters/slideMaster1.xml": "presentationml.slideMaster",
    "ppt/slideLayouts/slideLayout1.xml": "presentationml.slideLayout",
    "ppt/theme/theme1.xml": "theme",
  };
  slides.forEach(({ text, hidden }, index) => {
    const name = `ppt/slides/slide${index + 1}.xml`;
    parts[name] = `${HEAD}<p:sld ${spaces}${hidden ? ' show="0"' : ""}>${tree(box(text))}</p:sld>`;
    parts[`ppt/slides/_rels/slide${index + 1}.xml.rels`] = links({ rId1: ["slideLayout", "../slideLayouts/slideLayout1.xml"] });
    types[name] = "presentationml.slide";
  });
  return pack(parts, "ppt/presentation.xml", types);
}

const SHEETS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const letterOf = (column: number): string => (column > 26 ? letterOf(Math.floor((column - 1) / 26)) : "") + String.fromCharCode(65 + ((column - 1) % 26));

/** One workbook with a sheet for each number of columns. The first cell holds a date in the short format of the region. */
export function makeXlsx(sheets: { columns: number; rows: number }[]) {
  const parts: Record<string, string> = {
    "xl/workbook.xml": `${HEAD}<workbook ${SHEETS} xmlns:r="${RELS}"><sheets>${sheets.map((_, index) => `<sheet name="Sheet ${index + 1}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": links({
      ...Object.fromEntries(sheets.map((_, index) => [`rId${index + 1}`, ["worksheet", `worksheets/sheet${index + 1}.xml`] as [string, string]])),
      styles: ["styles", "styles.xml"],
    }),
    "xl/styles.xml": `${HEAD}<styleSheet ${SHEETS}><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  };
  const types: Record<string, string> = { "xl/workbook.xml": "spreadsheetml.sheet.main", "xl/styles.xml": "spreadsheetml.styles" };
  sheets.forEach(({ columns, rows }, index) => {
    const lines = Array.from({ length: rows }, (_, row) => {
      const cells = Array.from({ length: columns }, (_, column) =>
        row + column === 0 ? '<c r="A1" s="1"><v>46387</v></c>' : `<c r="${letterOf(column + 1)}${row + 1}"><v>${1000 * (row + 1) + column}</v></c>`,
      );
      return `<row r="${row + 1}">${cells.join("")}</row>`;
    });
    parts[`xl/worksheets/sheet${index + 1}.xml`] = `${HEAD}<worksheet ${SHEETS}><cols><col min="1" max="1" width="14" customWidth="1"/></cols><sheetData>${lines.join("")}</sheetData></worksheet>`;
    types[`xl/worksheets/sheet${index + 1}.xml`] = "spreadsheetml.worksheet";
  });
  return pack(parts, "xl/workbook.xml", types);
}

const sha1 = (...parts: Uint8Array[]) => createHash("sha1").update(Buffer.concat(parts)).digest();
const u32 = (...values: number[]) => Buffer.concat(values.map((value) => Buffer.from(Uint32Array.of(value).buffer)));

/** Locks a file the way Office 2007 did. Newer Office versions use another way, which officeSample("locked.docx") covers. */
export function lockLikeOffice2007(bytes: Uint8Array, password: string): Bytes {
  const salt = Buffer.alloc(16, 7);
  let hash = sha1(salt, Buffer.from(password, "utf16le"));
  for (let time = 0; time < 50_000; time++) hash = sha1(u32(time), hash);
  hash = sha1(hash, u32(0));
  const mixed = Buffer.alloc(64, 0x36);
  hash.forEach((value, at) => (mixed[at]! ^= value));
  const key = sha1(mixed).subarray(0, 16);
  const encrypt = (data: Buffer) => {
    const cipher = createCipheriv("aes-128-ecb", key, null).setAutoPadding(false);
    return Buffer.concat([cipher.update(data), cipher.final()]);
  };
  const verifier = Buffer.alloc(16, 9);
  const name = Buffer.from("Microsoft Enhanced RSA and AES Cryptographic Provider\0", "utf16le");
  const header = Buffer.concat([u32(0x24, 0, 0x660e, 0x8004, 128, 0x18, 0, 0), name]);
  const info = Buffer.concat([Buffer.of(3, 0, 2, 0), u32(0x24, header.length), header, u32(16), salt, encrypt(verifier), u32(20), encrypt(Buffer.concat([sha1(verifier), Buffer.alloc(12)]))]);
  const padded = Buffer.concat([bytes, Buffer.alloc((16 - (bytes.length % 16)) % 16)]);
  return makeCompound({ EncryptionInfo: info, EncryptedPackage: Buffer.concat([u32(bytes.length, 0), encrypt(padded)]) });
}

/** The simplest file system Office can put in a file: large blocks only, and one table. */
export function makeCompound(streams: Record<string, Uint8Array>): Bytes {
  const SIZE = 512;
  const END = 0xfffffffe;
  const FREE = 0xffffffff;
  const blocks: Buffer[] = [];
  const table: number[] = [];
  const add = (data: Uint8Array) => {
    const first = blocks.length;
    for (let at = 0; at < data.length; at += SIZE) {
      const block = Buffer.alloc(SIZE);
      block.set(data.subarray(at, at + SIZE));
      blocks.push(block);
      table.push(at + SIZE < data.length ? blocks.length : END);
    }
    return data.length > 0 ? first : END;
  };
  const names = Object.keys(streams);
  const entry = (name: string, type: number, right: number, child: number, first: number, size: number) => {
    const bytes = Buffer.alloc(128);
    bytes.write(name, "utf16le");
    bytes.writeUInt16LE(name ? 2 * name.length + 2 : 0, 64);
    bytes.set([type, 1], 66);
    [FREE, right, child].forEach((value, index) => bytes.writeUInt32LE(value >>> 0, 68 + 4 * index));
    bytes.writeUInt32LE(first, 116);
    bytes.writeUInt32LE(size, 120);
    return bytes;
  };
  const entries = names.map((name, index) => entry(name, 2, index + 1 < names.length ? index + 2 : FREE, FREE, add(streams[name]!), streams[name]!.length));
  const list = add(Buffer.concat([entry("Root Entry", 5, FREE, names.length > 0 ? 1 : FREE, END, 0), ...entries]));
  const tableBlocks = Math.ceil((table.length + 8) / 127);
  const firstTable = blocks.length;
  const all = [...table, ...Array<number>(tableBlocks).fill(0xfffffffd)];
  while (all.length < tableBlocks * 128) all.push(FREE);
  add(u32(...all));
  const header = Buffer.alloc(SIZE, 0xff);
  header.fill(0, 0, 76);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(tableBlocks, 44);
  header.writeUInt32LE(list, 48);
  header.writeUInt32LE(END, 60);
  header.writeUInt32LE(END, 68);
  for (let index = 0; index < tableBlocks; index++) header.writeUInt32LE(firstTable + index, 76 + 4 * index);
  return new Uint8Array(Buffer.concat([header, ...blocks]));
}
