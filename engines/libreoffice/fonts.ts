import type { FontLook, FontsUsed } from "../office/fonts-used";

/** Our own extra fonts, copied by scripts/copy-engines.mjs, and the weights each one has. */
const extraFonts: Record<string, { file: string; weights: string[] }> = {
  Gelasio: { file: "Gelasio", weights: ["400Regular", "700Bold"] },
  Lato: { file: "Lato", weights: ["300Light", "400Regular", "700Bold", "900Black"] },
  Montserrat: { file: "Montserrat", weights: ["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold", "900Black"] },
  "Open Sans": { file: "OpenSans", weights: ["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"] },
  Poppins: { file: "Poppins", weights: ["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold", "900Black"] },
  Roboto: { file: "Roboto", weights: ["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold", "900Black"] },
};

const builtIn = [
  "Alef", "Amiri", "Caladea", "Carlito", "David Libre", "DejaVu Sans", "DejaVu Sans Condensed", "DejaVu Sans Mono", "DejaVu Serif",
  "DejaVu Serif Condensed", "Gentium Basic", "Gentium Book Basic", "Liberation Mono", "Liberation Sans", "Liberation Sans Narrow",
  "Liberation Serif", "Linux Biolinum G", "Linux Libertine G", "Linux Libertine Display G", "Noto Kufi Arabic", "Noto Naskh Arabic",
  "Noto Sans", "Noto Sans Arabic", "Noto Sans Hebrew", "Noto Serif", "OpenSymbol", "Reem Kufi", "Rubik", "Scheherazade",
  // LibreOffice draws the signs of these with OpenSymbol.
  "Symbol", "Wingdings", "Wingdings 2", "Wingdings 3", "Webdings",
];

/** "Open Sans Semi Bold" and "OpenSans-SemiBold" are the same font. */
export const keyOf = (name: string) => name.toLowerCase().replace(/[\s_-]/g, "");

/** The files behind each name the app has. A weight such as "Lato Black" is a family of its own to Office. */
const ownFonts = new Map<string, { name: string; files: string[] }>(builtIn.map((name) => [keyOf(name), { name, files: [] }]));
for (const [family, { file, weights }] of Object.entries(extraFonts)) {
  const filesOf = (weight: string) => [`${file}_${weight}.ttf`, `${file}_${weight}_Italic.ttf`];
  ownFonts.set(keyOf(family), { name: family, files: [...filesOf("400Regular"), ...filesOf("700Bold")] });
  for (const weight of weights) {
    const words = weight.slice(3);
    if (words !== "Regular" && words !== "Bold") ownFonts.set(keyOf(family + words), { name: `${family} ${words}`, files: filesOf(weight) });
  }
}

/** Which of the extra font files a document needs. The others are not even loaded. */
export const extraFilesFor = (names: string[]) => [...new Set(names.flatMap((name) => ownFonts.get(keyOf(name))?.files ?? []))];

/** Made to be as wide as the original, or nearly so. Lines and pages break in the same places, so nobody needs to be told. */
const twins: Record<string, string> = {
  arial: "Liberation Sans",
  "arial narrow": "Liberation Sans Narrow",
  helvetica: "Liberation Sans",
  "times new roman": "Liberation Serif",
  times: "Liberation Serif",
  "courier new": "Liberation Mono",
  courier: "Liberation Mono",
  calibri: "Carlito",
  "calibri light": "Carlito",
  cambria: "Caladea",
  georgia: "Gelasio",
};

/** The closest free font, chosen by comparing the width of the same sentence in both. */
const lookAlikes: Record<string, string> = {
  aptos: "Open Sans",
  "aptos display": "Carlito",
  "aptos narrow": "Carlito",
  "aptos serif": "Gelasio",
  "aptos mono": "Liberation Mono",
  "arial black": "Montserrat Black",
  "arial unicode ms": "Liberation Sans",
  bahnschrift: "Roboto",
  "book antiqua": "Gelasio",
  "bookman old style": "Noto Serif",
  "cambria math": "Caladea",
  candara: "Carlito",
  "century gothic": "Poppins",
  "century schoolbook": "DejaVu Serif Condensed",
  "comic sans ms": "Open Sans",
  consolas: "Liberation Mono",
  constantia: "Gentium Book Basic",
  corbel: "Carlito",
  "franklin gothic": "Liberation Sans",
  "franklin gothic book": "Liberation Sans",
  "franklin gothic medium": "Liberation Sans",
  garamond: "Liberation Serif",
  "gill sans mt": "Carlito",
  "helvetica neue": "Liberation Sans",
  impact: "Carlito",
  inter: "Roboto",
  "lucida console": "DejaVu Sans Mono",
  "lucida sans unicode": "DejaVu Sans",
  "microsoft sans serif": "Liberation Sans",
  "palatino linotype": "Gelasio",
  palatino: "Gelasio",
  rockwell: "DejaVu Serif Condensed",
  "segoe ui": "Roboto",
  "segoe ui black": "Open Sans",
  "segoe ui light": "Carlito",
  "segoe ui semibold": "Lato",
  "segoe ui semilight": "Carlito",
  "source sans pro": "Carlito",
  "source sans 3": "Carlito",
  tahoma: "Liberation Sans",
  "trebuchet ms": "Lato",
  "tw cen mt": "Carlito",
  verdana: "DejaVu Sans",
};

