import type { CellScalar, NormalizedDataset, ReportExportOptions } from "../types";
import { t } from "../i18n";
import { classifyStatusTone, diffUtcDays, formatIsoDate } from "../gantt/date-parser";
import { computeSummaryKpis, resolveRowDates } from "../gantt/layout";

const encoder = new TextEncoder();

// Precomputed CRC-32 table (IEEE 802.3 polynomial 0xEDB88320).
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
	let c = i;
	for (let k = 0; k < 8; k += 1) {
		c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	}
	CRC_TABLE[i] = c >>> 0;
}

export function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (let i = 0; i < data.length; i += 1) {
		const idx = (crc ^ (data[i] ?? 0)) & 0xff;
		crc = (CRC_TABLE[idx] ?? 0) ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
	name: string;
	content: Uint8Array;
}

function writeU16(target: Uint8Array, offset: number, value: number): void {
	target[offset] = value & 0xff;
	target[offset + 1] = (value >>> 8) & 0xff;
}

function writeU32(target: Uint8Array, offset: number, value: number): void {
	target[offset] = value & 0xff;
	target[offset + 1] = (value >>> 8) & 0xff;
	target[offset + 2] = (value >>> 16) & 0xff;
	target[offset + 3] = (value >>> 24) & 0xff;
}

/**
 * Pure TypeScript ZIP writer using STORE (method 0) compression.
 * Compatible with Excel, Google Sheets, LibreOffice Calc, and Apple Numbers.
 */
function buildZip(entries: ZipEntry[]): Uint8Array {
	const localChunks: Uint8Array[] = [];
	const centralChunks: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBytes = encoder.encode(entry.name);
		const data = entry.content;
		const checksum = crc32(data);

		const localHeader = new Uint8Array(30 + nameBytes.length);
		writeU32(localHeader, 0, 0x04034b50); // Local file header signature
		writeU16(localHeader, 4, 20); // Version needed
		writeU16(localHeader, 6, 0x0800); // UTF-8 filename flag
		writeU16(localHeader, 8, 0); // Method: STORE
		writeU16(localHeader, 10, 0); // Mod time
		writeU16(localHeader, 12, 0x5421); // Mod date
		writeU32(localHeader, 14, checksum);
		writeU32(localHeader, 18, data.length);
		writeU32(localHeader, 22, data.length);
		writeU16(localHeader, 26, nameBytes.length);
		writeU16(localHeader, 28, 0);
		localHeader.set(nameBytes, 30);

		localChunks.push(localHeader, data);

		const centralHeader = new Uint8Array(46 + nameBytes.length);
		writeU32(centralHeader, 0, 0x02014b50); // Central directory signature
		writeU16(centralHeader, 4, 20); // Version made by
		writeU16(centralHeader, 6, 20); // Version needed
		writeU16(centralHeader, 8, 0x0800); // UTF-8 flag
		writeU16(centralHeader, 10, 0); // Method: STORE
		writeU16(centralHeader, 12, 0);
		writeU16(centralHeader, 14, 0x5421);
		writeU32(centralHeader, 16, checksum);
		writeU32(centralHeader, 20, data.length);
		writeU32(centralHeader, 24, data.length);
		writeU16(centralHeader, 28, nameBytes.length);
		writeU16(centralHeader, 30, 0);
		writeU16(centralHeader, 32, 0);
		writeU16(centralHeader, 34, 0);
		writeU16(centralHeader, 36, 0);
		writeU32(centralHeader, 38, 0);
		writeU32(centralHeader, 42, offset);
		centralHeader.set(nameBytes, 46);

		centralChunks.push(centralHeader);
		offset += localHeader.length + data.length;
	}

	const centralDirOffset = offset;
	let centralDirSize = 0;
	for (const chunk of centralChunks) {
		centralDirSize += chunk.length;
	}

	const eocd = new Uint8Array(22);
	writeU32(eocd, 0, 0x06054b50);
	writeU16(eocd, 4, 0);
	writeU16(eocd, 6, 0);
	writeU16(eocd, 8, entries.length);
	writeU16(eocd, 10, entries.length);
	writeU32(eocd, 12, centralDirSize);
	writeU32(eocd, 16, centralDirOffset);
	writeU16(eocd, 20, 0);

	const totalSize = offset + centralDirSize + eocd.length;
	const out = new Uint8Array(totalSize);
	let pos = 0;
	for (const chunk of localChunks) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	for (const chunk of centralChunks) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	out.set(eocd, pos);
	return out;
}

