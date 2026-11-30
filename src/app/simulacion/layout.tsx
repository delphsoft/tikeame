import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";

export const metadata: Metadata = pageMeta({
  title: "Simulación de comisiones",
  description: "Qué paga el público y qué le queda al organizador en Tickeame vs otras ticketeras.",
  path: "/simulacion",
});

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
