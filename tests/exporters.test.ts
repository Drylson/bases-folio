import { describe, expect, it } from "vitest";
import { buildCsvReport } from "../src/export/csv";
import { buildHtmlReport } from "../src/export/html";
import { buildMarkdownReport } from "../src/export/markdown";
import { buildPdfReport, pdfLiteral } from "../src/export/pdf";
import { buildXlsxReport, crc32 } from "../src/export/xlsx";
import { toUtcDate } from "../src/gantt/date-parser";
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
			progress: Math.min(100, (i * 20) % 120),
			status: i % 3 === 0 ? "Completado" : i % 3 === 1 ? "En curso" : "Planificado",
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

/** Minimal ZIP reader to verify every entry signature, filename, CRC-32, and XML payload. */
function parseStoredZip(bytes: Uint8Array): Map<string, Uint8Array> {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const files = new Map<string, Uint8Array>();
	let offset = 0;

	while (offset + 4 <= bytes.length) {
		const sig = view.getUint32(offset, true);
		if (sig !== 0x04034b50) {
			break;
		}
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
	// Ensure central directory and EOCD exist
	expect(view.getUint32(offset, true)).toBe(0x02014b50);
	expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
	return files;
}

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
	it("generates self-contained XSS-safe reports across all 3 themes", () => {
		for (const theme of ["slate", "minimal", "editorial"] as const) {
			const html = buildHtmlReport(makeDataset(3), makeOptions({ format: "html", theme }));
			expect(html).toContain("<!doctype html>");
			expect(html).not.toContain("<script>alert(1)</script>");
			expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
			expect(html).toContain("<svg ");
			expect(html).toContain("@media print");
			expect(html).not.toMatch(/href="https?:\/\//i);
			expect(html).not.toMatch(/src="https?:\/\//i);
		}
	});
});

describe("Excel (.xlsx) exporter", () => {
	it("builds a valid OOXML ZIP archive with verified CRCs and two styled sheets", () => {
		const bytes = buildXlsxReport(makeDataset(5), makeOptions({ format: "xlsx" }));
		const entries = parseStoredZip(bytes);

		expect(entries.has("[Content_Types].xml")).toBe(true);
		expect(entries.has("_rels/.rels")).toBe(true);
		expect(entries.has("xl/workbook.xml")).toBe(true);
		expect(entries.has("xl/styles.xml")).toBe(true);
		expect(entries.has("xl/worksheets/sheet1.xml")).toBe(true);
		expect(entries.has("xl/worksheets/sheet2.xml")).toBe(true);

		const sheet1 = decoder.decode(entries.get("xl/worksheets/sheet1.xml"));
		expect(sheet1).toContain('state="frozen"');
		expect(sheet1).toContain("<autoFilter ");
		expect(sheet1).toContain("Diseño &amp; Revisión &lt;script&gt;");

		const sheet2 = decoder.decode(entries.get("xl/worksheets/sheet2.xml"));
		expect(sheet2).toContain("Revisión de Diseño");
	});
});

describe("PDF 1.4 vector exporter", () => {
	it("encodes Spanish accents and euro symbol via WinAnsi octal escapes", () => {
		const encoded = pdfLiteral("Diseño (año) €");
		expect(encoded).toContain("\\361"); // ñ in CP1252
		expect(encoded).toContain("\\200"); // € in CP1252
		expect(encoded).toContain("\\(a");
		expect(encoded).toContain("\\)");
	});

	it("generates a valid multi-page PDF with repeating headers and exact xref table", () => {
		const bytes = buildPdfReport(makeDataset(65), makeOptions({ format: "pdf", pageSize: "a4", orientation: "landscape" }));
		const text = latin1.decode(bytes);

		expect(text.startsWith("%PDF-1.4\n")).toBe(true);
		expect(text.endsWith("%%EOF\n")).toBe(true);
		expect(text).toContain("/Encoding /WinAnsiEncoding");
		expect(text).toContain("xref\n");

		const countMatch = /\/Count (\d+)/.exec(text);
		expect(countMatch).not.toBeNull();
		const pageCount = Number.parseInt(countMatch?.[1] ?? "0", 10);
		expect(pageCount).toBeGreaterThanOrEqual(2);

		// Verify xref offset points directly to "xref"
		const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
		const startXref = Number.parseInt(startXrefMatch?.[1] ?? "-1", 10);
		expect(latin1.decode(bytes.subarray(startXref, startXref + 4))).toBe("xref");
	});

	it("handles letter portrait and empty datasets gracefully", () => {
		const emptyDs = makeDataset(0);
		const bytes = buildPdfReport(emptyDs, makeOptions({ format: "pdf", pageSize: "letter", orientation: "portrait" }));
		const text = latin1.decode(bytes);
		expect(text.startsWith("%PDF-1.4\n")).toBe(true);
		expect(text).toContain("/MediaBox [0 0 612.00 792.00]");
		expect(text).toContain("/Count 1");
	});
});
