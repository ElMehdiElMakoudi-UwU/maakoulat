import type { Product, PurchaseOrderItem } from "./types";

/** Ligne éditable d'un bon de commande. `productId` est null pour un article hors catalogue. */
export type EditLine = {
  productId: string | null;
  unit: string;
  designation: string;
  quantity: string;
  unit_price: string;
};

type SavedLine = Pick<PurchaseOrderItem, "unit" | "designation" | "quantity" | "unit_price">;

export const emptyLine = (): EditLine => ({ productId: null, unit: "", designation: "", quantity: "", unit_price: "" });

/** Ligne commandée : la seule qui figure dans le PDF, l'email et l'impression. */
export const isOrdered = (l: EditLine) => !!l.designation.trim() && !!parseFloat(l.quantity);

/**
 * Une ligne par produit du fournisseur, dans l'ordre reçu, reprenant les valeurs déjà enregistrées.
 * Les lignes enregistrées sans produit correspondant (hors catalogue, produit désactivé) suivent.
 */
export function buildLines(products: Product[], saved: SavedLine[] = []): EditLine[] {
  const rest = [...saved];
  const toLine = (s: SavedLine, productId: string | null): EditLine => ({
    productId,
    unit: s.unit ?? "",
    designation: s.designation,
    quantity: Number(s.quantity) ? String(s.quantity) : "",
    unit_price: String(s.unit_price),
  });
  const rows = products.map((p) => {
    const i = rest.findIndex((s) => s.designation === (p.name_fr || p.name) || s.designation === p.name);
    if (i >= 0) return toLine(rest.splice(i, 1)[0], p.id);
    return {
      productId: p.id,
      unit: p.unit ?? "",
      designation: p.name_fr || p.name,
      quantity: "",
      unit_price: String(p.purchase_price),
    };
  });
  return [...rows, ...rest.map((s) => toLine(s, null))];
}
