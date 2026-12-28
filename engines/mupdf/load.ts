import { JobError } from "../errors";

export type Mupdf = typeof import("mupdf");

const FOLDER = "/engines/mupdf/";
export const MUPDF_WASM_URL = `${FOLDER}mupdf-wasm.wasm`;

type InstantiateCallback = (instance: WebAssembly.Instance, module: WebAssembly.Module) => void;

/**
 * Starts MuPDF inside a worker. The compiled module comes from the page,
 * so a new worker does not have to compile 10 MB again.
 */
export async function loadMupdf(compiled: WebAssembly.Module): Promise<Mupdf> {
  try {
    // MuPDF.js reads its start-up settings from this global.
    globalThis.$libmupdf_wasm_Module = {
      instantiateWasm(imports: WebAssembly.Imports, done: InstantiateCallback) {
        void WebAssembly.instantiate(compiled, imports).then((instance) => done(instance, compiled));
        return {};
      },
    };
    // Loaded by address, so the Next.js bundler leaves the engine alone.
    const address = `${FOLDER}mupdf.js`;
    return (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ address)) as Mupdf;
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
}