const forLook: Record<FontLook, string> = { serif: "Liberation Serif", sans: "Liberation Sans", mono: "Liberation Mono" };
const looksByName: [RegExp, FontLook][] = [
  [/mono|code|courier|console|typewriter/i, "mono"],
  [/sans|gothic|grotesk|grotesque/i, "sans"],
  [/serif|slab|roman|times|garamond|baskerville|bodoni|didot|antiqua|bookman|caslon|minion|playfair|merriweather|lora|mincho|song|ming/i, "serif"],
];

/** At the end of a name, these say how thick the letters are. */
const weightWords = /[\s-]*(thin|hairline|(extra|ultra|semi|demi)?[\s-]?(light|bold)|regular|book|medium|black|heavy)$/i;
const thick = /(bold|black|heavy|^impact)$/i;

export interface StandIn {
  /** The font the file asks for. */
  wanted: string;
  used: string;
  /** The name asks for thick letters, but the stand-in only has them as its bold style. */
  bold: boolean;
  /** True when the difference cannot be seen, or hardly. */
  twin: boolean;
}

function standInFor(wanted: string, look: FontLook | "unknown"): StandIn | undefined {
  const own = ownFonts.get(keyOf(wanted));
  if (own) return own.name.toLowerCase() === wanted.toLowerCase() ? undefined : { wanted, used: own.name, bold: false, twin: true };
  const name = wanted.toLowerCase();
  if (twins[name]) return { wanted, used: twins[name], bold: false, twin: true };
  const base = name.replace(weightWords, "");
  const used = lookAlikes[name] ?? ownFonts.get(keyOf(base))?.name ?? twins[base] ?? lookAlikes[base];
  // "Arial Black" gets a font that is thick by itself.
  const bold = thick.test(name) && !(used && thick.test(used));
  if (used) return { wanted, used, bold, twin: false };
  const guess = look !== "unknown" ? look : (looksByName.find(([words]) => words.test(name))?.[1] ?? "sans");
  return { wanted, used: forLook[guess], bold, twin: false };
}

/** Chooses a font for each one that neither the app nor the user's computer provides. */
export function standInsFor(used: FontsUsed, lent: string[] = []): StandIn[] {
  const available = new Set(lent.map((name) => name.toLowerCase()));
  return Object.entries(used).flatMap(([wanted, look]) => (available.has(wanted.toLowerCase()) ? [] : (standInFor(wanted, look) ?? [])));
}

/** Letters that none of the app's fonts has: Chinese, Japanese, Korean, Thai, Khmer, Burmese, and Indian scripts other than Hindi's. */
const undrawable = /[\u0980-\u0e7f\u1000-\u109f\u1100-\u11ff\u1780-\u17ff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

/** The family behind a font name inside a PDF: "BAAAAA+OpenSans-Bold" becomes "opensans". */
export const familyInPdf = (name: string) => keyOf(name.replace(/^[A-Z]{6}\+/, "").split(/[-,]/, 1)[0]!);

/** True when LibreOffice drew an empty box, because it had to use one of the app's own fonts for this letter. */
export const isEmptyBox = (letter: number, fontName: () => string) =>
  letter > 0 && undrawable.test(String.fromCodePoint(letter)) && ownFonts.has(familyInPdf(fontName()));

const forXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The same choices in the language of fontconfig, the part of LibreOffice that looks for fonts. Without them, most fonts become a serif font. */
export const fontRules = (standIns: StandIn[]) =>
  `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd"><fontconfig>${standIns
    .map(
      ({ wanted, used, bold }) =>
        `<match target="pattern"><test name="family" qual="any"><string>${forXml(wanted)}</string></test>` +
        `<edit name="family" mode="assign" binding="same"><string>${used}</string></edit>` +
        `${bold ? '<edit name="weight" mode="assign" binding="same"><const>bold</const></edit>' : ""}</match>`,
    )
    .join("")}</fontconfig>`;
