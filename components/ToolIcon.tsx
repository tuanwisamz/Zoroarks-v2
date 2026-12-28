import type { ToolId } from "@/lib/tools";

const page = "M8 4h11l5 5v19H8zM19 4v5h5";
/** A page behind and a new file in front: used by tools that convert from PDF. */
const pageToFile = "M12 24H6V4h9l4 4v6M15 4v4h4M12 14h15v14H12z";

const paths: Record<ToolId, string> = {
  "word-to-pdf": `${page}M11.500 15l2 8 2.500-6 2.500 6 2-8`,
  "powerpoint-to-pdf": `${page}M11 14h10v7H11zM16 21v4M13.500 25h5`,
  "excel-to-pdf": `${page}M11 14h10v10H11zM11 19h10M16 14v10`,
  "pdf-to-word": `${pageToFile}M15 18l2 7 2.500-5 2.500 5 2-7`,
  "pdf-to-powerpoint": `${pageToFile}M16 25v-3M19.500 25v-7M23 25v-5`,
  "pdf-to-excel": `${pageToFile}M12 18.500h15M12 23h15M19.500 14v14`,
  "pdf-to-markdown": `${pageToFile}M18.500 17.500l-1.500 7M22.500 17.500l-1.500 7M16 19.750h8M15.500 22.500h8`,
  "image-converter": "M4 7h24v18H4zM4 21l7-7 6 6 4-4 7 6M23 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  merge: "M5 4h9v11H5zM18 4h9v11h-9zM9.500 15v4h13v-4M16 19v9M12.500 24.500L16 28l3.500-3.500",
  split: "M11 4h10v10H11zM16 14v4M9 21v-3h14v3M5 21h8v7H5zM19 21h8v7h-8z",
  "remove-pages": `${page}M12.500 15l7 7M19.500 15l-7 7`,
  "extract-pages": "M18 10V4H6v24h12v-6M12 16h15M23 12l4 4-4 4",
  "reorder-pages": "M5 4h9v13H5zM18 4h9v13h-9zM7 25h18M10 22l-3 3 3 3M22 22l3 3-3 3",
  rotate: "M10 13h12v15H10zM6 12A10.500 10.500 0 0 1 25 8M25.500 3v5.500H20",
  crop: "M9 3v20h20M3 9h20v20",
  compress: "M5 16h22M16 3v9M12.500 8.500L16 12l3.500-3.500M16 29v-9M12.500 23.500L16 20l3.500 3.500",
  repair: `${page}M8 18l4-2 3 4 4-4 5 3`,
  ocr: "M4 9V4h5M23 4h5v5M28 23v5h-5M9 28H4v-5M10 12h12M10 16h12M10 20h7",
  "page-numbers": `${page}M14 18l2.500-2v8M14 24h5`,
};

export function ToolIcon({ id }: { id: ToolId }) {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="var(--line)" strokeWidth="1.250" aria-hidden="true">
      <path d={paths[id]} />
    </svg>
  );
}
