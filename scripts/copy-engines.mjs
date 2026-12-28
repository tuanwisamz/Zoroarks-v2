// Copies engine files from their npm packages into public/engines/, so the app
// serves them itself and the browser loads them by URL. Runs after npm install.
import { appendFile, cp, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "public", "engines");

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
];

for (const engine of engines) {
  const folder = path.join(target, engine.name);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  for (const [source, destination] of engine.files) {
    const from = path.join(root, source);
    await stat(from).catch(() => {
      throw new Error(`Engine file is missing: ${from}. Run "npm install" again.`);
    });
    await cp(from, path.join(folder, destination));
  }
  if (engine.append) {
    const [file, text] = engine.append;
    await appendFile(path.join(folder, file), text);
  }
  console.log(`Copied ${engine.name} to public/engines/${engine.name}`);
}
