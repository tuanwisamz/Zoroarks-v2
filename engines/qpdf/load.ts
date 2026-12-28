import { JobError } from "../errors";

const FOLDER = "/engines/qpdf/";

/** What qpdf needs from a file on disk. It cuts out a slice, passes it to a
 * FileReaderSync, and takes the size of the slice as the number of bytes read. */
export interface DiskFile {
  size: number;
  slice(start: number, end: number): { size: number };
}

/** The parts of the qpdf package this app uses. Its own types leave most of them out. */
export interface Qpdf {
  callMain(args: string[]): number;
  FS: {
    mkdir(path: string): void;
    mount(type: unknown, options: { blobs: { name: string; data: DiskFile }[] }, path: string): void;
    writeFile(path: string, bytes: Uint8Array): void;
    readFile(path: string): Uint8Array<ArrayBuffer>;
    unlink(path: string): void;
  };
  WORKERFS: unknown;
}

export interface QpdfWithOutput {
  qpdf: Qpdf;
  /** Called with every line qpdf prints. Set it before each run. */
  output: { onLine: (line: string) => void };
}

export type CreateQpdf = (options: { locateFile: (file: string) => string }) => Promise<Qpdf>;

/**
 * qpdf keeps hold of the console it finds while starting, and offers no other
 * way to read its messages. So the console is swapped only during start-up.
 */
export async function startQpdf(create: CreateQpdf, locateFile: (file: string) => string): Promise<QpdfWithOutput> {
  const output: QpdfWithOutput["output"] = { onLine: () => {} };
  const { log, error } = console;
  const capture = (...parts: unknown[]) => output.onLine(parts.join(" "));
  let starting: Promise<Qpdf>;
  console.log = capture;
  console.error = capture;
  try {
    starting = create({ locateFile });
  } finally {
    console.log = log;
    console.error = error;
  }
  return { qpdf: await starting, output };
}

/** Starts qpdf inside a worker. */
export async function loadQpdf(): Promise<QpdfWithOutput> {
  try {
    const address = `${FOLDER}qpdf.js`;
    const engine = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ address)) as { default: CreateQpdf };
    return await startQpdf(engine.default, (file) => FOLDER + file);
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
}
