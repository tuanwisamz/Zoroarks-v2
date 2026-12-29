import { JobError } from "../errors";

/** The kinds of files that Python makes out of a PDF. */
export type PythonTask = "to-word" | "to-powerpoint" | "to-excel" | "to-markdown";

/** The parts of Pyodide this app uses. */
export interface Python {
  unpackArchive(bytes: Uint8Array, format: "wheel", options: { extractDir: string }): void;
  runPython(code: string): unknown;
  pyimport(name: string): Record<string, (...values: unknown[]) => unknown>;
  setStdout(options: { batched: (text: string) => void }): void;
  setStderr(options: { batched: (text: string) => void }): void;
  FS: {
    mkdirTree(folder: string): void;
    writeFile(path: string, bytes: Uint8Array, options?: { canOwn: boolean }): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    unlink(path: string): void;
  };
}

export type StartPyodide = (options: { indexURL: string }) => Promise<Python>;

/** The folder of our own Python code, inside Python. */
export const CODE_FOLDER = "/app";

const reader = "pymupdf-1.26.3-cp313-none-pyodide_2025_0_wasm32.whl";
const xml = ["lxml-5.4.0-cp313-cp313-pyodide_2025_0_wasm32.whl", "typing_extensions-4.12.2-py3-none-any.whl"];

/** Only what a tool needs is loaded. */
const needs: Record<PythonTask, { wheels: string[]; code: string[] }> = {
  "to-word": {
    wheels: [reader, ...xml, "python_docx-1.2.0-py3-none-any.whl"],
    code: ["main", "to_word", "layout", "tables", "fonts", "pictures", "packing", "pil_stand_in"],
  },
  "to-powerpoint": {
    wheels: [reader, ...xml, "python_pptx-1.0.2-py3-none-any.whl"],
    code: ["main", "to_powerpoint", "fonts", "pictures", "packing", "pil_stand_in"],
  },
  "to-excel": {
    wheels: [reader, "openpyxl-3.1.5-py2.py3-none-any.whl", "et_xmlfile-2.0.0-py3-none-any.whl"],
    code: ["main", "to_excel", "tables"],
  },
  "to-markdown": { wheels: [reader], code: ["main", "to_markdown", "layout", "tables", "fonts", "pictures"] },
};

/** Starts Python and gives it the packages and the code for one tool. */
export async function startPython(
  start: () => Promise<Python>,
  read: (file: string) => Promise<Uint8Array>,
  task: PythonTask,
  onPercent: (percent: number) => void = () => {},
): Promise<Python> {
  const { wheels, code } = needs[task];
  let arrived = 0;
  const steps = 2 * wheels.length + 2;
  const step = () => onPercent(Math.round((100 * ++arrived) / steps));
  const counted = async <Value>(part: Promise<Value>) => {
    const value = await part;
    step();
    return value;
  };
  const [python, scripts, ...packages] = await Promise.all([
    counted(start()),
    Promise.all(code.map((name) => read(`python/${name}.py`))),
    ...wheels.map((wheel) => counted(read(wheel))),
  ]);
  // Files with small faults make the engines talk. The app reports real problems itself.
  python.setStdout({ batched: () => {} });
  python.setStderr({ batched: () => {} });
  const folder = String(python.runPython("import site; site.getsitepackages()[0]"));
  for (const bytes of packages) {
    python.unpackArchive(bytes, "wheel", { extractDir: folder });
    step();
  }
  python.FS.mkdirTree(CODE_FOLDER);
  scripts.forEach((script, index) => python.FS.writeFile(`${CODE_FOLDER}/${code[index]}.py`, script));
  python.runPython(`import sys; sys.path.insert(0, "${CODE_FOLDER}")`);
  onPercent(100);
  return python;
}

/** Starts Python inside a worker, from the files in public/engines/pymupdf. */
export async function loadPython(task: PythonTask, onPercent: (percent: number) => void): Promise<Python> {
  const folder = new URL("/engines/pymupdf/", self.location.origin).href;
  const read = async (file: string) => {
    const response = await fetch(folder + file);
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  const start = async () => {
    const { loadPyodide } = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ `${folder}pyodide.mjs`)) as { loadPyodide: StartPyodide };
    return loadPyodide({ indexURL: folder });
  };
  try {
    return await startPython(start, read, task, onPercent);
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
}
