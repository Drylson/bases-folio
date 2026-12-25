import {
	DEFAULT_REPORT_SECTIONS,
	normalizeHexColor,
	type GanttLayout,
	type NormalizedDataset,
	type PdfJpegImage,
	type PdfOrientation,
	type PdfPageSize,
	type ReportExportOptions,
	type ReportTheme,
	type StatusTone,
} from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "../gantt/date-parser";
import { computeScheduleInsights } from "../gantt/insights";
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
		return 0x2d;
	}
	return 0x3f;
}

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
	const cleaned = normalizeHexColor(hex, "#0f172a").replace("#", "");
	const r = Number.parseInt(cleaned.slice(0, 2), 16) / 255;
	const g = Number.parseInt(cleaned.slice(2, 4), 16) / 255;
	const b = Number.parseInt(cleaned.slice(4, 6), 16) / 255;
	return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

function num(n: number): string {
	return n.toFixed(2);
}

function approxCharWidth(fontSize: number, bold: boolean): number {
	return fontSize * (bold ? 0.58 : 0.53);
}

function formatReportCellText(raw: string): string {
	return raw.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => {
		if (alias && alias.trim()) {
			return alias.trim();
		}
		const trimmed = target.trim();
		const slashIdx = trimmed.lastIndexOf("/");
		return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
	});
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

interface PdfThemePalette {
	bannerBg: string;
	bannerFg: string;
	bannerMuted: string;
	tableHeaderBg: string;
	tableHeaderFg: string;
	zebra: string;
	weekend: string;
	accent: string;
}

function getPdfPalette(theme: ReportTheme, accentOverride?: string): PdfThemePalette {
	const accent = normalizeHexColor(accentOverride, theme === "editorial" ? "#8b5a2b" : "#4f46e5");
	if (theme === "minimal") {
		return {
			bannerBg: "#f1f5f9",
			bannerFg: "#0f172a",
			bannerMuted: "#475569",
			tableHeaderBg: "#f1f5f9",
			tableHeaderFg: "#0f172a",
			zebra: "#f8fafc",
			weekend: "#f1f5f9",
			accent,
		};
	}
	if (theme === "editorial") {
		return {
			bannerBg: "#3f3830",
			bannerFg: "#fdfaf5",
			bannerMuted: "#d6cbb8",
			tableHeaderBg: "#3f3830",
			tableHeaderFg: "#fdfaf5",
			zebra: "#f7f3ec",
			weekend: "#f3ece0",
			accent,
		};
	}
	return {
		bannerBg: "#0f172a",
		bannerFg: "#ffffff",
		bannerMuted: "#cbd5e1",
		tableHeaderBg: "#1e293b",
		tableHeaderFg: "#f8fafc",
		zebra: "#f8fafc",
		weekend: "#f1f5f9",
		accent,
	};
}

