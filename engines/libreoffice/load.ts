import { JobError } from "../errors";

/** The parts of LibreOffice's connecting code this app uses. Texts are passed as addresses in its memory. */
interface Core {
  HEAPU8: Uint8Array;
  FS: {
    mkdirTree(folder: string): void;
    writeFile(path: string, bytes: Uint8Array | string, options?: { canOwn: boolean }): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  };
  _malloc(bytes: number): number;
  _free(address: number): void;
  _libreofficekit_hook(folder: number): number;
  _lok_documentLoad(kit: number, address: number): number;
  _lok_documentGetParts(document: number): number;
  _lok_documentSaveAs(document: number, address: number, format: number, options: number): number;
  _lok_documentDestroy(document: number): void;
  _lok_getError(kit: number): number;
}

interface Settings {
  mainScriptUrlOrBlob: string;
  locateFile(file: string): string;
  setStatus(text: string): void;
  print(text: string): void;
  printErr(text: string): void;
  onAbort(reason: unknown): void;
  onRuntimeInitialized(): void;
}

declare global {
  var Module: Partial<Core> & Settings;
}

export interface FontFile {
  name: string;
  bytes: Uint8Array;
}

export interface LibreOffice {
  write(name: string, bytes: Uint8Array): void;
  read(name: string): Uint8Array<ArrayBuffer>;
  open(name: string): Promise<OpenedDocument>;
}

export interface OpenedDocument {
  /** Pages, sheets or slides. */
  parts: number;
  save(name: string, format: string, options?: string): Promise<void>;
  close(): void;
}

const FOLDER = "/engines/libreoffice/";
const FONTS = "/instdir/share/fonts/truetype/";
const RULES = "/instdir/share/fontconfig/conf.d/29-zoroarks.conf";
const WORK = "/tmp/zoroarks/";

/** Downloading is about half of the start-up time. The other half is LibreOffice preparing itself. */
const DOWNLOADED = 50;
const PREPARED = 70;

/**
 * LibreOffice works without ever giving way. In these short breaks, helper threads that
 * are finished become free again, so there are always enough for the next step.
 */
const breath = () => new Promise((done) => setTimeout(done, 50));

/** Starts LibreOffice inside a worker. Fonts must be there before it starts, because it looks for them only once. */
export async function loadLibreOffice(fonts: FontFile[], rules: string, onPercent: (percent: number) => void = () => {}): Promise<LibreOffice> {
  const core = await start(onPercent);
  onPercent(PREPARED);
  fonts.forEach(({ name, bytes }) => core.FS.writeFile(FONTS + name, bytes, { canOwn: true }));
  core.FS.writeFile(RULES, rules);
  core.FS.mkdirTree(WORK);

  const withTexts = <Value>(texts: string[], act: (...addresses: number[]) => Value): Value => {
    const addresses = texts.map((text) => {
      const bytes = new TextEncoder().encode(`${text}\0`);
      const address = core._malloc(bytes.length);
      core.HEAPU8.set(bytes, address);
      return address;
    });
    try {
      return act(...addresses);
    } finally {
      addresses.forEach((address) => core._free(address));
    }
  };

  const kit = withTexts(["/instdir/program"], (folder) => core._libreofficekit_hook(folder));
  if (!kit) throw new JobError("engine-load");
  await breath();
  onPercent(100);

  const lastProblem = () => {
    const address = core._lok_getError(kit);
    const end = address ? core.HEAPU8.indexOf(0, address) : 0;
    // Threads share this memory, and text can only be read from a copy.
    return address ? new TextDecoder().decode(core.HEAPU8.slice(address, end)) : "";
  };
  const addressOf = (name: string) => `file://${WORK}${name}`;

  return {
    write: (name, bytes) => core.FS.writeFile(WORK + name, bytes),
    read: (name) => core.FS.readFile(WORK + name).slice() as Uint8Array<ArrayBuffer>,
    async open(name) {
      const document = withTexts([addressOf(name)], (address) => core._lok_documentLoad(kit, address!));
      if (!document) throw new JobError("damaged-office", undefined, lastProblem());
      await breath();
      return {
        parts: core._lok_documentGetParts(document),
        async save(result, format, choices = "") {
          const saved = withTexts([addressOf(result), format, choices], (address, kind, chosen) => core._lok_documentSaveAs(document, address!, kind!, chosen!));
          if (!saved) throw new JobError("engine-failed", undefined, lastProblem());
          await breath();
        },
        close: () => core._lok_documentDestroy(document),
      };
    },
  };
}

function start(onPercent: (percent: number) => void): Promise<Core> {
  return new Promise((resolve, reject) => {
    const fail = (reason: unknown) => reject(new JobError("engine-load", undefined, String(reason)));
    const settings: Settings = {
      // The helper threads load this file as well.
      mainScriptUrlOrBlob: `${FOLDER}soffice.js`,
      locateFile: (file) => FOLDER + file.slice(file.lastIndexOf("/") + 1),
      setStatus(text) {
        const [, loaded, total] = /\((\d+)\/(\d+)\)/.exec(text) ?? [];
        if (loaded && total) onPercent(Math.round((DOWNLOADED * Number(loaded)) / Number(total)));
      },
      // It talks a lot, also about healthy files. The app reports real problems itself.
      print() {},
      printErr() {},
      onAbort: fail,
      onRuntimeInitialized: () => resolve(globalThis.Module as unknown as Core),
    };
    globalThis.Module = settings;
    // Loaded by address, so the Next.js bundler leaves the engine alone.
    const address = `${FOLDER}soffice.js`;
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ address).catch(fail);
  });
}
