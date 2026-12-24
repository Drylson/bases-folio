import type {
	GanttLayout,
	NormalizedDataset,
	PdfOrientation,
	PdfPageSize,
	ReportExportOptions,
	StatusTone,
} from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "../gantt/date-parser";
import { buildGanttLayout } from "../gantt/layout";

const encoder = new TextEncoder();

// CP1252 / WinAnsi mapping for characters outside ISO-8859-1 (0x80–0x9F range).
const WIN_ANSI_EXTRA = new Map<number, number>([
	[0x20ac, 0x80], // €
	[0x201a, 0x82], // ‚
	[0x0192, 0x83], // ƒ
	[0x201e, 0x84], // „
	[0x2026, 0x85], // …
	[0x2020, 0x86], // †
	[0x2021, 0x87], // ‡
	[0x02c6, 0x88], // ˆ
	[0x2030, 0x89], // ‰
	[0x0160, 0x8a], // Š
	[0x2039, 0x8b], // ‹
	[0x0152, 0x8c], // Œ
	[0x017d, 0x8e], // Ž
	[0x2018, 0x91], // ‘
	[0x2019, 0x92], // ’
	[0x201c, 0x93], // “
	[0x201d, 0x94], // ”
	[0x2022, 0x95], // •
	[0x2013, 0x96], // –
	[0x2014, 0x97], // —
	[0x02dc, 0x98], // ˜
	[0x2122, 0x99], // ™
	[0x0161, 0x9a], // š
	[0x203a, 0x9b], // ›
	[0x0153, 0x9c], // œ
	[0x017e, 0x9e], // ž
	[0x0178, 0x9f], // Ÿ
]);

export function toWinAnsiByte(codePoint: number): number {
	if (codePoint >= 0x20 && codePoint <= 0x7e) {
		return codePoint;
	}
	if (codePoint >= 0xa0 && codePoint <= 0xff) {
		return codePoint;
	}
	const extra = WIN_ANSI_EXTRA.get(codePoint);
	if (extra !== undefined) {
		return extra;
	}
	if (codePoint === 0x2192) {
		// → fallback
		return 0x2d; // '-'
	}
	return 0x3f; // '?'
}

/**
 * Escapes a JavaScript string into an ASCII-safe PDF literal string using
 * WinAnsiEncoding octal escapes for bytes >= 0x80 (supports áéíóúñü¿¡€).
 */
export function pdfLiteral(text: string): string {
	let out = "(";
	for (const ch of text) {
		const cp = ch.codePointAt(0) ?? 0x3f;
		if (cp === 0x0a || cp === 0x0d || cp === 0x09) {
			out += " ";
			continue;
		}
		const b = toWinAnsiByte(cp);
		if (b === 0x28 || b === 0x29 || b === 0x5c) {
			out += `\\${String.fromCharCode(b)}`;
		} else if (b >= 0x20 && b <= 0x7e) {
			out += String.fromCharCode(b);
		} else {
			out += `\\${b.toString(8).padStart(3, "0")}`;
		}
	}
	out += ")";
	return out;
}

