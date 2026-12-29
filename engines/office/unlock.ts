import { JobError } from "../errors";
import type { CompoundFile } from "./compound";
import { sha512 } from "./sha512";

/**
 * Takes the password off a modern Office file (DOCX, PPTX, XLSX). LibreOffice's own way
 * of doing this does not work in the browser build. Follows Microsoft's description,
 * [MS-OFFCRYPTO], and leaves the ciphers to the browser.
 */

type Bytes = Uint8Array<ArrayBuffer>;

/** Excel hides files behind this well-known password when only the workbook structure is protected. */
export const EXCEL_DEFAULT = "VelvetSweatshop";

const BLOCK = 16;
const SEGMENT = 4096;
/** The first bytes of the hidden part hold the real size of the file. */
const SIZE_BYTES = 8;

/** Which key is made: each purpose mixes in its own bytes. */
const purposes = {
  verifier: [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79],
  verifierHash: [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e],
  key: [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6],
};

const hashNames: Record<string, string> = { SHA1: "SHA-1", "SHA-1": "SHA-1", SHA256: "SHA-256", SHA384: "SHA-384", SHA512: "SHA-512" };

const utf16 = (text: string): Bytes => {
  const bytes = new Uint8Array(2 * text.length);
  const view = new DataView(bytes.buffer);
  for (let at = 0; at < text.length; at++) view.setUint16(2 * at, text.charCodeAt(at), true);
  return bytes;
};
const joined = (...parts: ArrayLike<number>[]): Bytes => {
  const bytes = new Uint8Array(parts.reduce((total, { length }) => total + length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
};
const number = (value: number): Bytes => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
};
/** Cuts to size, or fills up with the byte that Office uses for this. */
const toSize = (bytes: Bytes, size: number): Bytes => (bytes.length >= size ? bytes.slice(0, size) : joined(bytes, new Uint8Array(size - bytes.length).fill(0x36)));
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, at) => value === b[at]);
const fromBase64 = (text: string): Bytes => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

const digest = async (hash: string, bytes: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest(hash, bytes));

/** Hashes the password many times over, which is what makes guessing slow. */
async function spin(hash: string, salt: Bytes, password: string, times: number): Promise<Bytes> {
  let result = await digest(hash, joined(salt, utf16(password)));
  const input = new Uint8Array(4 + result.length);
  const view = new DataView(input.buffer);
  for (let time = 0; time < times; time++) {
    view.setUint32(0, time, true);
    input.set(result, 4);
    result = hash === "SHA-512" ? sha512(input) : await digest(hash, input);
  }
  return result;
}

/** AES in "CBC" mode. The browser expects a filled-up last block, which Office leaves out, so one is added. */
async function decrypt(keyBytes: Bytes, start: Bytes, data: Bytes): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-CBC", false, ["encrypt", "decrypt"]);
  const filler = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv: data.slice(-BLOCK) }, key, new Uint8Array(0)));
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: start }, key, joined(data, filler)));
}

const xorInto = (target: Bytes, at: number, other: Uint8Array) => {
  for (let index = 0; index < other.length; index++) target[at + index]! ^= other[index]!;
};

interface Lock {
  /** Gives the key, or undefined when the password is wrong. */
  keyFor(password: string): Promise<Bytes | undefined>;
  open(key: Bytes, hidden: Bytes): Promise<Bytes>;
}

