/** How many pages stand side by side right now. */
export function columnsOf(grid: HTMLElement): number {
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
}

/** Where an arrow key leads in a grid, or undefined for any other key. */
export function nextPosition(key: string, position: number, count: number, columns: number): number | undefined {
  const moves: Record<string, number> = {
    ArrowLeft: position - 1,
    ArrowRight: position + 1,
    ArrowUp: position - columns < 0 ? position : position - columns,
    ArrowDown: position + columns >= count ? position : position + columns,
    Home: 0,
    End: count - 1,
  };
  const next = moves[key];
  return next === undefined ? undefined : Math.max(0, Math.min(count - 1, next));
}