function toneColors(tone: StatusTone, accent: string): { fill: string; progress: string } {
	switch (tone) {
		case "done":
			return { fill: "#86efac", progress: "#059669" };
		case "in-progress":
			return { fill: "#c7d2fe", progress: accent };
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

	diamond(cx: number, topCy: number, radius: number, hexColor: string, strokeHex?: string): void {
		const y = this.py(topCy);
		const path = `${num(cx)} ${num(y + radius)} m ${num(cx + radius)} ${num(y)} l ${num(cx)} ${num(y - radius)} l ${num(cx - radius)} ${num(y)} l h`;
		if (strokeHex) {
			this.ops.push(`1.1 w ${rgb(strokeHex)} RG ${rgb(hexColor)} rg ${path} B`);
		} else {
			this.ops.push(`${rgb(hexColor)} rg ${path} f`);
		}
	}

	circleDot(cx: number, topCy: number, r: number, hexColor: string): void {
		// Approximate circle with square-cornered diamond/dot for clean crisp PDF vector rendering
		this.fillRect(cx - r, topCy - r, r * 2, r * 2, hexColor);
	}

	image(name: string, x: number, topY: number, w: number, h: number): void {
		this.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.py(topY + h))} cm /${name} Do Q`);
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

const SECTION_GAP = 18;

function drawSectionHeading(
	canvas: PdfPageCanvas,
	x: number,
	y: number,
	heading: string,
	fontSize = 11,
): number {
	canvas.text(x, y + fontSize, heading, fontSize, "#0f172a", true);
	return y + fontSize + 7;
}

function drawPaginatedGanttSection(
	pages: PdfPageCanvas[],
	initialPage: PdfPageCanvas,
	initialY: number,
	margin: number,
	bottomLimit: number,
	pageWidth: number,
	pageHeight: number,
	layout: GanttLayout,
	palette: PdfThemePalette,
	availableWidth: number,
	locale: ReportExportOptions["locale"],
	flags: {
		showWeekends: boolean;
		showDependencies: boolean;
		showCriticalPath: boolean;
		showBaseline: boolean;
	},
): { page: PdfPageCanvas; y: number } {
	const headerH = 22;
	const rowH = 16;
	const labelW = Math.min(170, availableWidth * 0.28);
	const chartLeft = margin + labelW;
	const chartRight = margin + availableWidth;
	const chartW = availableWidth - labelW;
	const totalDays = Math.max(
		1,
		(layout.maxDate.getTime() - layout.minDate.getTime()) / 86_400_000 + 1,
	);
	const step = Math.max(1, Math.ceil(layout.ticks.length / 8));
	const todayFrac =
		(layout.todayDate.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;

	let activePage = initialPage;
	let startY = initialY;
	let offset = 0;

	while (offset < layout.bars.length) {
		const minNeeded = 18 + headerH + rowH + 6;
		if (startY + minNeeded > bottomLimit) {
			activePage = new PdfPageCanvas(pageWidth, pageHeight);
			pages.push(activePage);
			startY = margin;
		}
		const availableH = bottomLimit - (startY + 18);
		const maxBars = Math.max(1, Math.floor((availableH - headerH - 6) / rowH));
		const slice = layout.bars.slice(offset, offset + maxBars);
		const boxHeight = headerH + slice.length * rowH + 6;
		const heading =
			layout.bars.length > slice.length
				? `${t(locale, "reportTimelineHeading")} (${offset + 1}-${offset + slice.length} / ${layout.bars.length})`
				: t(locale, "reportTimelineHeading");

		const boxTop = drawSectionHeading(activePage, margin, startY, heading, 11);

		// Weekend shading clamped inside chart bounds
		if (flags.showWeekends) {
			for (const band of layout.weekendBands) {
				const rawBx = chartLeft + (band.x / layout.timelineWidth) * chartW;
				const rawRight = rawBx + (band.width / layout.timelineWidth) * chartW;
				const bx = Math.max(chartLeft, Math.min(chartRight, rawBx));
				const bw = Math.max(0, Math.min(chartRight, rawRight) - bx);
				if (bw > 0.5) {
					activePage.fillRect(bx, boxTop + headerH, bw, boxHeight - headerH, palette.weekend);
				}
			}
		}

		activePage.fillRect(margin, boxTop, availableWidth, headerH, palette.tableHeaderBg);
		activePage.text(margin + 6, boxTop + 14, t(locale, "reportColItem"), 8, palette.tableHeaderFg, true);

		let lastTickRightX = chartLeft + 2;
		for (let i = 0; i < layout.ticks.length; i += 1) {
			const tick = layout.ticks[i];
			if (!tick) continue;
			const frac = (tick.date.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
			if (frac < 0 || frac > 1) continue;
			const tx = chartLeft + frac * chartW;
			activePage.line(tx, boxTop + headerH, tx, boxTop + boxHeight, "#e2e8f0", 0.4);
			if (i % step === 0) {
				const estW = tick.label.length * approxCharWidth(7.2, false);
				if (tx + 3 >= lastTickRightX && tx + 3 + estW <= chartRight - 2) {
					activePage.text(tx + 3, boxTop + 14, tick.label, 7.2, palette.tableHeaderFg, false);
					lastTickRightX = tx + 3 + estW + 6;
				}
			}
		}

		// Precompute slice-local bar geometry for intra-slice connectors
		const barCoords: Array<{ bx: number; bw: number; ry: number; barY: number; barH: number; isMilestone: boolean }> = [];
		const hasAnyPriority = slice.some((b) => Boolean(b.priorityTone));

		slice.forEach((bar, idx) => {
			const ry = boxTop + headerH + idx * rowH;
			if (idx % 2 === 1) {
				activePage.fillRect(margin, ry, availableWidth, rowH, palette.zebra);
			}
			activePage.line(margin, ry + rowH, chartRight, ry + rowH, "#e2e8f0", 0.35);

			if (bar.priorityTone) {
				const dotHex =
					bar.priorityTone === "high"
						? "#be185d"
						: bar.priorityTone === "medium"
							? "#6366f1"
							: bar.priorityTone === "low"
								? "#94a3b8"
								: palette.accent;
				activePage.circleDot(margin + 8, ry + rowH / 2, 2.2, dotHex);
			}
			const textX = margin + (hasAnyPriority ? 15 : 6);
			activePage.text(
				textX,
				ry + 11,
				truncateToWidth(bar.label, labelW - (hasAnyPriority ? 21 : 12), 7.5),
				7.5,
				"#0f172a",
			);

			const startFrac = (bar.startDate.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
			const endFrac =
				((bar.endDate.getTime() - layout.minDate.getTime()) / 86_400_000 + 1) / totalDays;
			const rawBx = chartLeft + Math.max(0, startFrac) * chartW;
			const rawRight = chartLeft + Math.min(1, endFrac) * chartW;
			const bx = Math.max(chartLeft, Math.min(chartRight - 6, rawBx));
			const bw = Math.max(4, Math.min(chartRight - 2 - bx, rawRight - bx));
			barCoords.push({ bx, bw, ry, barY: ry + 3, barH: rowH - 7, isMilestone: bar.isMilestone });
		});

		// Intra-slice dependency connectors behind bars
		if (flags.showDependencies && layout.dependencies.length > 0) {
			const sliceEnd = offset + slice.length;
			for (const dep of layout.dependencies) {
				if (dep.fromIndex < offset || dep.fromIndex >= sliceEnd) continue;
				if (dep.toIndex < offset || dep.toIndex >= sliceEnd) continue;
				const fromC = barCoords[dep.fromIndex - offset];
				const toC = barCoords[dep.toIndex - offset];
				if (!fromC || !toC) continue;
				const x1 = Math.min(chartRight - 2, fromC.isMilestone ? fromC.bx + 8 : fromC.bx + fromC.bw);
				const y1 = fromC.ry + rowH / 2;
				const x2 = Math.max(chartLeft, toC.bx);
				const y2 = toC.ry + rowH / 2;
				const stroke = dep.isConflict ? "#dc2626" : flags.showCriticalPath && dep.isCritical ? "#0891b2" : "#94a3b8";
				const rawMidX = x2 >= x1 + 8 ? (x1 + x2) / 2 : x1 + 5;
				const midX = Math.max(chartLeft + 2, Math.min(chartRight - 2, rawMidX));
				activePage.line(x1, y1, midX, y1, stroke, 0.7, dep.isConflict);
				activePage.line(midX, y1, midX, y2, stroke, 0.7, dep.isConflict);
				activePage.line(midX, y2, x2, y2, stroke, 0.7, dep.isConflict);
			}
		}

		// Render bars + baselines
		slice.forEach((bar, idx) => {
			const coords = barCoords[idx];
			if (!coords) return;
			const colors = toneColors(bar.statusTone, palette.accent);
			const isCrit = flags.showCriticalPath && Boolean(bar.isCritical);

			if (flags.showBaseline && bar.baselineStart && bar.baselineEnd) {
				const bsf = (bar.baselineStart.getTime() - layout.minDate.getTime()) / 86_400_000 / totalDays;
				const bef = ((bar.baselineEnd.getTime() - layout.minDate.getTime()) / 86_400_000 + 1) / totalDays;
				const rawBpx = chartLeft + Math.max(0, bsf) * chartW;
				const rawBpRight = chartLeft + Math.min(1, bef) * chartW;
				const bpx = Math.max(chartLeft, Math.min(chartRight - 4, rawBpx));
				const bpw = Math.max(3, Math.min(chartRight - 2 - bpx, rawBpRight - bpx));
				activePage.fillRect(bpx, coords.barY + coords.barH + 1, bpw, 2.2, "#94a3b8");
			}

			if (coords.isMilestone) {
				const cx = Math.min(chartRight - 6, coords.bx + 4);
				activePage.diamond(cx, coords.ry + rowH / 2, 4.2, colors.progress, isCrit ? "#0891b2" : undefined);
			} else {
				activePage.fillRect(coords.bx, coords.barY, coords.bw, coords.barH, colors.fill);
				if (bar.progress > 0) {
					activePage.fillRect(coords.bx, coords.barY, Math.max(2, (coords.bw * bar.progress) / 100), coords.barH, colors.progress);
				}
				if (isCrit) {
					activePage.strokeRect(coords.bx, coords.barY, coords.bw, coords.barH, "#0891b2", 1.1);
				}
			}
		});

		activePage.line(chartLeft, boxTop, chartLeft, boxTop + boxHeight, "#94a3b8", 0.7);
		if (todayFrac >= 0 && todayFrac <= 1) {
			const todayX = chartLeft + todayFrac * chartW;
			activePage.line(todayX, boxTop + headerH, todayX, boxTop + boxHeight, "#dc2626", 0.9, true);
		}
		activePage.strokeRect(margin, boxTop, availableWidth, boxHeight, "#cbd5e1", 0.6);

		offset += slice.length;
		startY = boxTop + boxHeight + SECTION_GAP;
		if (offset < layout.bars.length) {
			activePage = new PdfPageCanvas(pageWidth, pageHeight);
			pages.push(activePage);
			startY = margin;
		}
	}

	return { page: activePage, y: startY };
}

function drawTableHeader(
	canvas: PdfPageCanvas,
	palette: PdfThemePalette,
	columns: NormalizedDataset["columns"],
	colWidths: number[],
	startX: number,
	topY: number,
	totalWidth: number,
	headerHeight: number,
): void {
	canvas.fillRect(startX, topY, totalWidth, headerHeight, palette.tableHeaderBg);
	let cx = startX;
	columns.forEach((col, i) => {
		const w = colWidths[i] ?? 60;
		canvas.text(
			cx + 5,
			topY + headerHeight - 6,
			truncateToWidth(col.label, w - 10, 7.8, true),
			7.8,
			palette.tableHeaderFg,
			true,
		);
		cx += w;
	});
}

function assemblePdfBinary(
	pageStreams: string[],
	width: number,
	height: number,
	logoJpeg?: PdfJpegImage | null,
): Uint8Array {
	const chunks: Uint8Array[] = [];
	const offsets: number[] = [0];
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

	// Object IDs: 1=Catalog, 2=Pages, 3=Helvetica, 4=Helvetica-Bold, optional 5=Logo JPEG XObject
	const hasLogo = Boolean(logoJpeg && logoJpeg.bytes.length > 0 && logoJpeg.width > 0 && logoJpeg.height > 0);
	const logoObjNum = hasLogo ? 5 : 0;
	const firstPageBase = hasLogo ? 6 : 5;

	const pageObjNums: number[] = [];
	for (let i = 0; i < pageStreams.length; i += 1) {
		pageObjNums.push(firstPageBase + i * 2 + 1);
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

	if (hasLogo && logoJpeg) {
		startObj(logoObjNum);
		pushAscii(
			`<< /Type /XObject /Subtype /Image /Width ${logoJpeg.width} /Height ${logoJpeg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoJpeg.bytes.length} >>\nstream\n`,
		);
		chunks.push(logoJpeg.bytes);
		cursor += logoJpeg.bytes.length;
		pushAscii("\nendstream\nendobj\n");
	}

	const xObjDict = hasLogo ? ` /XObject << /Im1 ${logoObjNum} 0 R >>` : "";

	for (let i = 0; i < pageStreams.length; i += 1) {
		const streamText = pageStreams[i] ?? "";
		const streamBytes = encoder.encode(streamText);
		const contentNum = firstPageBase + i * 2;
		const pageNum = contentNum + 1;

		startObj(contentNum);
		pushAscii(`<< /Length ${streamBytes.length} >>\nstream\n`);
		chunks.push(streamBytes);
		cursor += streamBytes.length;
		pushAscii("\nendstream\nendobj\n");

		startObj(pageNum);
		pushAscii(
			`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjDict} >> /Contents ${contentNum} 0 R >>\nendobj\n`,
		);
	}

	const xrefOffset = cursor;
	const totalObjects = firstPageBase + pageStreams.length * 2;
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
 * Pure TypeScript vector PDF 1.4 report generator supporting themes, accent colors,
 * embedded offline JPEG logo, templates, selective sections/columns, dependencies,
 * critical path, baseline ghost bars, risks audit, and team workload breakdown.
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
	const bottomLimit = height - 42;
	const rowHeight = 16;
	const tableHeaderHeight = 18;
	const template = options.template ?? "executive";
	const sections = options.sections ?? DEFAULT_REPORT_SECTIONS[template];
	const palette = getPdfPalette(options.theme, options.accentColor);

	const layout = buildGanttLayout(dataset, {
		scale: options.zoomScale,
		locale,
		highlightOverdue: options.highlightOverdue,
		showWeekends: options.showWeekends !== false,
		today: options.today,
	});
	const insights = computeScheduleInsights(dataset, {
		capacityThreshold: options.workloadCapacityThreshold ?? 2,
		locale,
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

	const ensureSpace = (active: PdfPageCanvas, yCursor: number, neededH: number): { page: PdfPageCanvas; y: number } => {
		if (yCursor + neededH > bottomLimit) {
			const next = new PdfPageCanvas(width, height);
			pages.push(next);
			return { page: next, y: margin };
		}
		return { page: active, y: yCursor };
	};

	// Hero banner with optional offline JPEG logo
	const bannerH = subtitle ? 64 : 50;
	page1.fillRect(0, 0, width, bannerH, palette.bannerBg);
	page1.fillRect(0, bannerH, width, 3, palette.accent);

	let textStartX = margin;
	if (options.logoJpeg && options.logoJpeg.bytes.length > 0 && options.logoJpeg.width > 0 && options.logoJpeg.height > 0) {
		const maxLogoH = 30;
		const maxLogoW = 92;
		const ratio = Math.min(maxLogoW / options.logoJpeg.width, maxLogoH / options.logoJpeg.height);
		const lw = options.logoJpeg.width * ratio;
		const lh = options.logoJpeg.height * ratio;
		page1.fillRect(margin - 2, (bannerH - lh) / 2 - 2, lw + 4, lh + 4, "#ffffff");
		page1.image("Im1", margin, (bannerH - lh) / 2, lw, lh);
		textStartX = margin + lw + 14;
	}

	page1.text(
		textStartX,
		26,
		truncateToWidth(title, width - textStartX - margin - 115, 17, true),
		17,
		palette.bannerFg,
		true,
	);
	if (subtitle) {
		page1.text(
			textStartX,
			44,
			truncateToWidth(subtitle, width - textStartX - margin - 115, 9.5),
			9.5,
			palette.bannerMuted,
		);
	}
	page1.text(width - margin - 110, 24, t(locale, "reportGeneratedOn"), 7, palette.bannerMuted);
	page1.text(width - margin - 110, 36, generatedStr, 9, palette.bannerFg, true);

	let activePage = page1;
	let yCursor = bannerH + 18;

	// KPI strip
	if (sections.includeKpis) {
		const kpiH = 38;
		const kpiGap = 8;
		const healthColor =
			insights.healthGrade === "good" ? "#059669" : insights.healthGrade === "warn" ? "#d97706" : "#dc2626";
		const kpiItems: Array<{ label: string; value: string; accent?: string }> = [
			{ label: t(locale, "kpiTotal"), value: String(kpis.totalItems) },
			{ label: t(locale, "kpiCompleted"), value: String(kpis.completedItems), accent: "#059669" },
			{ label: t(locale, "kpiInProgress"), value: String(kpis.inProgressItems), accent: palette.accent },
			{ label: t(locale, "kpiOverdue"), value: String(kpis.overdueItems), accent: kpis.overdueItems > 0 ? "#dc2626" : "#0f172a" },
			{ label: t(locale, "kpiAvgProgress"), value: `${kpis.averageProgress}%` },
			{ label: t(locale, "insightsHealthScore"), value: `${insights.healthScore}/100`, accent: healthColor },
		];
		const kpiW = (contentW - kpiGap * (kpiItems.length - 1)) / kpiItems.length;
		kpiItems.forEach((item, idx) => {
			const kx = margin + idx * (kpiW + kpiGap);
			activePage.fillRect(kx, yCursor, kpiW, kpiH, palette.zebra);
			activePage.strokeRect(kx, yCursor, kpiW, kpiH, "#cbd5e1", 0.5);
			activePage.text(kx + 7, yCursor + 13, truncateToWidth(item.label, kpiW - 14, 6.8), 6.8, "#64748b");
			activePage.text(kx + 7, yCursor + 30, item.value, 13, item.accent ?? "#0f172a", true);
		});
		yCursor += kpiH + SECTION_GAP;
	}

	// Multi-page vector Gantt section covering every scheduled bar
	if (sections.includeGantt && layout.bars.length > 0) {
		const placedGantt = drawPaginatedGanttSection(
			pages,
			activePage,
			yCursor,
			margin,
			bottomLimit,
			width,
			height,
			layout,
			palette,
			contentW,
			locale,
			{
				showWeekends: options.showWeekends !== false,
				showDependencies: options.showDependencies !== false,
				showCriticalPath: Boolean(options.showCriticalPath),
				showBaseline: Boolean(options.showBaseline),
			},
		);
		activePage = placedGantt.page;
		yCursor = placedGantt.y;
	}

	// Schedule Health & Risks section
	if (sections.includeRisks) {
		const riskLines: string[] = [];
		riskLines.push(`${t(locale, "insightsOverdueTitle")}: ${insights.overdueItems.length}`);
		riskLines.push(`${t(locale, "insightsConflictsTitle")}: ${insights.conflictEdges.length}`);
		riskLines.push(`${t(locale, "insightsCyclesTitle")}: ${insights.cycles.length}`);
		riskLines.push(`${t(locale, "insightsCriticalTitle")}: ${insights.criticalChain.length}`);
		riskLines.push(`${t(locale, "insightsSlippageTitle")}: ${insights.slippedItems.length}`);
		riskLines.push(`${t(locale, "insightsOverloadTitle")}: ${insights.overloadedOwners.length}`);

		const boxH = 42;
		const placed = ensureSpace(activePage, yCursor, 18 + boxH);
		activePage = placed.page;
		yCursor = placed.y;

		const boxTop = drawSectionHeading(activePage, margin, yCursor, t(locale, "sectionRisksHeading"), 10.5);
		activePage.fillRect(margin, boxTop, contentW, boxH, palette.zebra);
		activePage.strokeRect(margin, boxTop, contentW, boxH, "#cbd5e1", 0.5);

		const colW = contentW / 3;
		riskLines.forEach((line, idx) => {
			const col = idx % 3;
			const row = Math.floor(idx / 3);
			activePage.text(margin + 10 + col * colW, boxTop + 15 + row * 16, truncateToWidth(line, colW - 18, 8), 8, "#0f172a");
		});
		yCursor = boxTop + boxH + 12;

		const detailItems: string[] = [];
		for (const item of insights.overdueItems) {
			detailItems.push(`${t(locale, "kpiOverdue")}: ${item.fileName} (${item.detail})`);
		}
		for (const edge of insights.conflictEdges) {
			detailItems.push(
				`${t(locale, "insightsConflictsTitle")}: ${edge.fromName} -> ${edge.toName} (${edge.overlapDays}${t(locale, "daysSuffix")})`,
			);
		}
		for (const cyc of insights.cycles) {
			detailItems.push(`${t(locale, "insightsCyclesTitle")}: ${cyc.join(" -> ")}`);
		}
		for (const item of insights.slippedItems) {
			detailItems.push(
				`${t(locale, "insightsSlippageTitle")}: ${item.fileName} (+${item.varianceDays}${t(locale, "daysSuffix")})`,
			);
		}
		for (const name of insights.overloadedOwners) {
			detailItems.push(`${t(locale, "insightsOverloadTitle")}: ${name}`);
		}
		const shownDetails = detailItems.slice(0, 8);
		if (shownDetails.length > 0) {
			const headingPlaced = ensureSpace(activePage, yCursor, 28);
			activePage = headingPlaced.page;
			yCursor = headingPlaced.y;
			yCursor = drawSectionHeading(activePage, margin, yCursor, t(locale, "reportRiskDetailsHeading"), 8.5);
			for (const line of shownDetails) {
				const rowPlaced = ensureSpace(activePage, yCursor, 13);
				activePage = rowPlaced.page;
				yCursor = rowPlaced.y;
				activePage.text(margin + 6, yCursor + 9, truncateToWidth(`- ${line}`, contentW - 12, 7.6), 7.6, "#334155");
				yCursor += 13;
			}
			yCursor += SECTION_GAP - 4;
		} else {
			yCursor += SECTION_GAP - 12;
		}
	}

	// Team Workload section
	if (sections.includeWorkload && insights.workload.owners.length > 0) {
		const isUnlimited = insights.workload.capacityThreshold === 0;
		const needed = 18 + tableHeaderHeight + Math.min(3, insights.workload.owners.length) * rowHeight;
		const placed = ensureSpace(activePage, yCursor, needed);
		activePage = placed.page;
		yCursor = placed.y;

		yCursor = drawSectionHeading(activePage, margin, yCursor, t(locale, "tabWorkload"), 10.5);
		const wlCols = [
			{ id: "owner", label: t(locale, "createOwnerLabel") },
			{ id: "total", label: t(locale, "kpiTotal") },
			{ id: "active", label: t(locale, "workloadActive") },
			{ id: "done", label: t(locale, "kpiCompleted") },
			{ id: "overdue", label: t(locale, "kpiOverdue") },
			{ id: "peak", label: t(locale, "workloadPeak") },
			{ id: "status", label: t(locale, "reportColStatus") },
		];
		const wlWidths = [contentW * 0.28, contentW * 0.1, contentW * 0.1, contentW * 0.12, contentW * 0.11, contentW * 0.13, contentW * 0.16];
		drawTableHeader(activePage, palette, wlCols, wlWidths, margin, yCursor, contentW, tableHeaderHeight);
		yCursor += tableHeaderHeight;

		insights.workload.owners.forEach((owner, idx) => {
			if (yCursor + rowHeight > bottomLimit) {
				activePage = new PdfPageCanvas(width, height);
				pages.push(activePage);
				yCursor = margin;
				drawTableHeader(activePage, palette, wlCols, wlWidths, margin, yCursor, contentW, tableHeaderHeight);
				yCursor += tableHeaderHeight;
			}
			const isOver = owner.overloadedBuckets > 0;
			if (isOver) {
				activePage.fillRect(margin, yCursor, contentW, rowHeight, "#fee2e2");
			} else if (idx % 2 === 1) {
				activePage.fillRect(margin, yCursor, contentW, rowHeight, palette.zebra);
			}
			activePage.line(margin, yCursor + rowHeight, margin + contentW, yCursor + rowHeight, "#e2e8f0", 0.35);

			const statusLabel = isUnlimited
				? t(locale, "workloadStatusUnlimited")
				: isOver
					? t(locale, "workloadOverloaded")
					: t(locale, "workloadBalanced");
			const vals = [
				owner.owner,
				String(owner.total),
				String(owner.active),
				String(owner.completed),
				String(owner.overdue),
				String(owner.peakLoad),
				statusLabel,
			];
			let cx = margin;
			vals.forEach((val, ci) => {
				const w = wlWidths[ci] ?? 60;
				activePage.text(cx + 5, yCursor + 11, truncateToWidth(val, w - 10, 7.5), 7.5, isOver && ci === 6 ? "#b91c1c" : "#0f172a");
				cx += w;
			});
			yCursor += rowHeight;
		});
		yCursor += SECTION_GAP;
	}

	// Item details table across multiple pages with content-aware widths and clean wikilinks
	if (sections.includeTable) {
		const rawCols =
			options.selectedColumnIds && options.selectedColumnIds.length > 0
				? dataset.columns.filter((c) => options.selectedColumnIds?.includes(c.id))
				: dataset.columns;
		const columns = rawCols.length > 0 ? rawCols : [{ id: "file.name", label: t(locale, "reportColItem") }];
		const rawWeights = columns.map((col, idx) => {
			let maxLen = col.label.length + 2;
			for (const row of dataset.rows) {
				const len = formatReportCellText(row.values[col.id] ?? "").length;
				if (len > maxLen) {
					maxLen = len;
				}
			}
			return idx === 0
				? Math.max(14, Math.min(36, maxLen))
				: Math.max(7, Math.min(30, maxLen));
		});
		const weightSum = rawWeights.reduce((acc, w) => acc + w, 0) || 1;
		const minColW = Math.min(42, contentW / columns.length);
		const floored = rawWeights.map((w) => Math.max(minColW, (w / weightSum) * contentW));
		const flooredSum = floored.reduce((acc, w) => acc + w, 0) || 1;
		const colWidths = floored.map((w) => (w / flooredSum) * contentW);

		const placed = ensureSpace(activePage, yCursor, 18 + tableHeaderHeight + rowHeight);
		activePage = placed.page;
		yCursor = placed.y;

		yCursor = drawSectionHeading(activePage, margin, yCursor, t(locale, "reportDetailsHeading"), 11);
		drawTableHeader(activePage, palette, columns, colWidths, margin, yCursor, contentW, tableHeaderHeight);
		yCursor += tableHeaderHeight;

		dataset.rows.forEach((row, ri) => {
			if (yCursor + rowHeight > bottomLimit) {
				activePage = new PdfPageCanvas(width, height);
				pages.push(activePage);
				yCursor = margin;
				drawTableHeader(activePage, palette, columns, colWidths, margin, yCursor, contentW, tableHeaderHeight);
				yCursor += tableHeaderHeight;
			}
			if (ri % 2 === 1) {
				activePage.fillRect(margin, yCursor, contentW, rowHeight, palette.zebra);
			}
			activePage.line(margin, yCursor + rowHeight, margin + contentW, yCursor + rowHeight, "#e2e8f0", 0.35);

			let cx = margin;
			columns.forEach((col, ci) => {
				const w = colWidths[ci] ?? 60;
				const cellText = formatReportCellText(row.values[col.id] ?? "");
				activePage.text(cx + 5, yCursor + 11, truncateToWidth(cellText, w - 10, 7.3), 7.3, "#0f172a");
				cx += w;
			});
			yCursor += rowHeight;
		});
	}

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
		options.logoJpeg,
	);
}
