import type { Metadata } from "next";
import { RepairTool } from "./RepairTool";

export const metadata: Metadata = { title: "Repair PDFs" };

export default function RepairPage() {
  return <RepairTool />;
}
