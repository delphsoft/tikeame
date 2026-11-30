import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta({
  title: "Simulación interna",
  description: "Uso interno Tickeame.",
  path: "/simulacion",
  index: false,
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
