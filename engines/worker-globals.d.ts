/** Exists only inside Web Workers, so the normal browser types leave it out. */
// Only "var" makes it a property of globalThis, which engines/qpdf/join.ts needs.
// eslint-disable-next-line no-var
declare var FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };
