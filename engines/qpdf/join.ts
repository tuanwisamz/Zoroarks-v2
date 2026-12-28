import { toJobError } from "../errors";
import { blobSource } from "../byte-source";
import type { DiskFile, QpdfWithOutput } from "./load";

export interface JoinInput {
  data: Blob | Uint8Array;
  password?: string;
}

/** Files read from disk, and files that are already in memory. A folder can hold only one kind. */
const ON_DISK = "/disk";
const IN_MEMORY = "/memory";
const OUTPUT = "/joined.pdf";
const EXIT_ERROR = 2;

const pathOf = (data: Blob | Uint8Array, index: number) => `${data instanceof Blob ? ON_DISK : IN_MEMORY}/${index}.pdf`;

/** One small read by qpdf, answered from the remembered chunks of the file. */
interface PlannedRead {
  size: number;
  bytes: () => ArrayBuffer;
}

function diskFile(blob: Blob): DiskFile {
  const source = blobSource(blob);
  return {
    size: blob.size,
    slice(start, end): PlannedRead {
      // May be shorter than asked. qpdf then asks again for the rest.
      const part = source.read(start, end - start);
      return { size: part.byteLength, bytes: () => part.slice().buffer as ArrayBuffer };
    },
  };
}

/**
 * qpdf reads a few bytes at a time, and asking the browser for each piece took
 * 30 times longer than the job itself. qpdf creates its file reader while
 * mounting, so for that moment it gets one that uses the remembered chunks.
 */
function mountFromDisk({ qpdf }: QpdfWithOutput, blobs: { name: string; data: DiskFile }[]) {
  const original = globalThis.FileReaderSync;
  globalThis.FileReaderSync = class {
    readAsArrayBuffer(read: Blob) {
      return (read as unknown as PlannedRead).bytes();
    }
  };
  try {
    qpdf.FS.mount(qpdf.WORKERFS, { blobs }, ON_DISK);
  } finally {
    globalThis.FileReaderSync = original;
  }
}

/** Gives qpdf the files. In a worker they are read from disk as needed, not copied. */
function addInputs(engine: QpdfWithOutput, inputs: JoinInput[]) {
  const { qpdf } = engine;
  qpdf.FS.mkdir(ON_DISK);
  qpdf.FS.mkdir(IN_MEMORY);
  const blobs: { name: string; data: DiskFile }[] = [];
  inputs.forEach(({ data }, index) => {
    if (data instanceof Blob) blobs.push({ name: `${index}.pdf`, data: diskFile(data) });
    else qpdf.FS.writeFile(pathOf(data, index), data);
  });
  if (blobs.length > 0) mountFromDisk(engine, blobs);
}

/**
 * Joins PDFs in order. qpdf keeps links, comments and form fields, and renames
 * form fields that would clash. It drops bookmarks: see mupdf/restore-navigation.ts.
 */
export function joinPdfs(engine: QpdfWithOutput, inputs: JoinInput[], onPercent: (percent: number) => void): Uint8Array<ArrayBuffer> {
  const { qpdf, output } = engine;
  const messages: string[] = [];
  output.onLine = (line) => {
    const percent = /write progress: (\d+)%/.exec(line)?.[1];
    if (percent !== undefined) onPercent(Number(percent));
    else messages.push(line);
  };

  const pages = inputs.flatMap(({ data, password }, index) => [
    pathOf(data, index),
    // This stays in memory. qpdf only accepts settings in this form.
    ...(password === undefined ? [] : [`--password=${password}`]),
    "1-z",
  ]);

  let exitCode: number;
  try {
    addInputs(engine, inputs);
    exitCode = qpdf.callMain(["--progress", "--empty", "--pages", ...pages, "--", OUTPUT]);
  } catch (error) {
    throw toJobError(error);
  }

  if (exitCode === EXIT_ERROR) {
    const text = messages.join("\n");
    const item = /\/(?:disk|memory)\/(\d+)\.pdf/.exec(text)?.[1];
    const code = /invalid password/i.test(text) ? "wrong-password" : "damaged";
    throw toJobError(new Error(text), code, item === undefined ? undefined : Number(item));
  }

  const joined = qpdf.FS.readFile(OUTPUT);
  qpdf.FS.unlink(OUTPUT);
  return joined;
}