function sanitizeXmlText(input: string): string {
	// Strip XML 1.0 forbidden control characters without regex lookbehinds.
	let cleaned = "";
	for (let i = 0; i < input.length; i += 1) {
		const code = input.charCodeAt(i);
		const allowed =
			code === 0x09 ||
			code === 0x0a ||
			code === 0x0d ||
			(code >= 0x20 && code <= 0xd7ff) ||
			(code >= 0xe000 && code <= 0xfffd);
		cleaned += allowed ? input[i] : " ";
	}
	return cleaned
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function sanitizeSheetName(raw: string, fallback: string): string {
	const cleaned = raw.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);
	return cleaned || fallback;
}

function colIndexToLetter(index: number): string {
	let n = index + 1;
	let result = "";
	while (n > 0) {
		const rem = (n - 1) % 26;
		result = String.fromCharCode(65 + rem) + result;
		n = Math.floor((n - 1) / 26);
	}
	return result;
}

function buildCellXml(ref: string, value: CellScalar, styleIndex: number): string {
	if (value === null || value === undefined || value === "") {
		return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t></t></is></c>`;
	}
	if (typeof value === "number" && Number.isFinite(value)) {
		return `<c r="${ref}" s="${styleIndex}"><v>${value}</v></c>`;
	}
	if (typeof value === "boolean") {
		return `<c r="${ref}" s="${styleIndex}" t="b"><v>${value ? 1 : 0}</v></c>`;
	}
	const str = String(value);
	const preserve = str.startsWith(" ") || str.endsWith(" ") ? ' xml:space="preserve"' : "";
	return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t${preserve}>${sanitizeXmlText(str)}</t></is></c>`;
}

function buildColsXml(widths: number[]): string {
	const cols = widths.map(
		(w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(10, w))}" customWidth="1"/>`,
	);
	return `<cols>${cols.join("")}</cols>`;
}

