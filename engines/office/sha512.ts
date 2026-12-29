/**
 * SHA-512 in plain JavaScript. Browsers have their own, but asking for it takes longer than
 * the work itself, and an Office password needs it 100,000 times: 8 seconds in Firefox.
 * Numbers of 64 bits are kept as two halves, because JavaScript is slow with whole ones.
 */

const BLOCK = 128;
const ROUNDS = 80;

/** The constants are the first digits of the roots of prime numbers, so they can be worked out. */
function rootDigits(prime: number, power: 2n | 3n): bigint {
  const target = BigInt(prime) << (64n * power);
  let low = 0n;
  let high = 1n << 72n;
  while (high - low > 1n) {
    const middle = (low + high) >> 1n;
    if (middle ** power <= target) low = middle;
    else high = middle;
  }
  return BigInt.asUintN(64, low);
}
const primes: number[] = [];
for (let number = 2; primes.length < ROUNDS; number++) if (primes.every((prime) => number % prime !== 0)) primes.push(number);
const halves = (values: bigint[]) => ({
  high: Int32Array.from(values, (value) => Number(BigInt.asIntN(32, value >> 32n))),
  low: Int32Array.from(values, (value) => Number(BigInt.asIntN(32, value))),
});
const start = halves(primes.slice(0, 8).map((prime) => rootDigits(prime, 2n)));
const constants = halves(primes.map((prime) => rootDigits(prime, 3n)));

const high = new Int32Array(ROUNDS);
const low = new Int32Array(ROUNDS);

function mixBlock(stateHigh: Int32Array, stateLow: Int32Array, view: DataView, offset: number) {
  for (let at = 0; at < 16; at++) {
    high[at] = view.getInt32(offset + 8 * at);
    low[at] = view.getInt32(offset + 8 * at + 4);
  }
  for (let at = 16; at < ROUNDS; at++) {
    const [ah, al] = [high[at - 15]!, low[at - 15]!];
    const [bh, bl] = [high[at - 2]!, low[at - 2]!];
    const s0h = ((ah >>> 1) | (al << 31)) ^ ((ah >>> 8) | (al << 24)) ^ (ah >>> 7);
    const s0l = ((al >>> 1) | (ah << 31)) ^ ((al >>> 8) | (ah << 24)) ^ ((al >>> 7) | (ah << 25));
    const s1h = ((bh >>> 19) | (bl << 13)) ^ ((bl >>> 29) | (bh << 3)) ^ (bh >>> 6);
    const s1l = ((bl >>> 19) | (bh << 13)) ^ ((bh >>> 29) | (bl << 3)) ^ ((bl >>> 6) | (bh << 26));
    const sum = (low[at - 16]! >>> 0) + (s0l >>> 0) + (low[at - 7]! >>> 0) + (s1l >>> 0);
    low[at] = sum | 0;
    high[at] = (high[at - 16]! + s0h + high[at - 7]! + s1h + Math.floor(sum / 0x100000000)) | 0;
  }
  let [ah, bh, ch, dh, eh, fh, gh, hh] = stateHigh as unknown as number[] as [number, number, number, number, number, number, number, number];
  let [al, bl, cl, dl, el, fl, gl, hl] = stateLow as unknown as number[] as [number, number, number, number, number, number, number, number];
  for (let round = 0; round < ROUNDS; round++) {
    const s1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
    const s1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
    const first = (hl >>> 0) + (s1l >>> 0) + (((el & fl) ^ (~el & gl)) >>> 0) + (constants.low[round]! >>> 0) + (low[round]! >>> 0);
    const firstHigh = (hh + s1h + ((eh & fh) ^ (~eh & gh)) + constants.high[round]! + high[round]! + Math.floor(first / 0x100000000)) | 0;
    const s0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
    const s0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
    const second = (s0l >>> 0) + (((al & bl) ^ (al & cl) ^ (bl & cl)) >>> 0);
    const secondHigh = (s0h + ((ah & bh) ^ (ah & ch) ^ (bh & ch)) + Math.floor(second / 0x100000000)) | 0;
    [hh, hl, gh, gl, fh, fl] = [gh, gl, fh, fl, eh, el];
    const next = (dl >>> 0) + (first % 0x100000000);
    eh = (dh + firstHigh + Math.floor(next / 0x100000000)) | 0;
    el = next | 0;
    [dh, dl, ch, cl, bh, bl] = [ch, cl, bh, bl, ah, al];
    const last = (first % 0x100000000) + (second % 0x100000000);
    ah = (firstHigh + secondHigh + Math.floor(last / 0x100000000)) | 0;
    al = last | 0;
  }
  [ah, bh, ch, dh, eh, fh, gh, hh].forEach((value, at) => {
    const sum = (stateLow[at]! >>> 0) + ([al, bl, cl, dl, el, fl, gl, hl][at]! >>> 0);
    stateLow[at] = sum | 0;
    stateHigh[at] = (stateHigh[at]! + value + Math.floor(sum / 0x100000000)) | 0;
  });
}

export function sha512(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const padded = new Uint8Array(Math.ceil((bytes.length + 17) / BLOCK) * BLOCK);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(padded.length - 8, BigInt(8 * bytes.length));
  const stateHigh = start.high.slice();
  const stateLow = start.low.slice();
  for (let offset = 0; offset < padded.length; offset += BLOCK) mixBlock(stateHigh, stateLow, view, offset);
  const result = new Uint8Array(64);
  const out = new DataView(result.buffer);
  for (let at = 0; at < 8; at++) {
    out.setInt32(8 * at, stateHigh[at]!);
    out.setInt32(8 * at + 4, stateLow[at]!);
  }
  return result;
}
