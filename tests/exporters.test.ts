import { describe, expect, it } from "vitest";
import { buildCsvReport } from "../src/export/csv";
import { buildHtmlReport } from "../src/export/html";
import { buildIcsReport, foldIcsLine } from "../src/export/ics";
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

describe("Calendar (.ics) RFC 5545 exporter", () => {
	it("emits valid CRLF VCALENDAR with exclusive DTEND, milestone markers, escaping, deterministic UIDs, and COMPLETED status", () => {
		const ds = makeDataset(2);
		ds.rows[0]!.fileName = "Kickoff; Phase, 1 \\ Alpha";
		ds.rows[0]!.startDate = toUtcDate(2026, 11, 1);
		ds.rows[0]!.endDate = toUtcDate(2026, 11, 3);
		ds.rows[0]!.status = "Done";
		ds.rows[0]!.progress = 100;
		ds.rows[0]!.isMilestone = false;

		ds.rows[1]!.fileName = "Launch Gate";
		ds.rows[1]!.startDate = toUtcDate(2026, 11, 10);
		ds.rows[1]!.endDate = toUtcDate(2026, 11, 10);
		ds.rows[1]!.status = "Planned";
		ds.rows[1]!.progress = 0;
		ds.rows[1]!.isMilestone = true;

		// Add an undated row that must be skipped
		ds.rows.push({
			...ds.rows[1]!,
			filePath: "Tasks/Undated.md",
			fileName: "Backlog Idea",
			startDate: null,
			endDate: null,
		});

		const opts = makeOptions({ format: "ics" });
		const ics1 = buildIcsReport(ds, opts);
		const ics2 = buildIcsReport(ds, opts);

		expect(ics1).toBe(ics2); // Deterministic UIDs & output
		expect(ics1.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
		expect(ics1.endsWith("END:VCALENDAR\r\n")).toBe(true);
		expect(ics1).not.toMatch(/(?<!\r)\n/); // Strictly CRLF
		expect(ics1).toContain("DTSTART;VALUE=DATE:20261201\r\n");
		expect(ics1).toContain("DTEND;VALUE=DATE:20261204\r\n"); // Exclusive +1 day
		expect(ics1).toContain("SUMMARY:Kickoff\\; Phase\\, 1 \\\\ Alpha\r\n");
		expect(ics1).toContain("STATUS:COMPLETED\r\n");
		expect(ics1).toContain("DTSTART;VALUE=DATE:20261210\r\n");
		expect(ics1).toContain("DTEND;VALUE=DATE:20261211\r\n");
		expect(ics1).toContain("SUMMARY:◆ Launch Gate\r\n");
		expect(ics1).toContain("STATUS:CONFIRMED\r\n");
		expect(ics1).not.toContain("Backlog Idea");
		expect(ics1.match(/BEGIN:VEVENT/g)?.length).toBe(2);

		const uids = [...ics1.matchAll(/^UID:(.+)$/gm)].map((m) => m[1]);
		expect(uids.length).toBe(2);
		expect(uids[0]).not.toBe(uids[1]);
	});

	it("folds long multi-byte UTF-8 lines to <= 75 octets without splitting characters", () => {
		const encoder = new TextEncoder();
		const longLine = `SUMMARY:${"Diseño — revisión rápida 🚀 ".repeat(8)}`;
		const folded = foldIcsLine(longLine);
		expect(folded).toContain("\r\n ");
		expect(folded).not.toContain("\uFFFD");
		for (const physicalLine of folded.split("\r\n")) {
			expect(encoder.encode(physicalLine).byteLength).toBeLessThanOrEqual(75);
		}
		const unfolded = folded.replace(/\r\n /g, "");
		expect(unfolded).toBe(longLine);
	});
});

describe("v2.2.0 paginated PDF Gantt, actionable risks, and Unlimited workload exports", () => {
	it("paginates a 30-task vector PDF Gantt across multiple pages without dropping the last task", () => {
		const ds = makeDataset(30);
		const bytes = buildPdfReport(
			ds,
			makeOptions({
				format: "pdf",
				pageSize: "a4",
				orientation: "landscape",
				sections: {
					includeKpis: true,
					includeGantt: true,
					includeRisks: false,
					includeWorkload: false,
					includeTable: false,
				},
			}),
		);
		const text = latin1.decode(bytes);
		const countMatch = /\/Count (\d+)/.exec(text);
		expect(Number.parseInt(countMatch?.[1] ?? "0", 10)).toBeGreaterThanOrEqual(2);
		expect(text).toContain("Dise\\361o");
		expect(text).toContain("Tarea n\\372mero 30");

		const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(text);
		const startXref = Number.parseInt(startXrefMatch?.[1] ?? "-1", 10);
		expect(latin1.decode(bytes.subarray(startXref, startXref + 4))).toBe("xref");
	});

	it("renders concrete risk details and Unlimited status across PDF, HTML, and Excel when capacityThreshold is 0", () => {
		const ds = makeDataset(2);
		ds.rows[0]!.fileName = "Critical Alpha";
		ds.rows[0]!.status = "In progress";
		ds.rows[0]!.progress = 20;
		ds.rows[0]!.startDate = toUtcDate(2026, 10, 1);
		ds.rows[0]!.endDate = toUtcDate(2026, 10, 10);
		ds.rows[1]!.fileName = "Blocked Beta";
		ds.rows[1]!.status = "Planned";
		ds.rows[1]!.progress = 0;
		ds.rows[1]!.startDate = toUtcDate(2026, 10, 5);
		ds.rows[1]!.endDate = toUtcDate(2026, 10, 15);
		ds.rows[1]!.dependsOn = ["Critical Alpha"];

		const esOpts = makeOptions({
			locale: "es",
			workloadCapacityThreshold: 0,
			today: toUtcDate(2026, 11, 23)!,
			sections: {
				includeKpis: true,
				includeGantt: false,
				includeRisks: true,
				includeWorkload: true,
				includeTable: false,
			},
		});

		const pdfText = latin1.decode(buildPdfReport(ds, { ...esOpts, format: "pdf" }));
		expect(pdfText).toContain("Elementos prioritarios a revisar");
		expect(pdfText).toContain("Critical Alpha -> Blocked Beta");
		expect(pdfText).toContain("Sin l\\355mite");

		const html = buildHtmlReport(ds, { ...esOpts, format: "html" });
		expect(html).toContain("Elementos prioritarios a revisar");
		expect(html).toContain("Critical Alpha → Blocked Beta");
		expect(html).toContain("<td>Sin límite</td>");

		const xlsxEntries = parseStoredZip(buildXlsxReport(ds, { ...esOpts, format: "xlsx" }));
		const sheet3 = decoder.decode(xlsxEntries.get("xl/worksheets/sheet3.xml"));
		expect(sheet3).toContain("Sin límite");
		expect(sheet3).not.toContain("Sobrecargado");

		const enXlsxEntries = parseStoredZip(buildXlsxReport(ds, { ...esOpts, locale: "en", format: "xlsx" }));
		const enSheet3 = decoder.decode(enXlsxEntries.get("xl/worksheets/sheet3.xml"));
		expect(enSheet3).toContain("Unlimited");
	});
});

interface ParsedPdfText {
	font: string;
	size: number;
	x: number;
	y: number;
	text: string;
	w: number;
}

function unescapePdfLiteral(raw: string): string {
	return raw.replace(/\\([()\\]|\d{3})/g, (_m, tok: string) => {
		if (tok === "(" || tok === ")" || tok === "\\") return tok;
		return String.fromCharCode(Number.parseInt(tok, 8));
	});
}

function extractPdfPageTexts(pdfBytes: Uint8Array): ParsedPdfText[][] {
	const latin = latin1.decode(pdfBytes);
	const pages: ParsedPdfText[][] = [];
	const streamRegex = /stream\n([\s\S]*?)\nendstream/g;
	let sm: RegExpExecArray | null;
	while ((sm = streamRegex.exec(latin)) !== null) {
		const body = sm[1] ?? "";
		if (!body.includes("BT ")) continue;
		const items: ParsedPdfText[] = [];
		const textRegex = /BT \/F([12]) ([\d.]+) Tf [\d. ]+ rg 1 0 0 1 ([\d.-]+) ([\d.-]+) Tm \(([\s\S]*?)\) Tj ET/g;
		let tm: RegExpExecArray | null;
		while ((tm = textRegex.exec(body)) !== null) {
			const font = tm[1] ?? "1";
			const size = Number.parseFloat(tm[2] ?? "8");
			const x = Number.parseFloat(tm[3] ?? "0");
			const y = Number.parseFloat(tm[4] ?? "0");
			const text = unescapePdfLiteral(tm[5] ?? "");
			const w = text.length * size * (font === "2" ? 0.58 : 0.53);
			items.push({ font, size, x, y, text, w });
		}
		pages.push(items);
	}
	return pages;
}

describe("v2.2.1 PDF zero-overlap geometry and clean wikilinks", () => {
	function makeRichProjectDataset(): NormalizedDataset {
		const base = makeDataset(6);
		base.columns.push(
			{ id: "note.owner", label: "owner" },
			{ id: "note.priority", label: "priority" },
			{ id: "note.depends_on", label: "depends_on" },
		);
		base.rows.forEach((row, idx) => {
			row.fileName = `0${idx + 1} Task alpha ${idx + 1}`;
			row.startDate = toUtcDate(2026, 10, 1 + idx * 2);
			row.endDate = toUtcDate(2026, 10, 10 + idx * 2);
			row.baselineEnd = toUtcDate(2026, 10, 6 + idx * 2);
			row.status = idx === 0 ? "Done" : idx < 4 ? "In progress" : "Planned";
			row.progress = idx === 0 ? 100 : 30;
			row.owner = idx % 2 === 0 ? "Alex, Jordan" : "Alex";
			row.assignees = idx % 2 === 0 ? ["Alex", "Jordan"] : ["Alex"];
			row.priority = idx % 2 === 0 ? "High" : "Medium";
			row.dependsOn = idx > 0 ? [`0${idx} Task alpha ${idx}`] : [];
			row.values["file.name"] = row.fileName;
			row.values["note.owner"] = row.owner;
			row.values["note.priority"] = row.priority;
			row.values["note.depends_on"] =
				idx === 1
					? "[[Projects/02 Architecture blueprint|Arch Blueprint]]"
					: idx > 1
						? "[[Projects/02 Architecture blueprint]]"
						: "";
		});
		return base;
	}

	it("never overlaps text, respects footer margins, keeps headings below risk bullets, and cleans wikilinks across A4/Letter Landscape & Portrait", () => {
		const ds = makeRichProjectDataset();
		const presets = [
			{ pageSize: "a4" as const, orientation: "landscape" as const, height: 595.28 },
			{ pageSize: "a4" as const, orientation: "portrait" as const, height: 841.89 },
			{ pageSize: "letter" as const, orientation: "landscape" as const, height: 612 },
			{ pageSize: "letter" as const, orientation: "portrait" as const, height: 792 },
		];

		for (const preset of presets) {
			const bytes = buildPdfReport(
				ds,
				makeOptions({
					format: "pdf",
					locale: "en",
					pageSize: preset.pageSize,
					orientation: preset.orientation,
					today: toUtcDate(2026, 11, 25)!,
					sections: {
						includeKpis: true,
						includeGantt: true,
						includeRisks: true,
						includeWorkload: true,
						includeTable: true,
					},
				}),
			);
			const pages = extractPdfPageTexts(bytes);
			expect(pages.length).toBeGreaterThanOrEqual(1);

			let lastBulletPos: { page: number; y: number } | null = null;
			let detailsHeadingPos: { page: number; y: number; size: number } | null = null;

			pages.forEach((items, pageIdx) => {
				for (const item of items) {
					expect(item.y).toBeLessThan(preset.height - 10);
					// Ignore footer line itself (topY = height - 22 => pdf y = 22)
					if (Math.abs(item.y - 22) > 0.5) {
						expect(item.y).toBeGreaterThan(33);
					}
					if (item.text.startsWith("- ")) {
						if (!lastBulletPos || pageIdx > lastBulletPos.page || (pageIdx === lastBulletPos.page && item.y < lastBulletPos.y)) {
							lastBulletPos = { page: pageIdx, y: item.y };
						}
					}
					if (item.text === "Item details") {
						detailsHeadingPos = { page: pageIdx, y: item.y, size: item.size };
					}
					expect(item.text).not.toContain("[[");
					expect(item.text).not.toContain("]]");
				}

				for (let i = 0; i < items.length; i += 1) {
					for (let j = i + 1; j < items.length; j += 1) {
						const a = items[i]!;
						const b = items[j]!;
						const xOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
						if (xOverlap > 1) {
							expect(
								Math.abs(a.y - b.y),
								`${preset.pageSize}/${preset.orientation} p${pageIdx + 1}: "${a.text}" vs "${b.text}"`,
							).toBeGreaterThanOrEqual(Math.min(a.size, b.size) * 0.9);
						}
					}
				}
			});

			expect(lastBulletPos).not.toBeNull();
			expect(detailsHeadingPos).not.toBeNull();
			if (lastBulletPos && detailsHeadingPos) {
				if (detailsHeadingPos.page === lastBulletPos.page) {
					expect(detailsHeadingPos.y).toBeLessThan(lastBulletPos.y - detailsHeadingPos.size);
				} else {
					expect(detailsHeadingPos.page).toBeGreaterThan(lastBulletPos.page);
				}
			}

			const fullPdfText = latin1.decode(bytes);
			expect(fullPdfText).toContain("02 Architecture blueprint");
			expect(fullPdfText).toContain("Arch Blueprint");
		}

		// Also verify HTML cleans wikilinks while preserving XSS escaping
		const xssDs = makeRichProjectDataset();
		xssDs.rows[1]!.values["note.depends_on"] = "[[<script>bad</script>|Safe Alias]]";
		const html = buildHtmlReport(
			xssDs,
			makeOptions({
				format: "html",
				locale: "en",
				sections: {
					includeKpis: false,
					includeGantt: false,
					includeRisks: false,
					includeWorkload: false,
					includeTable: true,
				},
			}),
		);
		expect(html).not.toContain("[[Projects/02 Architecture blueprint]]");
		expect(html).toContain("02 Architecture blueprint");
		expect(html).toContain("Safe Alias");
		expect(html).not.toContain("<script>bad</script>");
	});
});



