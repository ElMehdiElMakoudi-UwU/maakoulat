// Palette catégorielle validée (data-viz skill) — ordre fixe, CVD-safe.
// On n'utilise que les 3 premiers slots (validés "all-pairs").
export const SERIES = {
  ca: "#cc8200", // or du logo, foncé pour le contraste — Chiffre d'affaires
  profit: "#3a74b8", // bleu — Bénéfice
  third: "#1f9968", // vert — 3e série éventuelle
};

// Couleurs par vendeur (assignées dans l'ordre fixe, jamais recyclées)
export const SELLER_HUES = ["#cc8200", "#3a74b8", "#b8406a", "#3b9b7a"];

// Statut (réservé — jamais réutilisé comme série)
export const STATUS = {
  good: "#008300",
  warning: "#eda100",
  critical: "#e34948",
};

// Variables CSS (globals.css) : suivent automatiquement le thème clair/sombre.
export const INK = {
  primary: "var(--ink-primary)",
  secondary: "var(--ink-secondary)",
  muted: "var(--ink-muted)",
  grid: "var(--ink-grid)",
  surface: "var(--surface)",
};
