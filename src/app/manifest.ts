import type { MetadataRoute } from "next";

// Le logo tient dans la zone sûre « maskable » (cercle de 80 %) : mêmes fichiers pour les deux usages.
const icons = (["any", "maskable"] as const).flatMap((purpose) =>
  [192, 512].map((s) => ({ src: `/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose }))
);

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Maakoulatcom",
    short_name: "Maakoulatcom",
    description: "Suivi des ventes, fournisseurs et charges",
    lang: "fr",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#f5f4f3",
    icons,
  };
}
