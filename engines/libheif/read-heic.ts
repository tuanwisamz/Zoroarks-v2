import { JobError } from "../errors";
import type { HiddenData } from "../photos/hidden-data";
import { displayP3 } from "../photos/profiles";
import type { HeifImage, Libheif } from "./load";

export interface HeicPhoto {
  /** Upright already: the engine applies every turn. */
  picture: ImageData;
  seeThrough: boolean;
  hidden: HiddenData;
}

const P3_COLORS = 12;

/** Reads the date, location, color profile and more. Problems here must not stop the photo itself. */
function readHidden(engine: Libheif, image: HeifImage): HiddenData {
  const id = image.handle.$$.ptr;
  const result = engine._malloc(64);
  // Always read through engine.HEAPU8: the engine replaces it when its memory grows.
  const copy = (at: number, size: number) => engine.HEAPU8.slice(at, at + size);
  const number = (at: number) => new DataView(copy(at, 4).buffer).getUint32(0, true);
  const word = (at: number) => {
    let end = at;
    while (engine.HEAPU8[end]) end++;
    return String.fromCharCode(...copy(at, end - at));
  };
  const hidden: HiddenData = {};

  const count = engine._heif_image_handle_get_number_of_metadata_blocks(id, 0);
  const list = engine._malloc(4 * Math.max(1, count));
  engine._heif_image_handle_get_list_of_metadata_block_IDs(id, 0, list, count);
  for (let index = 0; index < count; index++) {
    const block = number(list + 4 * index);
    const type = word(engine._heif_image_handle_get_metadata_type(id, block));
    const size = engine._heif_image_handle_get_metadata_size(id, block);
    const target = engine._malloc(size);
    engine._heif_image_handle_get_metadata(result, id, block, target);
    const data = copy(target, size);
    // The first four bytes tell how far away the real start is.
    if (type === "Exif" && size > 12) hidden.exif ??= data.subarray(4 + new DataView(data.buffer).getUint32(0));
    else if (type === "mime" && word(engine._heif_image_handle_get_metadata_content_type(id, block)) === "application/rdf+xml") hidden.xmp ??= data;
  }

  const size = engine._heif_image_handle_get_raw_color_profile_size(id);
  if (size > 0) {
    const target = engine._malloc(size);
    engine._heif_image_handle_get_raw_color_profile(result, id, target);
    hidden.profile = copy(target, size);
  } else {
    engine.HEAPU8.fill(0, result, result + 64);
    engine._heif_image_handle_get_nclx_color_profile(result, id, result + 32);
    const colors = number(result + 32);
    // A version byte, padding, and then the number for the kind of colors.
    if (number(result) === 0 && colors > 0 && number(colors + 4) === P3_COLORS) hidden.profile = displayP3();
  }
  return hidden;
}

export async function readHeic(engine: Libheif, bytes: Uint8Array): Promise<HeicPhoto> {
  const images = new engine.HeifDecoder().decode(bytes);
  const image = images.find((each) => each.is_primary()) ?? images[0];
  if (!image) throw new JobError("damaged-photo");
  const [width, height] = [image.get_width(), image.get_height()];
  const picture = new ImageData(width, height);
  const shown = await new Promise((done) => image.display(picture, done));
  if (!shown) throw new JobError("damaged-photo");
  let hidden: HiddenData = {};
  try {
    hidden = readHidden(engine, image);
  } catch (error) {
    console.info(`Hidden photo data could not be read: ${String(error)}`);
  }
  return { picture, seeThrough: image.has_alpha_channel(), hidden };
}
