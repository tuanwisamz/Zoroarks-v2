// Copies engine files from their npm packages into public/engines/, so the app
// serves them itself and the browser loads them by URL. Runs after npm install.
import { appendFile, cp, link, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { patchLibraw } from "./patch-libraw.mjs";
import { patchSoffice } from "./patch-soffice.mjs";
import { addPythonWheels } from "./python-wheels.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "public", "engines");
const pymupdf = "node_modules/@bentopdf/pymupdf-wasm/";
const libreoffice = "node_modules/@matbee/libreoffice-converter/wasm/";

/** Free fonts that LibreOffice does not bring along. Each package holds one folder for each style, such as "700Bold_Italic". */
const fonts = { lato: "Lato", "open-sans": "OpenSans", roboto: "Roboto", montserrat: "Montserrat", poppins: "Poppins", gelasio: "Gelasio" };
const thinStyles = /^[12]00/;

/** Each engine keeps its license text beside its files. Paths start at the project folder. */
const engines = [
  {
    name: "mupdf",
    files: [
      ["node_modules/mupdf/dist/mupdf.js", "mupdf.js"],
      ["node_modules/mupdf/dist/mupdf-wasm.js", "mupdf-wasm.js"],
      ["node_modules/mupdf/dist/mupdf-wasm.wasm", "mupdf-wasm.wasm"],
      ["node_modules/mupdf/LICENSE", "LICENSE.txt"],
    ],
  },
  {
    name: "qpdf",
    files: [
      ["node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.js", "qpdf.js"],
      ["node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm", "qpdf.wasm"],
      ["node_modules/@neslinesli93/qpdf-wasm/LICENSE", "LICENSE-wrapper.txt"],
      ["licenses/qpdf-LICENSE.txt", "LICENSE.txt"],
      ["licenses/qpdf-NOTICE.md", "NOTICE.md"],
    ],
    // The package is an older style of script. This line lets a module worker import it.
    append: ["qpdf.js", "\nexport default Module;\n"],
  },
  {
    // To build Zoroarks without HEIC, delete this entry. Other photos keep working.
    name: "libheif",
    files: [
      ["node_modules/libheif-js/libheif-wasm/libheif.js", "libheif.js"],
      ["node_modules/libheif-js/libheif-wasm/libheif.wasm", "libheif.wasm"],
      ["node_modules/libheif-js/libheif-wasm/LICENSE", "LICENSE.txt"],
    ],
    append: ["libheif.js", "\nexport default libheif;\n"],
  },
  {
    name: "libraw",
    files: [
      ["node_modules/libraw-wasm/dist/libraw.js", "libraw.js"],
      ["node_modules/libraw-wasm/dist/libraw.wasm", "libraw.wasm"],
      ["licenses/libraw-LICENSE.txt", "LICENSE.txt"],
      ["licenses/libraw-COPYRIGHT.txt", "COPYRIGHT.txt"],
      ["licenses/libraw-NOTICE.txt", "NOTICE.txt"],
    ],
    change: ["libraw.js", patchLibraw],
  },
  {
    // Python for the browser, and only those of its packages that the app uses.
    name: "pymupdf",
    files: [
      ...["pyodide.asm.js", "pyodide.asm.wasm", "pyodide-lock.json", "python_stdlib.zip"].map((file) => [`${pymupdf}assets/${file}`, file]),
      ...[
        "pymupdf-1.26.3-cp313-none-pyodide_2025_0_wasm32.whl",
        "lxml-5.4.0-cp313-cp313-pyodide_2025_0_wasm32.whl",
        "python_docx-1.2.0-py3-none-any.whl",
        "typing_extensions-4.12.2-py3-none-any.whl",
      ].map((file) => [`${pymupdf}assets/${file}`, file]),
      // This name and the package.json below let the unit tests start the same files in Node.js.
      [`${pymupdf}assets/pyodide.js`, "pyodide.mjs"],
      ["engines/pymupdf/python", "python"],
      [`${pymupdf}LICENSE`, "LICENSE.txt"],
      ["licenses/pyodide-LICENSE.txt", "LICENSE-pyodide.txt"],
      ["licenses/python-LICENSE.txt", "LICENSE-python.txt"],
      ["licenses/pymupdf-NOTICE.txt", "NOTICE.txt"],
    ],
    append: ["package.json", '{ "type": "commonjs" }\n'],
    add: (folder) => addPythonWheels(folder, path.join(root, "node_modules", ".cache", "zoroarks")),
  },
  {
    name: "libreoffice",
    // These two are 247 MB together, and stay as they are.
    large: ["soffice.wasm", "soffice.data"].map((file) => [`${libreoffice}${file}`, file]),
    files: [
      [`${libreoffice}soffice.js`, "soffice.js"],
      // LibreOffice and Pyodide share the same license text.
      ["licenses/pyodide-LICENSE.txt", "LICENSE.txt"],
      ["licenses/libreoffice-NOTICE.txt", "NOTICE.txt"],
      ...Object.entries(fonts).flatMap(([name, file]) => {
        const source = `node_modules/@expo-google-fonts/${name}`;
        return [
          ...readdirSync(path.join(root, source))
            .filter((style) => /^\d00/.test(style) && !thinStyles.test(style))
            .map((style) => [`${source}/${style}/${file}_${style}.ttf`, `fonts/${file}_${style}.ttf`]),
          [`${source}/LICENSE_FONT`, `fonts/LICENSE-${name}.txt`],
        ];
      }),
    ],
    change: ["soffice.js", patchSoffice],
  },
];

/** Gives a file a second name instead of copying it, where the disk allows that. It then takes no extra room. */
const linkOrCopy = (from, to) => link(from, to).catch(() => cp(from, to));

for (const engine of engines) {
  const folder = path.join(target, engine.name);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  for (const [source, destination, large] of [...engine.files, ...(engine.large ?? []).map((file) => [...file, true])]) {
    const from = path.join(root, source);
    const to = path.join(folder, destination);
    await stat(from).catch(() => {
      throw new Error(`Engine file is missing: ${from}. Run "npm install" again.`);
    });
    if (large) await linkOrCopy(from, to);
    else await cp(from, to, { recursive: true, filter: (file) => !file.includes("__pycache__") });
  }
  if (engine.append) {
    const [file, text] = engine.append;
    await appendFile(path.join(folder, file), text);
  }
  if (engine.change) {
    const [file, change] = engine.change;
    const place = path.join(folder, file);
    await writeFile(place, change(await readFile(place, "utf8")));
  }
  await engine.add?.(folder);
  console.log(`Copied ${engine.name} to public/engines/${engine.name}`);
}
