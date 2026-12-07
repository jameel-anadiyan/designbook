import { getDesignMetal, resolveDesignMediaUrls, type DesignViewRow } from '@/features/designs/queries';
import { STATUS_LABEL } from '@/lib/format';

export type CataloguePdfOptions = {
  designs: (DesignViewRow & { id: string })[];
  title: string;
  filterSummary?: string;
  showMrp: boolean;
  showOutlet: boolean;
  showMetalCategory: boolean;
  showBarcode: boolean;
  showNotes: boolean;
  onProgress?: (p: { stage: string; current: number; total: number }) => void;
};

export type ShopReportRow = {
  outletId: string;
  outletName: string;
  outletCode: string;
  isHeadOffice: boolean;
  active: boolean;
  totalActive: number;
  available: number;
  onHold: number;
  requested: number;
  inTransfer: number;
  sold: number;
  totalAll: number;
  stockValue: number;
  byCategory: { name: string; count: number }[];
};

const TEAL_DARK: [number, number, number] = [12, 59, 64]; // #0c3b40
const TEAL_PRIMARY: [number, number, number] = [1, 116, 128]; // #017480
const TEAL_SOFT: [number, number, number] = [244, 250, 250]; // #f4fafa
const TEAL_LINE: [number, number, number] = [207, 227, 230]; // #cfe3e6
const INK_SOFT: [number, number, number] = [53, 93, 98]; // #355d62
const INK_FAINT: [number, number, number] = [101, 138, 143]; // #658a8f

const inrNumber = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inrNumber2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function formatPdfMoney(n: number | null | undefined, decimals = false): string {
  if (n == null || !Number.isFinite(Number(n))) return 'Rs. 0';
  return `Rs. ${(decimals ? inrNumber2 : inrNumber).format(Number(n))}`;
}

function formatPdfDate(v?: string | Date | null): string {
  const d = v ? new Date(v) : new Date();
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

function sanitizeFilename(s: string): string {
  const clean = s
    .trim()
    .replace(/[^a-zA-Z0-9-_ ]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return clean || 'SWA-Design-Book';
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

type LoadedImage = {
  dataUrl: string;
  width: number;
  height: number;
};

async function fetchImageAsJpegDataUrl(url: string, maxSide: number): Promise<LoadedImage | null> {
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = (e) => reject(e);
        el.src = objUrl;
      });

      const natW = img.naturalWidth || maxSide;
      const natH = img.naturalHeight || maxSide;
      const scale = Math.min(1, maxSide / Math.max(natW, natH));
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      return { dataUrl: canvas.toDataURL('image/jpeg', 0.9), width: w, height: h };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  } catch {
    return null;
  }
}