function buildDataSheetXml(dataset: NormalizedDataset): string {
	const colCount = Math.max(1, dataset.columns.length);
	const widths = dataset.columns.map((c) => c.label.length + 4);
	for (const row of dataset.rows) {
		dataset.columns.forEach((col, i) => {
			const len = (row.values[col.id] ?? "").length + 3;
			if (len > (widths[i] ?? 0)) {
				widths[i] = len;
			}
		});
	}

	const rowXmls: string[] = [];
	const headerCells = dataset.columns
		.map((col, ci) => buildCellXml(`${colIndexToLetter(ci)}1`, col.label, 1))
		.join("");
	rowXmls.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`);

	dataset.rows.forEach((row, ri) => {
		const rowNum = ri + 2;
		const styleIndex = ri % 2 === 1 ? 2 : 0;
		const cells = dataset.columns
			.map((col, ci) => {
				const rawVal = row.rawValues[col.id];
				const cellVal: CellScalar =
					rawVal !== undefined ? rawVal : (row.values[col.id] ?? "");
				return buildCellXml(`${colIndexToLetter(ci)}${rowNum}`, cellVal, styleIndex);
			})
			.join("");
		rowXmls.push(`<row r="${rowNum}">${cells}</row>`);
	});

	const lastCol = colIndexToLetter(colCount - 1);
	const lastRow = Math.max(1, dataset.rows.length + 1);

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  ${buildColsXml(widths)}
  <sheetData>${rowXmls.join("")}</sheetData>
  <autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}

function buildSummarySheetXml(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string {
	const { locale } = options;
	const today = options.today ?? new Date();
	const kpis = computeSummaryKpis(dataset, today, options.highlightOverdue);
	const title = options.title.trim() || dataset.title;

	const rows: string[] = [];
	rows.push(`<row r="1" ht="26" customHeight="1">${buildCellXml("A1", title, 1)}${buildCellXml("B1", formatIsoDate(dataset.generatedAt), 1)}</row>`);

	const kpiPairs: Array<[string, CellScalar]> = [
		[t(locale, "kpiTotal"), kpis.totalItems],
		[t(locale, "kpiScheduled"), kpis.scheduledItems],
		[t(locale, "kpiUnscheduled"), kpis.unscheduledItems],
		[t(locale, "kpiCompleted"), kpis.completedItems],
		[t(locale, "kpiInProgress"), kpis.inProgressItems],
		[t(locale, "kpiOverdue"), kpis.overdueItems],
		[`${t(locale, "kpiAvgProgress")} (%)`, kpis.averageProgress],
	];

	kpiPairs.forEach(([label, val], idx) => {
		const rn = idx + 3;
		rows.push(`<row r="${rn}">${buildCellXml(`A${rn}`, label, 3)}${buildCellXml(`B${rn}`, val, idx % 2 === 1 ? 2 : 0)}</row>`);
	});

	const tableHeaderRow = 12;
	const headers = [
		t(locale, "reportColItem"),
		t(locale, "reportColGroup"),
		t(locale, "reportColStart"),
		t(locale, "reportColEnd"),
		t(locale, "reportColDays"),
		t(locale, "reportColStatus"),
		`${t(locale, "reportColProgress")} (%)`,
		t(locale, "reportColOverdue"),
	];
	rows.push(
		`<row r="${tableHeaderRow}" ht="22" customHeight="1">${headers
			.map((h, ci) => buildCellXml(`${colIndexToLetter(ci)}${tableHeaderRow}`, h, 1))
			.join("")}</row>`,
	);

	dataset.rows.forEach((row, idx) => {
		const rn = tableHeaderRow + 1 + idx;
		const resolved = resolveRowDates(row);
		const tone = classifyStatusTone(
			row.status,
			row.progress,
			resolved ? resolved.endDate : null,
			today,
			options.highlightOverdue,
		);
		const durationDays = resolved ? Math.max(1, diffUtcDays(resolved.startDate, resolved.endDate) + 1) : null;
		const progressVal = row.progress !== null ? row.progress : tone === "done" ? 100 : 0;
		const styleIndex = tone === "overdue" ? 4 : idx % 2 === 1 ? 2 : 0;
		const values: CellScalar[] = [
			row.fileName,
			row.groupKey || "",
			resolved ? formatIsoDate(resolved.startDate) : "",
			resolved ? formatIsoDate(resolved.endDate) : "",
			durationDays,
			row.status || t(locale, tone === "done" ? "statusDone" : tone === "in-progress" ? "statusInProgress" : tone === "blocked" ? "statusBlocked" : tone === "overdue" ? "statusOverdue" : "statusPlanned"),
			progressVal,
			tone === "overdue" ? t(locale, "reportYes") : t(locale, "reportNo"),
		];
		rows.push(
			`<row r="${rn}">${values
				.map((v, ci) => buildCellXml(`${colIndexToLetter(ci)}${rn}`, v, styleIndex))
				.join("")}</row>`,
		);
	});

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${buildColsXml([28, 18, 14, 14, 10, 16, 14, 12])}
  <sheetData>${rows.join("")}</sheetData>
</worksheet>`;
}

/**
 * Generates a styled, two-sheet OOXML Excel (.xlsx) workbook with zero runtime dependencies.
 * Sheet 1: Data (frozen header, auto-filter, auto-width, typed cells)
 * Sheet 2: Schedule summary (KPI metrics, durations, overdue highlighting)
 */
export function buildXlsxReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): Uint8Array {
	const dataSheetName = sanitizeSheetName(t(options.locale, "reportDataSheet"), "Data");
	const summarySheetName = sanitizeSheetName(t(options.locale, "reportSummarySheet"), "Summary");

	const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

	const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

	const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${sanitizeXmlText(dataSheetName)}" sheetId="1" r:id="rId1"/>
    <sheet name="${sanitizeXmlText(summarySheetName)}" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

	const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

	// Style indices:
	// 0 = normal, 1 = bold slate header, 2 = zebra row, 3 = bold label, 4 = overdue soft red
	const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

	const sheet1Xml = buildDataSheetXml(dataset);
	const sheet2Xml = buildSummarySheetXml(dataset, options);

	return buildZip([
		{ name: "[Content_Types].xml", content: encoder.encode(contentTypesXml) },
		{ name: "_rels/.rels", content: encoder.encode(rootRelsXml) },
		{ name: "xl/workbook.xml", content: encoder.encode(workbookXml) },
		{ name: "xl/_rels/workbook.xml.rels", content: encoder.encode(workbookRelsXml) },
		{ name: "xl/styles.xml", content: encoder.encode(stylesXml) },
		{ name: "xl/worksheets/sheet1.xml", content: encoder.encode(sheet1Xml) },
		{ name: "xl/worksheets/sheet2.xml", content: encoder.encode(sheet2Xml) },
	]);
}
