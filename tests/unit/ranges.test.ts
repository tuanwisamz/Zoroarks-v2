import { describe, expect, it } from "vitest";
import { dragFrame, dragHandle, isWholePage, trimmed, WHOLE_PAGE } from "@/lib/pages/frame";
import { nextPosition } from "@/lib/pages/grid-keys";
import { everyFewPages, pagesLeftOut, positionsIn, readRanges } from "@/lib/pages/ranges";

describe("page ranges", () => {
  it.each([
    ["1-3, 5, 8-10", [[1, 3], [5, 5], [8, 10]]],
    [" 2 – 4 ;7,", [[2, 4], [7, 7]]],
    ["1-3,2-4", [[1, 3], [2, 4]]],
  ])("reads %s", (text, ranges) => expect(readRanges(text)).toEqual({ ranges }));

  it.each([
    ["", { kind: "empty" }],
    [" , ", { kind: "empty" }],
    ["1-", { kind: "unclear", part: "1-" }],
    ["1-2-3", { kind: "unclear", part: "1-2-3" }],
    ["-4", { kind: "unclear", part: "-4" }],
    ["0-2", { kind: "zero" }],
    ["5-2", { kind: "backwards", part: "5-2" }],
  ])("explains %j", (text, problem) => expect(readRanges(text)).toEqual({ problem }));

  it("cuts every few pages, with a shorter last part", () => {
    expect(everyFewPages(7, 3)).toEqual([[1, 3], [4, 6], [7, 7]]);
    expect(everyFewPages(3, 9)).toEqual([[1, 3]]);
  });

  it("finds pages that no range covers", () => {
    expect(pagesLeftOut([[8, 10], [2, 3], [3, 5]], 12)).toEqual([[1, 1], [6, 7], [11, 12]]);
    expect(pagesLeftOut([[1, 4]], 4)).toEqual([]);
  });

  it("counts positions from 0", () => expect(positionsIn([3, 5])).toEqual([2, 3, 4]));
});

describe("arrow keys in a page grid", () => {
  it.each([
    ["ArrowRight", 3, 4],
    ["ArrowLeft", 0, 0],
    ["ArrowDown", 1, 5],
    ["ArrowDown", 8, 8],
    ["ArrowUp", 5, 1],
    ["ArrowUp", 2, 2],
    ["End", 2, 9],
    ["x", 2, undefined],
  ])("%s from %i leads to %s", (key, from, to) => expect(nextPosition(key, from, 10, 4)).toBe(to));
});

describe("crop frame", () => {
  it("moves only the sides of the handle, and stays on the page", () => {
    expect(dragHandle(WHOLE_PAGE, "top-left", 0.2, 0.1)).toEqual({ left: 0.2, top: 0.1, right: 1, bottom: 1 });
    expect(dragHandle(WHOLE_PAGE, "right", 0.5, 0.5)).toEqual(WHOLE_PAGE);
    expect(dragHandle(WHOLE_PAGE, "left", 2, 0).left).toBeCloseTo(0.95);
  });

  it("moves as a whole without changing size", () => {
    const moved = dragFrame({ left: 0.2, top: 0.2, right: 0.6, bottom: 0.6 }, 0.9, -0.1);
    expect(moved.left).toBeCloseTo(0.6);
    expect(moved.right).toBeCloseTo(1);
    expect(moved.top).toBeCloseTo(0.1);
  });

  it("says what is trimmed", () => {
    expect(trimmed({ left: 0.1, top: 0, right: 0.75, bottom: 1 })).toEqual({ Top: "0%", Right: "25%", Bottom: "0%", Left: "10%" });
    expect(isWholePage(WHOLE_PAGE)).toBe(true);
  });
});