async function loadImagesWithPool(
  paths: (string | null | undefined)[],
  signedMap: Record<string, string>,
  maxSide: number,
  onStep?: (done: number, total: number) => void,
): Promise<Map<string, LoadedImage>> {
  const uniquePaths = Array.from(new Set(paths.filter((p): p is string => Boolean(p && signedMap[p]))));
  const out = new Map<string, LoadedImage>();
  const total = uniquePaths.length;
  if (total === 0) return out;

  let nextIdx = 0;
  let completed = 0;
  const concurrency = Math.min(6, total);

  const worker = async () => {
    while (nextIdx < total) {
      const i = nextIdx++;
      const path = uniquePaths[i];
      const url = signedMap[path];
      if (url) {
        const loaded = await fetchImageAsJpegDataUrl(url, maxSide);
        if (loaded) out.set(path, loaded);
      }
      completed++;
      onStep?.(completed, total);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return out;
}

/**
 * Generates an A4 catalogue PDF with strictly ONE design (thumbnail image only + full item details)
 * on each page.
 */
export async function generateCataloguePdf(opts: CataloguePdfOptions): Promise<void> {
  const {
    designs,
    title,
    filterSummary,
    showMrp,
    showOutlet,
    showMetalCategory,
    showBarcode,
    showNotes,
    onProgress,
  } = opts;

  if (designs.length === 0) {
    throw new Error('No designs selected to export.');
  }

  onProgress?.({ stage: 'Preparing thumbnail links…', current: 0, total: designs.length });
  // Only fetch the thumbnail image for every design
  const thumbPaths = designs.map((d) => d.thumb_path).filter((p): p is string => Boolean(p));
  const signedMap = await resolveDesignMediaUrls(thumbPaths);

  const imgMap = await loadImagesWithPool(thumbPaths, signedMap, 1200, (done, total) => {
    onProgress?.({ stage: `Loading thumbnails (${done} of ${total})…`, current: done, total });
  });

  onProgress?.({ stage: 'Building PDF document…', current: designs.length, total: designs.length });
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

  const pageW = doc.internal.pageSize.getWidth(); // 210 mm
  const pageH = doc.internal.pageSize.getHeight(); // 297 mm
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182 mm
  const headerH = 24;
  const footerH = 12;

  const docTitle = title.trim() || 'SWA Diamonds Catalogue';
  const dateLabel = formatPdfDate();
  const totalPages = designs.length;

  designs.forEach((d, idx) => {
    if (idx > 0) doc.addPage();
    const pageNum = idx + 1;

    // 1. Header bar
    doc.setFillColor(...TEAL_PRIMARY);
    doc.rect(0, 0, pageW, 3.2, 'F');

    doc.setFillColor(...TEAL_SOFT);
    doc.rect(0, 3.2, pageW, headerH - 3.2, 'F');
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.3);
    doc.line(0, headerH, pageW, headerH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...TEAL_PRIMARY);
    doc.text('SWA DIAMONDS  ·  DESIGN BOOK', marginX, 9.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...TEAL_DARK);
    doc.text(doc.splitTextToSize(docTitle, contentW - 52)[0] ?? docTitle, marginX, 16.5);

    if (filterSummary) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...INK_SOFT);
      const summaryLine = doc.splitTextToSize(filterSummary, contentW - 52)[0] ?? filterSummary;
      doc.text(summaryLine, marginX, 21.3);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...TEAL_DARK);
    doc.text(`Design ${pageNum} of ${totalPages}`, pageW - marginX, 11.8, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_SOFT);
    doc.text(dateLabel, pageW - marginX, 17, { align: 'right' });

    // 2. Large Thumbnail Frame (1 image per page, aspect-ratio preserved)
    const imgFrameTop = headerH + 8;
    const imgFrameH = 148;
    const imgFrameW = contentW;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX, imgFrameTop, imgFrameW, imgFrameH, 4, 4, 'FD');

    const loaded = d.thumb_path ? imgMap.get(d.thumb_path) : undefined;
    if (loaded) {
      const pad = 4;
      const maxW = imgFrameW - pad * 2;
      const maxH = imgFrameH - pad * 2;
      const ratio = Math.min(maxW / loaded.width, maxH / loaded.height);
      const drawW = loaded.width * ratio;
      const drawH = loaded.height * ratio;
      const drawX = marginX + (imgFrameW - drawW) / 2;
      const drawY = imgFrameTop + (imgFrameH - drawH) / 2;
      try {
        doc.addImage(loaded.dataUrl, 'JPEG', drawX, drawY, drawW, drawH, undefined, 'FAST');
      } catch {
        // ignore bad image decode
      }
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(...INK_FAINT);
      doc.text('Thumbnail unavailable', pageW / 2, imgFrameTop + imgFrameH / 2, { align: 'center' });
    }

    // Status pill at top-right of thumbnail frame
    const statusText = STATUS_LABEL[d.status ?? 'available'] ?? 'Available';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    const pillW = doc.getTextWidth(statusText) + 8;
    const pillH = 6.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(marginX + imgFrameW - pillW - 4, imgFrameTop + 4, pillW, pillH, 2, 2, 'FD');
    doc.setTextColor(...TEAL_PRIMARY);
    doc.text(statusText, marginX + imgFrameW - pillW / 2 - 4, imgFrameTop + 4 + 4.5, { align: 'center' });

    // 3. Item Details Card (matching DesignDetailPage fields)
    const detailTop = imgFrameTop + imgFrameH + 7;
    const detailH = pageH - footerH - detailTop - 4;
    const detailPad = 7;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.4);
    doc.roundedRect(marginX, detailTop, contentW, detailH, 4, 4, 'FD');

    let y = detailTop + detailPad + 2;
    const leftX = marginX + detailPad;
    const rightX = marginX + contentW - detailPad;
    const innerW = contentW - detailPad * 2;
    const metal = getDesignMetal(d);

    // Eyebrow: Category · Metal type
    if (showMetalCategory) {
      const eyebrow = [d.category_name, metal].filter(Boolean).join('  ·  ');
      if (eyebrow) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(...TEAL_PRIMARY);
        doc.text(eyebrow.toUpperCase(), leftX, y);
        y += 6.5;
      }
    }

    // SKU (left) + MRP (right)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(...TEAL_DARK);
    doc.text(d.sku ?? '—', leftX, y);

    if (showMrp) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(17);
      doc.setTextColor(...TEAL_PRIMARY);
      doc.text(formatPdfMoney(d.mrp, true), rightX, y, { align: 'right' });
    }

    y += 5.5;

    // Barcode line right under SKU (same as DesignDetailPage)
    if (showBarcode && d.barcode) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(...INK_SOFT);
      doc.text(`Barcode: ${d.barcode}`, leftX, y);
      y += 5.5;
    }

    // Divider line
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.3);
    doc.line(leftX, y, rightX, y);
    y += 6.5;

    // 2-column detail grid (same fields as DesignDetailPage)
    const detailPairs: { label: string; value: string }[] = [];
    if (showMetalCategory) {
      detailPairs.push({ label: 'METAL TYPE', value: metal ?? '—' });
      detailPairs.push({ label: 'CATEGORY', value: d.category_name ?? '—' });
    }
    if (showOutlet) {
      const currOutlet = d.outlet_name
        ? `${d.outlet_name}${d.outlet_code ? ` (${d.outlet_code})` : ''}`
        : '—';
      detailPairs.push({ label: 'CURRENT OUTLET', value: currOutlet });
      detailPairs.push({ label: 'ORIGIN OUTLET', value: d.origin_outlet_name ?? currOutlet });
    }
    detailPairs.push({ label: 'STATUS', value: statusText });
    detailPairs.push({
      label: 'UPLOADED',
      value: d.created_at ? formatPdfDate(d.created_at) : '—',
    });

    const colW = (innerW - 8) / 2;
    for (let i = 0; i < detailPairs.length; i += 2) {
      const leftItem = detailPairs[i];
      const rightItem = detailPairs[i + 1];

      if (y + 10 > detailTop + detailH - 4) break;

      if (leftItem) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...INK_FAINT);
        doc.text(leftItem.label, leftX, y);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...TEAL_DARK);
        doc.text(doc.splitTextToSize(leftItem.value, colW)[0] ?? leftItem.value, leftX, y + 4.8);
      }

      if (rightItem) {
        const col2X = leftX + colW + 8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...INK_FAINT);
        doc.text(rightItem.label, col2X, y);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...TEAL_DARK);
        doc.text(doc.splitTextToSize(rightItem.value, colW)[0] ?? rightItem.value, col2X, y + 4.8);
      }

      y += 11.5;
    }

    // Notes callout box (if present and enabled)
    if (showNotes && d.notes) {
      const remainingH = detailTop + detailH - detailPad - y;
      if (remainingH >= 12) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        const noteLines = doc.splitTextToSize(d.notes, innerW - 8) as string[];
        const maxLines = Math.max(1, Math.floor((remainingH - 8) / 4.4));
        const clipped = noteLines.slice(0, maxLines);
        const boxH = Math.min(remainingH, 8.5 + clipped.length * 4.4);

        doc.setFillColor(...TEAL_SOFT);
        doc.setDrawColor(...TEAL_LINE);
        doc.setLineWidth(0.25);
        doc.roundedRect(leftX, y, innerW, boxH, 2.5, 2.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...TEAL_PRIMARY);
        doc.text('NOTES', leftX + 4, y + 4.8);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(...TEAL_DARK);
        let ny = y + 9.2;
        for (const ln of clipped) {
          doc.text(ln, leftX + 4, ny);
          ny += 4.4;
        }
      }
    }

    // 4. Footer
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - footerH, pageW - marginX, pageH - footerH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...INK_FAINT);
    doc.text('SWA Diamonds · Exclusive Design Book', marginX, pageH - 5.8);
    doc.text(`Page ${pageNum} of ${totalPages}`, pageW - marginX, pageH - 5.8, { align: 'right' });
  });

  doc.save(`${sanitizeFilename(docTitle)}-${todayIso()}.pdf`);
}

