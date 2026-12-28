import { blobSource } from "../byte-source";
import { toJobError } from "../errors";
import type { PdfBytes, PdfSource } from "../source";
import type { DiskFile, QpdfWithOutput } from "./load";

/** Files read from disk, and files that are already in memory. A folder can hold only one kind. */
const ON_DISK = "/disk";
const IN_MEMORY = "/memory";
const OUTPUT = "/new.pdf";
const EXIT_ERROR = 2;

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

/** Gives qpdf its files and returns their paths. In a worker they are read from disk as needed, not copied. */
export function addInputs(engine: QpdfWithOutput, inputs: PdfSource[]): string[] {
  const { qpdf } = engine;
  const blobs: { name: string; data: DiskFile }[] = [];
  try {
    qpdf.FS.mkdir(ON_DISK);
    qpdf.FS.mkdir(IN_MEMORY);
    const paths = inputs.map(({ data }, index) => {
      const name = `${index}.pdf`;
      if (data instanceof Blob) {
        blobs.push({ name, data: diskFile(data) });
        return `${ON_DISK}/${name}`;
      }
      qpdf.FS.writeFile(`${IN_MEMORY}/${name}`, data);
      return `${IN_MEMORY}/${name}`;
    });
    if (blobs.length > 0) mountFromDisk(engine, blobs);
    return paths;
  } catch (error) {
    throw toJobError(error);
  }
}

/** The password stays in memory. qpdf only accepts settings in this form. */
export const passwordSetting = ({ password }: PdfSource) => (password === undefined ? [] : [`--password=${password}`]);

/** Runs qpdf once and returns the file it made. */
export function runQpdf({ qpdf, output }: QpdfWithOutput, settings: string[], onPercent: (percent: number) => void = () => {}): PdfBytes {
  const messages: string[] = [];
  output.onLine = (line) => {
    const percent = /write progress: (\d+)%/.exec(line)?.[1];
    if (percent !== undefined) onPercent(Number(percent));
    else messages.push(line);
  };

  let exitCode: number;
  try {
    exitCode = qpdf.callMain(["--progress", ...settings, OUTPUT]);
  } catch (error) {
    throw toJobError(error);
  }

  if (exitCode === EXIT_ERROR) {
    const text = messages.join("\n");
    const item = /\/(?:disk|memory)\/(\d+)\.pdf/.exec(text)?.[1];
    const code = /invalid password/i.test(text) ? "wrong-password" : "damaged";
    throw toJobError(new Error(text), code, item === undefined ? undefined : Number(item));
  }

  const made = qpdf.FS.readFile(OUTPUT);
  qpdf.FS.unlink(OUTPUT);
  return made;
}
