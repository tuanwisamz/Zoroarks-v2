import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startPython, type PythonTask, type StartPyodide } from "@/engines/pymupdf/load";

const folder = path.join(process.cwd(), "public", "engines", "pymupdf") + path.sep;

/** Starts the same Python as the app, from the same files, but in Node.js. */
export async function newPython(task: PythonTask) {
  const { loadPyodide } = (await import(/* @vite-ignore */ pathToFileURL(`${folder}pyodide.mjs`).href)) as { loadPyodide: StartPyodide };
  return startPython(() => loadPyodide({ indexURL: folder }), async (file) => new Uint8Array(await readFile(folder + file)), task);
}
