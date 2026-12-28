/** "report.pdf" and "merged" become "report-merged.pdf". */
export function resultName(original: string, action: string, extension = "pdf"): string {
  const dot = original.lastIndexOf(".");
  const base = dot > 0 ? original.slice(0, dot) : original;
  return `${base || "file"}-${action}.${extension}`;
}

/** Adds a number to repeated names. Upper and lower case count as equal, as on Windows. */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ending = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let number = 1; used.has(candidate.toLowerCase()); number++) candidate = `${base} (${number})${ending}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
