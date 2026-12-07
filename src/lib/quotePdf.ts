import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { COMPANY } from "./company";

export interface QuoteLine {
  reference: string;
  designation: string;
  imageUrl: string | null;
}

export interface QuotePdfData {
  date: string;
  supplierName: string;
  intro: string;
  closing: string;
  lines: QuoteLine[];
}

export const DEFAULT_QUOTE_INTRO =
  "Madame, Monsieur,\n\nSuite à notre prise de contact, nous vous adressons une demande de devis pour les références suivantes :";
export const DEFAULT_QUOTE_CLOSING =
  "Merci de bien vouloir nous indiquer le prix unitaire hors taxes pour chaque référence.\n\n" +
  "Nous vous remercions par avance pour votre retour et restons à votre disposition pour toute précision.\n\nCordialement,";

type Img = { data: string; w: number; h: number };

/** Charge une image (URL publique) et la ré-encode en JPEG : jsPDF ne lit pas le WebP. */
export function loadImageJpeg(url: string): Promise<Img | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const ctx = c.getContext("2d")!;
        ctx.fillStyle = "#fff"; // fond blanc pour les PNG transparents
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        resolve({ data: c.toDataURL("image/jpeg", 0.85), w: c.width, h: c.height });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** PDF de la demande de devis : en-tête société, courrier, tableau Référence / Désignation / Image / Prix à remplir. */
export async function buildQuotePdf(
  data: QuotePdfData,
  logoDataUrl: string | null,
  company: typeof COMPANY = COMPANY
): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const red = [198, 40, 40] as const;
  const textW = pageW - 2 * margin;

  // --- En-tête (même style que le bon de commande) ---
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(...red);
  doc.text(company.name, margin, 20);
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, "JPEG", pageW - margin - 30, 8, 30, 21);
    } catch {
      /* logo optionnel */
    }
  }
  doc.setDrawColor(...red);
  doc.setLineWidth(0.6);
  doc.line(margin, 32, pageW - margin, 32);

  doc.setTextColor(20, 20, 20);
  doc.setFontSize(13);
  doc.text("DEMANDE DE DEVIS", margin, 42);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(90, 90, 90);
  doc.text(`Date : ${data.date}`, margin, 49);
  if (data.supplierName) doc.text(`À l'attention de : ${data.supplierName}`, pageW - margin, 49, { align: "right" });

  // --- Introduction ---
  doc.setTextColor(30, 30, 30);
  let y = 58;
  const intro = doc.splitTextToSize(data.intro, textW) as string[];
  doc.text(intro, margin, y);
  y += intro.length * 4.6 + 3;

  // --- Tableau ---
  const imgs = await Promise.all(data.lines.map((l) => (l.imageUrl ? loadImageJpeg(l.imageUrl) : null)));
  const withImages = imgs.some(Boolean);
  const imgCol = 2;
  const imgBox = 24; // mm

  autoTable(doc, {
    startY: y,
    head: [withImages ? ["Référence", "Désignation", "Image", "Prix unitaire HT"] : ["Référence", "Désignation", "Prix unitaire HT"]],
    body: data.lines.map((l) => (withImages ? [l.reference, l.designation, "", ""] : [l.reference, l.designation, ""])),
    styles: { fontSize: 9, cellPadding: 2, lineColor: [210, 210, 210], lineWidth: 0.1, valign: "middle" },
    headStyles: { fillColor: [...red], textColor: 255, fontStyle: "bold" },
    columnStyles: withImages
      ? { 0: { cellWidth: 32 }, 2: { cellWidth: imgBox + 4 }, 3: { cellWidth: 32 } }
      : { 0: { cellWidth: 36 }, 2: { cellWidth: 36 } },
    margin: { left: margin, right: margin, bottom: 26 },
    rowPageBreak: "avoid",
    // Seules les lignes avec image sont agrandies.
    didParseCell: (h) => {
      if (h.section === "body" && imgs[h.row.index]) h.cell.styles.minCellHeight = imgBox + 4;
    },
    didDrawCell: (h) => {
      if (!withImages || h.section !== "body" || h.column.index !== imgCol) return;
      const im = imgs[h.row.index];
      if (!im) return;
      // Image ajustée dans la cellule, proportions conservées.
      const s = Math.min(imgBox / im.w, imgBox / im.h);
      const w = im.w * s;
      const ih = im.h * s;
      doc.addImage(im.data, "JPEG", h.cell.x + (h.cell.width - w) / 2, h.cell.y + (h.cell.height - ih) / 2, w, ih);
    },
  });

  // --- Texte de fin + signature ---
  // @ts-expect-error lastAutoTable est ajouté par jspdf-autotable
  y = (doc.lastAutoTable?.finalY ?? y) + 8;
  doc.setFontSize(10);
  doc.setTextColor(30, 30, 30);
  const closing = doc.splitTextToSize(data.closing, textW) as string[];
  if (y + closing.length * 4.6 + 22 > pageH - 26) {
    doc.addPage();
    y = 20;
  }
  doc.text(closing, margin, y);
  y += closing.length * 4.6 + 6;
  doc.setFont("helvetica", "bold");
  doc.text(company.name, pageW - margin, y, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setTextColor(120, 120, 120);
  doc.text("Cachet et signature", pageW - margin, y + 5, { align: "right" });

  // --- Pied de page sur chaque page ---
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.setDrawColor(220, 220, 220);
    doc.line(margin, pageH - 20, pageW - margin, pageH - 20);
    doc.text(`Adresse : ${company.address}  .  Tél : ${company.tel}  .  Email : ${company.email}`, pageW / 2, pageH - 15, { align: "center" });
    doc.text(
      `RC : ${company.rc}  .  Patente : ${company.patente}  .  IF : ${company.if}  .  ICE : ${company.ice}`,
      pageW / 2,
      pageH - 11,
      { align: "center" }
    );
  }
  return doc;
}
