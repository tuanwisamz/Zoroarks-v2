/*
 * Set from measurements: see "Measured limits" in docs/ARCHITECTURE.md.
 */

/** The app asks before it goes on with a single file above this size. */
export const LARGE_FILE_BYTES = 500 * 1024 * 1024;

/** The app warns when the files of one job add up to more than this. */
export const LARGE_TOTAL_BYTES = 1024 * 1024 * 1024;
