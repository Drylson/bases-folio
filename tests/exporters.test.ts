import { describe, expect, it } from "vitest";
import { buildCsvReport } from "../src/export/csv";
import { buildHtmlReport } from "../src/export/html";
import { parseJpegDimensions } from "../src/export/logo-loader";
import { buildMarkdownReport } from "../src/export/markdown";
import { buildPdfReport, pdfLiteral } from "../src/export/pdf";
import { buildXlsxReport, crc32 } from "../src/export/xlsx";
import { toUtcDate } from "../src/gantt/date-parser";
import { base64ToBytes, bytesToBase64, bytesToBase64Url } from "../src/utils/base64";
import type { NormalizedDataset, ReportExportOptions } from "../src/types";

const decoder = new TextDecoder("utf-8");
const latin1 = new TextDecoder("latin1");

function makeOptions(overrides: Partial<ReportExportOptions> = {}): ReportExportOptions {
	return {
		format: "csv",
		title: "Revisión de Diseño — Q1",
		subtitle: "Cliente: Iberia Studio €",
		footer: "Bases Folio — Informe confidencial",
		theme: "slate",
		pageSize: "a4",
		orientation: "landscape",
		zoomScale: "week",
		highlightOverdue: true,
		csvIncludeBom: true,
		csvSanitizeFormulas: true,
		locale: "es",
		today: toUtcDate(2026, 11, 23)!,
		template: "full-roadmap",
		accentColor: "#0ea5e9",
		...overrides,
	};
}

function makeDataset(rowCount = 3): NormalizedDataset {
	const rows = Array.from({ length: rowCount }, (_, i) => {
		const isFirst = i === 0;
		const title = isFirst
			? "Diseño & Revisión <script>alert(1)</script>"
			: `Tarea número ${i + 1} (Año 2026)`;
		const noteFormula = isFirst ? "=SUM(A1:A5)" : "Completado | sin incidencias";
		return {
			filePath: `Tasks/Task-${i + 1}.md`,
			fileName: title,
			groupKey: i % 2 === 0 ? "Producto" : "Operaciones",
			values: {
				"file.name": title,
				"note.status": i % 3 === 0 ? "Completado" : i % 3 === 1 ? "En curso" : "Planificado",
				"note.notes": noteFormula,
				"note.progress": String(Math.min(100, (i * 20) % 120)),
			},
			rawValues: {
				"file.name": title,
				"note.status": i % 3 === 0 ? "Completado" : i % 3 === 1 ? "En curso" : "Planificado",
				"note.notes": noteFormula,
				"note.progress": Math.min(100, (i * 20) % 120),
			},
			startDate: toUtcDate(2026, 11, 1 + (i % 15)),
			endDate: toUtcDate(2026, 11, 10 + (i % 15)),
			baselineEnd: i === 0 ? toUtcDate(2026, 11, 6) : null,
			progress: Math.min(100, (i * 20) % 120),
			status: i % 3 === 0 ? "Completado" : i % 3 === 1 ? "En curso" : "Planificado",
			owner: i % 2 === 0 ? "Lucía" : "Mateo",
			priority: i === 0 ? "Alta" : "Media",
			isMilestone: false,
		};
	});

	return {
		title: "Proyecto Alpha",
		baseName: "Proyecto Alpha",
		generatedAt: toUtcDate(2026, 11, 23)!,
		columns: [
			{ id: "file.name", label: "Elemento" },
			{ id: "note.status", label: "Estado" },
			{ id: "note.notes", label: "Notas, detalle" },
			{ id: "note.progress", label: "Progreso" },
		],
		groups: ["Producto", "Operaciones"],
		rows,
	};
}

function parseStoredZip(bytes: Uint8Array): Map<string, Uint8Array> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const files = new Map<string, Uint8Array>();
	let offset = 0;

	while (offset + 4 <= bytes.length) {
		const sig = view.getUint32(offset, true);
		if (sig !== 0x04034b50) break;
		const crc = view.getUint32(offset + 14, true);
		const compSize = view.getUint32(offset + 18, true);
		const uncompSize = view.getUint32(offset + 22, true);
		const nameLen = view.getUint16(offset + 26, true);
		const extraLen = view.getUint16(offset + 28, true);
		const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
		const dataStart = offset + 30 + nameLen + extraLen;
		const content = bytes.subarray(dataStart, dataStart + compSize);

		expect(compSize).toBe(uncompSize);
		expect(crc32(content)).toBe(crc);

		files.set(name, content);
		offset = dataStart + compSize;
	}
	expect(view.getUint32(offset, true)).toBe(0x02014b50);
	expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
	return files;
}

describe("pure TypeScript base64 and JPEG helpers", () => {
	it("round-trips binary bytes without atob/btoa", () => {
		const sample = new Uint8Array([0, 1, 2, 127, 128, 254, 255, 65, 66]);
		const b64 = bytesToBase64(sample);
		expect(base64ToBytes(b64)).toEqual(sample);
		expect(base64ToBytes(bytesToBase64Url(sample))).toEqual(sample);
	});

	it("parses JPEG SOF0 dimensions cleanly", () => {
		// Minimal valid JPEG SOI + SOF0 header (width=320, height=120)
		const fakeJpeg = new Uint8Array([
			0xff, 0xd8,
			0xff, 0xc0, 0x00, 0x11, 0x08,
			0x00, 0x78, // height 120
			0x01, 0x40, // width 320
			0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
		]);
		expect(parseJpegDimensions(fakeJpeg)).toEqual({ width: 320, height: 120 });
		expect(parseJpegDimensions(new Uint8Array([1, 2, 3, 4]))).toBeNull();
	});
});

