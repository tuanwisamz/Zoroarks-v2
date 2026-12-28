import { expect, test } from "vitest";
import { JobError, toJobError } from "@/engines/errors";

test.each([
  new RangeError("Array buffer allocation failed"),
  new RangeError("Invalid typed array length: 4294967296"),
  new Error("malloc (524288000 bytes) failed"),
  new Error("std::bad_alloc"),
  new WebAssembly.RuntimeError("memory access out of bounds"),
  new WebAssembly.RuntimeError("Aborted(Cannot enlarge memory arrays to size 2147483648 bytes)"),
  "out of memory",
])("a file that is too large is reported as a memory problem: %s", (error) => {
  // Even where any other failure would mean that the file is damaged.
  expect(toJobError(error, "damaged").code).toBe("out-of-memory");
});

test("other failures keep their own meaning", () => {
  expect(toJobError(new Error("cannot find page tree"), "damaged").code).toBe("damaged");
  expect(toJobError(new Error("anything")).code).toBe("engine-failed");
  expect(toJobError(new DOMException("gone", "NotReadableError")).code).toBe("file-gone");
  const own = new JobError("wrong-password", 2);
  expect(toJobError(own, "damaged")).toBe(own);
});