/** Used by Office 2010 and later. */
function agileLock(xml: string): Lock {
  const settings = (tag: string) => {
    const text = new RegExp(`<(?:\\w+:)?${tag}\\s([^>]*)>`).exec(xml)?.[1] ?? "";
    const read = (name: string) => {
      const value = new RegExp(`\\b${name}="([^"]*)"`).exec(text)?.[1];
      if (value === undefined) throw new JobError("locked-old-office");
      return value;
    };
    const hash = hashNames[read("hashAlgorithm")];
    if (!hash || read("cipherAlgorithm") !== "AES" || read("cipherChaining") !== "ChainingModeCBC") throw new JobError("locked-old-office");
    return { read, hash, salt: fromBase64(read("saltValue")), keyBytes: Number(read("keyBits")) / 8 };
  };
  const data = settings("keyData");
  const lock = settings("encryptedKey");
  return {
    async keyFor(password) {
      const spun = await spin(lock.hash, lock.salt, password, Number(lock.read("spinCount")));
      const reveal = async (purpose: number[], name: string) =>
        decrypt(toSize(await digest(lock.hash, joined(spun, purpose)), lock.keyBytes), toSize(lock.salt, BLOCK), fromBase64(lock.read(name)));
      const verifier = await reveal(purposes.verifier, "encryptedVerifierHashInput");
      const expected = await reveal(purposes.verifierHash, "encryptedVerifierHashValue");
      const found = await digest(lock.hash, verifier.slice(0, Number(lock.read("saltSize"))));
      if (!equal(found, expected.slice(0, found.length))) return undefined;
      return (await reveal(purposes.key, "encryptedKeyValue")).slice(0, data.keyBytes);
    },
    async open(key, hidden) {
      const opened = await decrypt(key, new Uint8Array(BLOCK), hidden);
      // Every 4 KB starts afresh. It was read as one piece, so set the first block of each part right.
      const count = Math.ceil(hidden.length / SEGMENT);
      const starts = await Promise.all(Array.from({ length: count }, (_, index) => digest(data.hash, joined(data.salt, number(index)))));
      starts.forEach((start, index) => {
        const at = index * SEGMENT;
        if (index > 0) xorInto(opened, at, hidden.subarray(at - BLOCK, at));
        xorInto(opened, at, toSize(start, BLOCK));
      });
      return opened;
    },
  };
}

const STANDARD_SPINS = 50_000;

/** Used by Office 2007, and by several other programs. */
function standardLock(info: Bytes): Lock {
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const headerSize = view.getUint32(8, true);
  const keyBytes = view.getUint32(12 + 16, true) / 8;
  const verifierAt = 12 + headerSize;
  const salt = info.slice(verifierAt + 4, verifierAt + 20);
  const hiddenVerifier = info.slice(verifierAt + 20, verifierAt + 36);
  const hiddenHash = info.slice(verifierAt + 40, verifierAt + 72);
  if (![16, 24, 32].includes(keyBytes) || hiddenHash.length !== 32) throw new JobError("locked-old-office");
  /** Here every block stands alone, so take the influence of the block before it out again. */
  const decryptBlocks = async (key: Bytes, data: Bytes) => {
    const opened = await decrypt(key, new Uint8Array(BLOCK), data);
    xorInto(opened, BLOCK, data.subarray(0, -BLOCK));
    return opened;
  };
  return {
    async keyFor(password) {
      const spun = await digest("SHA-1", joined(await spin("SHA-1", salt, password, STANDARD_SPINS), number(0)));
      const half = (fill: number) => {
        const mixed = new Uint8Array(64).fill(fill);
        xorInto(mixed, 0, spun);
        return digest("SHA-1", mixed);
      };
      const key = joined(await half(0x36), await half(0x5c)).slice(0, keyBytes);
      const found = await digest("SHA-1", await decryptBlocks(key, hiddenVerifier));
      return equal(found, (await decryptBlocks(key, hiddenHash)).slice(0, found.length)) ? key : undefined;
    },
    open: decryptBlocks,
  };
}

function readLock(file: CompoundFile): Lock {
  const info = file.read("EncryptionInfo");
  const version = `${info[0]}.${info[2]}`;
  if (version === "4.4") return agileLock(new TextDecoder().decode(info.subarray(SIZE_BYTES)));
  if (info[2] === 2) return standardLock(info);
  throw new JobError("locked-old-office");
}

/** Gives the file without its password. Returns undefined when the password is wrong. */
export async function unlock(file: CompoundFile, password: string): Promise<Bytes | undefined> {
  const lock = readLock(file);
  const key = await lock.keyFor(password);
  if (!key) return undefined;
  const hidden = file.read("EncryptedPackage");
  const size = new DataView(hidden.buffer).getUint32(0, true);
  const whole = Math.floor((hidden.length - SIZE_BYTES) / BLOCK) * BLOCK;
  if (whole === 0 || size > whole) throw new JobError("damaged-office");
  return (await lock.open(key, hidden.slice(SIZE_BYTES, SIZE_BYTES + whole))).slice(0, size);
}