function rgb(hex: string): string {
	const cleaned = hex.replace("#", "");
	const r = Number.parseInt(cleaned.slice(0, 2), 16) / 255;
	const g = Number.parseInt(cleaned.slice(2, 4), 16) / 255;
	const b = Number.parseInt(cleaned.slice(4, 6), 16) / 255;
	return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

function num(n: number): string {
	return n.toFixed(2);
}

function approxCharWidth(fontSize: number, bold: boolean): number {
	return fontSize * (bold ? 0.56 : 0.51);
}

function truncateToWidth(text: string, maxWidthPt: number, fontSize: number, bold = false): string {
	const clean = text.replace(/\r?\n/g, " ").trim();
	const charW = approxCharWidth(fontSize, bold);
	const maxChars = Math.max(2, Math.floor(maxWidthPt / charW));
	if (clean.length <= maxChars) {
		return clean;
	}
	return `${clean.slice(0, Math.max(1, maxChars - 1))}…`;
}

function getPageDimensions(
	size: PdfPageSize,
	orientation: PdfOrientation,
): { width: number; height: number } {
	const base = size === "letter" ? { w: 612, h: 792 } : { w: 595.28, h: 841.89 };
	return orientation === "landscape"
		? { width: base.h, height: base.w }
		: { width: base.w, height: base.h };
}

function toneColors(tone: StatusTone): { fill: string; progress: string } {
	switch (tone) {
		case "done":
			return { fill: "#86efac", progress: "#059669" };
		case "in-progress":
			return { fill: "#a5b4fc", progress: "#4f46e5" };
		case "blocked":
			return { fill: "#fcd34d", progress: "#d97706" };
		case "overdue":
			return { fill: "#fca5a5", progress: "#dc2626" };
		default:
			return { fill: "#cbd5e1", progress: "#64748b" };
	}
}

class PdfPageCanvas {
	private ops: string[] = [];
	public readonly height: number;
	public readonly width: number;

	constructor(width: number, height: number) {
		this.width = width;
		this.height = height;
	}

	// Converts top-down y to PDF bottom-up y.
	private py(topY: number): number {
		return this.height - topY;
	}

	fillRect(x: number, topY: number, w: number, h: number, hexColor: string): void {
		this.ops.push(`${rgb(hexColor)} rg ${num(x)} ${num(this.py(topY + h))} ${num(w)} ${num(h)} re f`);
	}

	strokeRect(x: number, topY: number, w: number, h: number, hexColor: string, lineWidth = 0.6): void {
		this.ops.push(
			`${num(lineWidth)} w ${rgb(hexColor)} RG ${num(x)} ${num(this.py(topY + h))} ${num(w)} ${num(h)} re S`,
		);
	}

	line(
		x1: number,
		topY1: number,
		x2: number,
		topY2: number,
		hexColor: string,
		lineWidth = 0.5,
		dashed = false,
	): void {
		const dashCmd = dashed ? "[3 2] 0 d " : "[] 0 d ";
		this.ops.push(
			`${dashCmd}${num(lineWidth)} w ${rgb(hexColor)} RG ${num(x1)} ${num(this.py(topY1))} m ${num(x2)} ${num(this.py(topY2))} l S [] 0 d`,
		);
	}

	diamond(cx: number, topCy: number, radius: number, hexColor: string): void {
		const y = this.py(topCy);
		this.ops.push(
			`${rgb(hexColor)} rg ${num(cx)} ${num(y + radius)} m ${num(cx + radius)} ${num(y)} l ${num(cx)} ${num(y - radius)} l ${num(cx - radius)} ${num(y)} l h f`,
		);
	}

	text(
		x: number,
		topBaselineY: number,
		content: string,
		fontSize: number,
		hexColor: string,
		bold = false,
	): void {
		const font = bold ? "/F2" : "/F1";
		this.ops.push(
			`BT ${font} ${num(fontSize)} Tf ${rgb(hexColor)} rg 1 0 0 1 ${num(x)} ${num(this.py(topBaselineY))} Tm ${pdfLiteral(content)} Tj ET`,
		);
	}

	buildStream(): string {
		return this.ops.join("\n");
	}
}

function drawGanttSection(
	canvas: PdfPageCanvas,
	layout: GanttLayout,
	startX: number,
	startY: number,
	availableWidth: number,
	maxHeight: number,
	locale: ReportExportOptions["locale"],
): number {
	const headerH = 22;
	const rowH = 16;
	const maxBars = Math.max(1, Math.floor((maxHeight - headerH - 18) / rowH));
	const bars = layout.bars.slice(0, maxBars);
	const labelW = Math.min(165, availableWidth * 0.28);
	const chartW = availableWidth - labelW;
	const totalDays = Math.max(
		1,
		(layout.maxDate.getTime() - layout.minDate.getTime()) / 86_400_000 + 1,
	);
	const boxHeight = headerH + bars.length * rowH + 6;

	// Heading
	canvas.text(startX, startY - 6, t(locale, "reportTimelineHeading"), 11, "#0f172a", true);

	// Frame & header
	canvas.fillRect(startX, startY, availableWidth, headerH, "#1e293b");
	canvas.text(startX + 6, startY + 14, t(locale, "reportColItem"), 8, "#f8fafc", true);

	// Axis ticks (limit density so labels never collide)
	const step = Math.max(1, Math.ceil(layout.ticks.length / 8));
	for (let i = 0; i < layout.ticks.length; i += 1) {
		const tick = layout.ticks[i];
		if (!tick) continue;
		const frac = (tick.date.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
		if (frac < 0 || frac > 1) continue;
		const tx = startX + labelW + frac * chartW;
		canvas.line(tx, startY + headerH, tx, startY + boxHeight, "#e2e8f0", 0.4);
		if (i % step === 0) {
			canvas.text(tx + 3, startY + 14, tick.label, 7.2, "#cbd5e1", false);
		}
	}

	// Rows and bars
	bars.forEach((bar, idx) => {
		const ry = startY + headerH + idx * rowH;
		if (idx % 2 === 1) {
			canvas.fillRect(startX, ry, availableWidth, rowH, "#f8fafc");
		}
		canvas.line(startX, ry + rowH, startX + availableWidth, ry + rowH, "#e2e8f0", 0.35);
		canvas.text(
			startX + 6,
			ry + 11,
			truncateToWidth(bar.label, labelW - 12, 7.5),
			7.5,
			"#0f172a",
		);

		const startFrac = (bar.startDate.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
		const endFrac =
			((bar.endDate.getTime() - layout.minDate.getTime()) / 86_400_000 + 1) / totalDays;
		const bx = startX + labelW + Math.max(0, startFrac) * chartW;
		const bw = Math.max(4, Math.min(1, endFrac) * chartW - Math.max(0, startFrac) * chartW);
		const colors = toneColors(bar.statusTone);

		if (bar.isMilestone) {
			canvas.diamond(bx + 4, ry + rowH / 2, 4.2, colors.progress);
		} else {
			const barY = ry + 3.5;
			const barH = rowH - 7;
			canvas.fillRect(bx, barY, bw, barH, colors.fill);
			if (bar.progress > 0) {
				canvas.fillRect(bx, barY, Math.max(2, (bw * bar.progress) / 100), barH, colors.progress);
			}
		}
	});

	// Divider & Today line
	canvas.line(startX + labelW, startY, startX + labelW, startY + boxHeight, "#94a3b8", 0.7);
	const todayFrac =
		(layout.todayDate.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
	if (todayFrac >= 0 && todayFrac <= 1) {
		const todayX = startX + labelW + todayFrac * chartW;
		canvas.line(todayX, startY + headerH, todayX, startY + boxHeight, "#dc2626", 0.9, true);
	}
	canvas.strokeRect(startX, startY, availableWidth, boxHeight, "#cbd5e1", 0.6);
	return startY + boxHeight;
}

function drawTableHeader(
	canvas: PdfPageCanvas,
	columns: NormalizedDataset["columns"],
	colWidths: number[],
	startX: number,
	topY: number,
	totalWidth: number,
	headerHeight: number,
): void {
	canvas.fillRect(startX, topY, totalWidth, headerHeight, "#1e293b");
	let cx = startX;
	columns.forEach((col, i) => {
		const w = colWidths[i] ?? 60;
		canvas.text(cx + 5, topY + headerHeight - 6, truncateToWidth(col.label, w - 10, 7.8, true), 7.8, "#ffffff", true);
		cx += w;
	});
}

function assemblePdfBinary(pageStreams: string[], width: number, height: number): Uint8Array {
	const chunks: Uint8Array[] = [];
	const offsets: number[] = [0]; // Object 0 is free
	let cursor = 0;

	const pushAscii = (str: string) => {
		const bytes = encoder.encode(str);
		chunks.push(bytes);
		cursor += bytes.length;
	};

	const startObj = (objNum: number) => {
		offsets[objNum] = cursor;
		pushAscii(`${objNum} 0 obj\n`);
	};

	pushAscii("%PDF-1.4\n");
	const binaryComment = new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
	chunks.push(binaryComment);
	cursor += binaryComment.length;

	// Reserve object numbering:
	// 1 = Catalog, 2 = Pages, 3 = Font Helvetica, 4 = Font Helvetica-Bold
	// For each page i: content stream = 5 + i*2, page dict = 6 + i*2
	const pageObjNums: number[] = [];
	for (let i = 0; i < pageStreams.length; i += 1) {
		pageObjNums.push(6 + i * 2);
	}

	startObj(1);
	pushAscii("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

	startObj(2);
	pushAscii(
		`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageStreams.length} >>\nendobj\n`,
	);

	startObj(3);
	pushAscii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n");

	startObj(4);
	pushAscii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n");

	for (let i = 0; i < pageStreams.length; i += 1) {
		const streamText = pageStreams[i] ?? "";
		const streamBytes = encoder.encode(streamText);
		const contentNum = 5 + i * 2;
		const pageNum = 6 + i * 2;

		startObj(contentNum);
		pushAscii(`<< /Length ${streamBytes.length} >>\nstream\n`);
		chunks.push(streamBytes);
		cursor += streamBytes.length;
		pushAscii("\nendstream\nendobj\n");

		startObj(pageNum);
		pushAscii(
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`,
		);
	}

	const xrefOffset = cursor;
	const totalObjects = 4 + pageStreams.length * 2 + 1;
	pushAscii(`xref\n0 ${totalObjects}\n`);
	pushAscii("0000000000 65535 f \n");
	for (let i = 1; i < totalObjects; i += 1) {
		const off = offsets[i] ?? 0;
		pushAscii(`${String(off).padStart(10, "0")} 00000 n \n`);
	}
	pushAscii(
		`trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
	);

	const out = new Uint8Array(cursor);
	let pos = 0;
	for (const chunk of chunks) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	return out;
}

/**
 * Pure TypeScript vector PDF 1.4 report generator.
 * Works identically on desktop, iOS, and Android with zero external dependencies.
 */
export function buildPdfReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): Uint8Array {
	const { locale } = options;
	const { width, height } = getPageDimensions(options.pageSize, options.orientation);
	const margin = 32;
	const contentW = width - margin * 2;
	const footerY = height - 22;
	const bottomLimit = height - 38;
	const rowHeight = 16;
	const tableHeaderHeight = 18;

	const layout = buildGanttLayout(dataset, {
		scale: options.zoomScale,
		locale,
		highlightOverdue: options.highlightOverdue,
		today: options.today,
	});
	const { kpis } = layout;
	const title = options.title.trim() || dataset.title;
	const subtitle = options.subtitle.trim();
	const footerText = options.footer.trim() || t(locale, "reportFooterDefault");
	const generatedStr = formatIsoDate(dataset.generatedAt);

	const pages: PdfPageCanvas[] = [];
	const page1 = new PdfPageCanvas(width, height);
	pages.push(page1);

	// Hero banner
	const bannerH = subtitle ? 62 : 48;
	page1.fillRect(0, 0, width, bannerH, "#0f172a");
	page1.text(margin, 26, truncateToWidth(title, contentW - 120, 17, true), 17, "#ffffff", true);
	if (subtitle) {
		page1.text(margin, 44, truncateToWidth(subtitle, contentW - 120, 9.5), 9.5, "#cbd5e1");
	}
	page1.text(width - margin - 115, 24, `${t(locale, "reportGeneratedOn")}`, 7, "#94a3b8");
	page1.text(width - margin - 115, 36, generatedStr, 9, "#e2e8f0", true);

	// KPI Strip
	const kpiY = bannerH + 14;
	const kpiH = 38;
	const kpiGap = 8;
	const kpiItems: Array<{ label: string; value: string; accent?: string }> = [
		{ label: t(locale, "kpiTotal"), value: String(kpis.totalItems) },
		{ label: t(locale, "kpiCompleted"), value: String(kpis.completedItems), accent: "#059669" },
		{ label: t(locale, "kpiInProgress"), value: String(kpis.inProgressItems), accent: "#4f46e5" },
		{ label: t(locale, "kpiOverdue"), value: String(kpis.overdueItems), accent: kpis.overdueItems > 0 ? "#dc2626" : "#0f172a" },
		{ label: t(locale, "kpiAvgProgress"), value: `${kpis.averageProgress}%` },
	];
	const kpiW = (contentW - kpiGap * (kpiItems.length - 1)) / kpiItems.length;
	kpiItems.forEach((item, idx) => {
		const kx = margin + idx * (kpiW + kpiGap);
		page1.fillRect(kx, kpiY, kpiW, kpiH, "#f8fafc");
		page1.strokeRect(kx, kpiY, kpiW, kpiH, "#cbd5e1", 0.5);
		page1.text(kx + 8, kpiY + 13, truncateToWidth(item.label, kpiW - 16, 7), 7, "#64748b");
		page1.text(kx + 8, kpiY + 30, item.value, 14, item.accent ?? "#0f172a", true);
	});

	let yCursor = kpiY + kpiH + 22;

	// Vector Gantt chart on page 1 if scheduled items exist
	if (layout.bars.length > 0) {
		const maxGanttH = Math.min(230, (height - yCursor - 80) * 0.62);
		if (maxGanttH > 60) {
			yCursor = drawGanttSection(page1, layout, margin, yCursor, contentW, maxGanttH, locale) + 22;
		}
	}

	// Table section across as many pages as needed with repeating column headers
	const columns = dataset.columns.length > 0
		? dataset.columns
		: [{ id: "file.name", label: t(locale, "reportColItem") }];
	const colWeightSum = columns.reduce((acc, col, idx) => acc + (idx === 0 ? 1.8 : Math.min(1.5, Math.max(0.8, col.label.length / 10))), 0);
	const colWidths = columns.map((col, idx) => {
		const weight = idx === 0 ? 1.8 : Math.min(1.5, Math.max(0.8, col.label.length / 10));
		return (weight / colWeightSum) * contentW;
	});

	let activePage = page1;
	if (yCursor + tableHeaderHeight + rowHeight + 16 > bottomLimit) {
		activePage = new PdfPageCanvas(width, height);
		pages.push(activePage);
		yCursor = margin + 12;
	}

	activePage.text(margin, yCursor - 5, t(locale, "reportDetailsHeading"), 11, "#0f172a", true);
	drawTableHeader(activePage, columns, colWidths, margin, yCursor, contentW, tableHeaderHeight);
	yCursor += tableHeaderHeight;

	dataset.rows.forEach((row, ri) => {
		if (yCursor + rowHeight > bottomLimit) {
			activePage = new PdfPageCanvas(width, height);
			pages.push(activePage);
			yCursor = margin;
			drawTableHeader(activePage, columns, colWidths, margin, yCursor, contentW, tableHeaderHeight);
			yCursor += tableHeaderHeight;
		}
		if (ri % 2 === 1) {
			activePage.fillRect(margin, yCursor, contentW, rowHeight, "#f8fafc");
		}
		activePage.line(margin, yCursor + rowHeight, margin + contentW, yCursor + rowHeight, "#e2e8f0", 0.35);

		let cx = margin;
		columns.forEach((col, ci) => {
			const w = colWidths[ci] ?? 60;
			const cellText = row.values[col.id] ?? "";
			activePage.text(cx + 5, yCursor + 11, truncateToWidth(cellText, w - 10, 7.3), 7.3, "#0f172a");
			cx += w;
		});
		yCursor += rowHeight;
	});

	// Footers with final page count
	const totalPages = pages.length;
	pages.forEach((p, idx) => {
		p.line(margin, footerY - 11, width - margin, footerY - 11, "#cbd5e1", 0.4);
		p.text(margin, footerY, truncateToWidth(footerText, contentW - 100, 7.2), 7.2, "#64748b");
		const pageLabel = t(locale, "reportPageOf", { page: idx + 1, total: totalPages });
		p.text(width - margin - 72, footerY, pageLabel, 7.2, "#64748b");
	});

	return assemblePdfBinary(
		pages.map((p) => p.buildStream()),
		width,
		height,
	);
}
