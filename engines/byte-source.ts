/** Reads parts of a file on request, so a large file never sits in memory as a whole. */
export interface ByteSource {
  readonly size: number;
  read(position: number, length: number): Uint8Array;
}

export function bytesSource(bytes: Uint8Array): ByteSource {
  return { size: bytes.byteLength, read: (position, length) => bytes.subarray(position, position + length) };
}

const CHUNK = 1024 * 1024;
const KEPT_CHUNKS = 8;

/** Works only inside a Web Worker, because it reads the file without waiting. */
export function blobSource(blob: Blob): ByteSource {
  const reader = new FileReaderSync();
  const chunks = new Map<number, Uint8Array>();

  function chunkAt(index: number): Uint8Array {
    const known = chunks.get(index);
    if (known) {
      // Move it to the end, so the least used chunk is dropped first.
      chunks.delete(index);
      chunks.set(index, known);
      return known;
    }
    const start = index * CHUNK;
    const chunk = new Uint8Array(reader.readAsArrayBuffer(blob.slice(start, start + CHUNK)));
    chunks.set(index, chunk);
    if (chunks.size > KEPT_CHUNKS) {
      const oldest = chunks.keys().next().value;
      if (oldest !== undefined) chunks.delete(oldest);
    }
    return chunk;
  }

  return {
    size: blob.size,
    read(position, length) {
      if (position >= blob.size) return new Uint8Array(0);
      const inside = position % CHUNK;
      return chunkAt(Math.floor(position / CHUNK)).subarray(inside, inside + length);
    },
  };
}
