import type { Metadata } from "next";
import { RemoveTool } from "./RemoveTool";

export const metadata: Metadata = { title: "Remove pages" };

export default function RemovePagesPage() {
  return <RemoveTool />;
}
