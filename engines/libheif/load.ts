import { JobError } from "../errors";

const FOLDER = "/engines/libheif/";

/** The parts of libheif this app uses. Its own types leave most of them open. */
export interface Libheif {
  HEAPU8: Uint8Array<ArrayBuffer>;
  _malloc(size: number): number;
  _heif_image_handle_get_number_of_metadata_blocks(image: number, filter: number): number;
  _heif_image_handle_get_list_of_metadata_block_IDs(image: number, filter: number, list: number, count: number): number;
  _heif_image_handle_get_metadata_type(image: number, block: number): number;
  _heif_image_handle_get_metadata_content_type(image: number, block: number): number;
  _heif_image_handle_get_metadata_size(image: number, block: number): number;
  _heif_image_handle_get_metadata(result: number, image: number, block: number, target: number): void;
  _heif_image_handle_get_raw_color_profile_size(image: number): number;
  _heif_image_handle_get_raw_color_profile(result: number, image: number, target: number): void;
  _heif_image_handle_get_nclx_color_profile(result: number, image: number, target: number): void;
  HeifDecoder: new () => { decode(file: Uint8Array): HeifImage[] };
}

export interface HeifImage {
  handle: { $$: { ptr: number } };
  is_primary(): boolean;
  has_alpha_channel(): boolean;
  get_width(): number;
  get_height(): number;
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (result: unknown) => void): void;
}

type CreateLibheif = (options: { locateFile: (file: string) => string }) => Promise<Libheif>;

const address = `${FOLDER}libheif.js`;

/**
 * HEIC uses patented compression, so its engine can be left out of the app.
 * Then only HEIC photos stop working, with their own message.
 */
export async function expectLibheif(): Promise<void> {
  let present: boolean;
  try {
    present = (await fetch(address, { method: "HEAD" })).ok;
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
  if (!present) throw new JobError("no-heic");
}

/** Starts libheif inside a worker. */
export async function loadLibheif(): Promise<Libheif> {
  await expectLibheif();
  try {
    const engine = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ address)) as { default: CreateLibheif };
    return await engine.default({ locateFile: (file) => FOLDER + file });
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
}
