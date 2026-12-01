import type { createClient } from "@/lib/supabase/client";

type Client = ReturnType<typeof createClient>;

/**
 * Plus grand n° de facture de vente déjà attribué. La numérotation est commune
 * aux factures de la page « Factures » (sales_invoices) et au registre du
 * dossier comptable (dossier_sales_invoices), stockés dans des tables séparées.
 */
export async function maxInvoiceNumber(supabase: Client): Promise<number> {
  const res = await Promise.all(
    ["sales_invoices", "dossier_sales_invoices"].map((table) =>
      supabase
        .from(table)
        .select("inv_number")
        .not("inv_number", "is", null)
        .order("inv_number", { ascending: false })
        .limit(1)
        .maybeSingle()
    )
  );
  return Math.max(0, ...res.map((r) => (r.data as { inv_number: number } | null)?.inv_number ?? 0));
}