describe("CSV exporter", () => {
	it("produces RFC 4180 CSV with BOM, accents, quoting, and formula sanitization", () => {
		const csv = buildCsvReport(makeDataset(2), { includeBom: true, sanitizeFormulas: true });
		expect(csv.startsWith("\uFEFF")).toBe(true);
		expect(csv).toContain('"Notas, detalle"');
		expect(csv).toContain("Diseño & Revisión");
		expect(csv).toContain("'=SUM(A1:A5)");
	});

	it("omits BOM and preserves formulas when disabled", () => {
		const csv = buildCsvReport(makeDataset(1), { includeBom: false, sanitizeFormulas: false });
		expect(csv.startsWith("\uFEFF")).toBe(false);
		expect(csv).toContain("=SUM(A1:A5)");
	});
});

describe("Markdown exporter", () => {
	it("emits YAML frontmatter, KPI summary callout, escaped pipes, and Mermaid gantt", () => {
		const md = buildMarkdownReport(makeDataset(3), makeOptions({ format: "markdown" }));
		expect(md).toContain("---\ntitle:");
		expect(md).toContain("> [!summary]");
		expect(md).toContain("```mermaid\ngantt");
		expect(md).toContain("Completado \\| sin incidencias");
	});
});

describe("HTML exporter", () => {
	it("generates self-contained XSS-safe reports with offline logo, accent, risks, workload, and filtered columns", () => {
		for (const theme of ["slate", "minimal", "editorial"] as const) {
			const html = buildHtmlReport(
				makeDataset(3),
				makeOptions({
					format: "html",
					theme,
					logoDataUrl: "data:image/png;base64,AAAA",
					selectedColumnIds: ["file.name", "note.status"],
				}),
			);
			expect(html).toContain("<!doctype html>");
			expect(html).not.toContain("<script>alert(1)</script>");
			expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
			expect(html).toContain("data:image/png;base64,AAAA");
			expect(html).toContain("#0ea5e9");
			expect(html).toContain("Salud y riesgos del plan");
			expect(html).toContain("<th>Elemento</th>");
			expect(html).not.toContain("<th>Notas, detalle</th>");
			expect(html).toContain("<svg ");
			expect(html).not.toMatch(/href="https?:\/\//i);
			expect(html).not.toMatch(/src="https?:\/\//i);
		}
	});
});

describe("Excel (.xlsx) 3-sheet live-formula exporter", () => {
	it("builds a valid 3-sheet OOXML ZIP archive with live Excel formulas and verified CRCs", () => {
		const bytes = buildXlsxReport(
			makeDataset(5),
			makeOptions({ format: "xlsx", selectedColumnIds: ["file.name", "note.status"] }),
		);
		const entries = parseStoredZip(bytes);

		expect(entries.has("xl/worksheets/sheet1.xml")).toBe(true);
		expect(entries.has("xl/worksheets/sheet2.xml")).toBe(true);
		expect(entries.has("xl/worksheets/sheet3.xml")).toBe(true);

		const sheet1 = decoder.decode(entries.get("xl/worksheets/sheet1.xml"));
		expect(sheet1).toContain('state="frozen"');
		expect(sheet1).toContain("<autoFilter ");
		expect(sheet1).not.toContain("Notas, detalle");

		const sheet2 = decoder.decode(entries.get("xl/worksheets/sheet2.xml"));
		expect(sheet2).toContain("<f>COUNTA(");
		expect(sheet2).toContain("<f>COUNTIF(");
		expect(sheet2).toContain("<f>ROUND(AVERAGE(");
		expect(sheet2).toContain("<f>SUM(");

		const sheet3 = decoder.decode(entries.get("xl/worksheets/sheet3.xml"));
		expect(sheet3).toContain("Lucía");
		expect(sheet3).toContain("<f>SUM(B2:B");
		expect(sheet3).toContain("<f>MAX(F2:F");
	});
});

describe("PDF 1.4 vector exporter", () => {
	it("encodes Spanish accents and euro symbol via WinAnsi octal escapes", () => {
		const encoded = pdfLiteral("Diseño (año) €");
		expect(encoded).toContain("\\361");
		expect(encoded).toContain("\\200");
		expect(encoded).toContain("\\(a");
		expect(encoded).toContain("\\)");
	});

	it("generates a valid multi-page PDF with embedded JPEG logo XObject and exact xref offsets", () => {
		const fakeJpeg = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 120, height: 40 };
		const bytes = buildPdfReport(
			makeDataset(65),
			makeOptions({ format: "pdf", pageSize: "a4", orientation: "landscape", logoJpeg: fakeJpeg }),
		);
		const text = latin1.decode(bytes);

		expect(text.startsWith("%PDF-1.4\n")).toBe(true);
		expect(text.endsWith("%%EOF\n")).toBe(true);
		expect(text).toContain("/Subtype /Image");
		expect(text).toContain("/Filter /DCTDecode");
		expect(text).toContain("/Im1 Do");
		expect(text).toContain("Salud y riesgos del plan");

		const countMatch = /\/Count (\d+)/.exec(text);
		expect(Number.parseInt(countMatch?.[1] ?? "0", 10)).toBeGreaterThanOrEqual(2);

		const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
		const startXref = Number.parseInt(startXrefMatch?.[1] ?? "-1", 10);
		expect(latin1.decode(bytes.subarray(startXref, startXref + 4))).toBe("xref");
	});

	it("handles letter portrait and empty datasets gracefully", () => {
		const bytes = buildPdfReport(
			makeDataset(0),
			makeOptions({ format: "pdf", pageSize: "letter", orientation: "portrait" }),
		);
		const text = latin1.decode(bytes);
		expect(text.startsWith("%PDF-1.4\n")).toBe(true);
		expect(text).toContain("/MediaBox [0 0 612.00 792.00]");
		expect(text).toContain("/Count 1");
	});
});
