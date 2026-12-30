import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Maakoulatcom Vendeur",
  description: "Ventes et crédits des clients",
  manifest: "/vendeur.webmanifest",
};

export default function VendeurLayout({ children }: { children: React.ReactNode }) {
  return children;
}
