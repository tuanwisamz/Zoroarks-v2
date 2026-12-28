import type { Metadata } from "next";
import { ReorderTool } from "./ReorderTool";

export const metadata: Metadata = { title: "Reorder pages" };

export default function ReorderPagesPage() {
  return <ReorderTool />;
}