export async function generateShopReportPdf(options: {
  rows: ShopReportRow[];
  filterLabel: string;
}): Promise<void> {
  const { rows, filterLabel } = options;
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const contentW = pageW - marginX * 2;
  const dateLabel = formatPdfDate();

  const totals = rows.reduce(
    (acc, r) => ({
      active: acc.active + r.totalActive,
      available: acc.available + r.available,
      onHold: acc.onHold + r.onHold,
      inTransfer: acc.inTransfer + r.requested + r.inTransfer,
      sold: acc.sold + r.sold,
      all: acc.all + r.totalAll,
      value: acc.value + r.stockValue,
    }),
    { active: 0, available: 0, onHold: 0, inTransfer: 0, sold: 0, all: 0, value: 0 },
  );

  let y = 0;
  let pageNum = 1;

  const drawPageHeader = () => {
    doc.setFillColor(...TEAL_PRIMARY);
    doc.rect(0, 0, pageW, 3.2, 'F');
    doc.setFillColor(...TEAL_SOFT);
    doc.rect(0, 3.2, pageW, 21.8, 'F');
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.3);
    doc.line(0, 25, pageW, 25);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...TEAL_PRIMARY);
    doc.text('SWA DIAMONDS  ·  DESIGN BOOK REPORTS', marginX, 9.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...TEAL_DARK);
    doc.text('Shop-wise Design Stock Report', marginX, 16.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_SOFT);
    doc.text(filterLabel, marginX, 21.5);
    doc.text(`Generated ${dateLabel}`, pageW - marginX, 16.5, { align: 'right' });
    doc.text(`${rows.length} Shops`, pageW - marginX, 21.5, { align: 'right' });
    y = 32;
  };

  const drawFooter = (p: number, totalP: number) => {
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageH - 11, pageW - marginX, pageH - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...INK_FAINT);
    doc.text('SWA Diamonds · Shop Design Count Report', marginX, pageH - 5.5);
    doc.text(`Page ${p} of ${totalP}`, pageW - marginX, pageH - 5.5, { align: 'right' });
  };

  const colX = {
    shop: marginX + 2,
    active: marginX + 78,
    avail: marginX + 98,
    hold: marginX + 116,
    transfer: marginX + 134,
    sold: marginX + 150,
    value: pageW - marginX - 2,
  };

  const drawTableHeader = () => {
    doc.setFillColor(...TEAL_PRIMARY);
    doc.roundedRect(marginX, y, contentW, 8.5, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('Shop / Outlet', colX.shop, y + 5.6);
    doc.text('In Stock', colX.active, y + 5.6, { align: 'right' });
    doc.text('Avail.', colX.avail, y + 5.6, { align: 'right' });
    doc.text('Hold', colX.hold, y + 5.6, { align: 'right' });
    doc.text('Transfer', colX.transfer, y + 5.6, { align: 'right' });
    doc.text('Sold', colX.sold, y + 5.6, { align: 'right' });
    doc.text('Stock Value', colX.value, y + 5.6, { align: 'right' });
    y += 10;
  };

  drawPageHeader();

  // Summary strip on page 1
  const boxW = (contentW - 9) / 4;
  const kpis = [
    { label: 'Total Shops', val: String(rows.length) },
    { label: 'Designs in Stock', val: inrNumber.format(totals.active) },
    { label: 'Available Now', val: inrNumber.format(totals.available) },
    { label: 'Total Stock Value', val: formatPdfMoney(totals.value) },
  ];
  kpis.forEach((k, i) => {
    const bx = marginX + i * (boxW + 3);
    doc.setFillColor(...TEAL_SOFT);
    doc.setDrawColor(...TEAL_LINE);
    doc.setLineWidth(0.3);
    doc.roundedRect(bx, y, boxW, 15, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...INK_SOFT);
    doc.text(k.label, bx + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...TEAL_DARK);
    doc.text(k.val, bx + 3, y + 12);
  });
  y += 21;

  drawTableHeader();

  rows.forEach((row, idx) => {
    if (y > pageH - 24) {
      doc.addPage();
      pageNum++;
      drawPageHeader();
      drawTableHeader();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(...TEAL_SOFT);
      doc.rect(marginX, y - 0.5, contentW, 8.2, 'F');
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEAL_DARK);
    const nameLabel = `${row.outletName} (${row.outletCode})`;
    doc.text(doc.splitTextToSize(nameLabel, 64)[0] ?? nameLabel, colX.shop, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...TEAL_PRIMARY);
    doc.text(inrNumber.format(row.totalActive), colX.active, y + 5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...INK_SOFT);
    doc.text(inrNumber.format(row.available), colX.avail, y + 5, { align: 'right' });
    doc.text(inrNumber.format(row.onHold), colX.hold, y + 5, { align: 'right' });
    doc.text(inrNumber.format(row.requested + row.inTransfer), colX.transfer, y + 5, { align: 'right' });
    doc.text(inrNumber.format(row.sold), colX.sold, y + 5, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...TEAL_DARK);
    doc.text(formatPdfMoney(row.stockValue), colX.value, y + 5, { align: 'right' });

    y += 8.2;
  });

  // Grand total row
  if (y > pageH - 22) {
    doc.addPage();
    pageNum++;
    drawPageHeader();
  }
  doc.setFillColor(230, 243, 244);
  doc.setDrawColor(...TEAL_PRIMARY);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y + 1, contentW, 9, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...TEAL_DARK);
  doc.text('Total across all shops', colX.shop, y + 6.8);
  doc.text(inrNumber.format(totals.active), colX.active, y + 6.8, { align: 'right' });
  doc.text(inrNumber.format(totals.available), colX.avail, y + 6.8, { align: 'right' });
  doc.text(inrNumber.format(totals.onHold), colX.hold, y + 6.8, { align: 'right' });
  doc.text(inrNumber.format(totals.inTransfer), colX.transfer, y + 6.8, { align: 'right' });
  doc.text(inrNumber.format(totals.sold), colX.sold, y + 6.8, { align: 'right' });
  doc.text(formatPdfMoney(totals.value), colX.value, y + 6.8, { align: 'right' });

  for (let p = 1; p <= pageNum; p++) {
    doc.setPage(p);
    drawFooter(p, pageNum);
  }

  doc.save(`SWA-Shop-Design-Report-${todayIso()}.pdf`);
}
