// Three small Python packages that are not in any npm package. They come from the official
// Python package index, once, during npm install. The app itself never downloads anything.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const wheels = [
  {
    file: "python_pptx-1.0.2-py3-none-any.whl",
    address: "https://files.pythonhosted.org/packages/py3/p/python_pptx/",
    sha256: "160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba",
  },
  {
    file: "openpyxl-3.1.5-py2.py3-none-any.whl",
    address: "https://files.pythonhosted.org/packages/py2.py3/o/openpyxl/",
    sha256: "5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2",
  },
  {
    file: "et_xmlfile-2.0.0-py3-none-any.whl",
    address: "https://files.pythonhosted.org/packages/py3/e/et_xmlfile/",
    sha256: "7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa",
  },
];

const isRight = (bytes, sha256) => createHash("sha256").update(bytes).digest("hex") === sha256;

async function download({ file, address, sha256 }) {
  const response = await fetch(address + file).catch((error) => {
    throw new Error(`Could not download ${file}: ${error.cause?.message ?? error.message}. Check the internet connection and run "npm install" again.`);
  });
  if (!response.ok) throw new Error(`Could not download ${file}: the server answered ${response.status}. Run "npm install" again later.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!isRight(bytes, sha256)) throw new Error(`${file} is not the file that was expected, so it was not used.`);
  return bytes;
}

/** Puts the packages into a folder. They are kept in "cache", so a second install needs no internet. */
export async function addPythonWheels(folder, cache) {
  await mkdir(cache, { recursive: true });
  for (const wheel of wheels) {
    const kept = path.join(cache, wheel.file);
    let bytes = await readFile(kept).catch(() => undefined);
    if (!bytes || !isRight(bytes, wheel.sha256)) {
      bytes = await download(wheel);
      await writeFile(kept, bytes);
    }
    await writeFile(path.join(folder, wheel.file), bytes);
  }
}
