import type { CellScalar, NormalizedDataset, ReportExportOptions } from "../types";
import { normalizeHexColor } from "../types";
import { t } from "../i18n";
import { classifyStatusTone, diffUtcDays, formatIsoDate } from "../gantt/date-parser";
import { computeScheduleInsights } from "../gantt/insights";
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

function buildZip(entries: ZipEntry[]): Uint8Array {
	const localChunks: Uint8Array[] = [];
	const centralChunks: Uint8Array[] = [];
	let offset = 0;

	for (const entry of entries) {
		const nameBytes = encoder.encode(entry.name);
		const data = entry.content;
		const checksum = crc32(data);

		const localHeader = new Uint8Array(30 + nameBytes.length);
		writeU32(localHeader, 0, 0x04034b50);
		writeU16(localHeader, 4, 20);
		writeU16(localHeader, 6, 0x0800);
		writeU16(localHeader, 8, 0);
		writeU16(localHeader, 10, 0);
		writeU16(localHeader, 12, 0x5421);
		writeU32(localHeader, 14, checksum);
		writeU32(localHeader, 18, data.length);
		writeU32(localHeader, 22, data.length);
		writeU16(localHeader, 26, nameBytes.length);
		writeU16(localHeader, 28, 0);
		localHeader.set(nameBytes, 30);

		localChunks.push(localHeader, data);

		const centralHeader = new Uint8Array(46 + nameBytes.length);
		writeU32(centralHeader, 0, 0x02014b50);
		writeU16(centralHeader, 4, 20);
		writeU16(centralHeader, 6, 20);
		writeU16(centralHeader, 8, 0x0800);
		writeU16(centralHeader, 10, 0);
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

function buildFormulaCellXml(ref: string, formula: string, cachedValue: number, styleIndex: number): string {
	const safeCached = Number.isFinite(cachedValue) ? cachedValue : 0;
	return `<c r="${ref}" s="${styleIndex}"><f>${sanitizeXmlText(formula)}</f><v>${safeCached}</v></c>`;
}

function buildColsXml(widths: number[]): string {
	const cols = widths.map(
		(w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(10, w))}" customWidth="1"/>`,
	);
	return `<cols>${cols.join("")}</cols>`;
}

function buildDataSheetXml(dataset: NormalizedDataset, options: ReportExportOptions): string {
	const rawCols =
		options.selectedColumnIds && options.selectedColumnIds.length > 0
			? dataset.columns.filter((c) => options.selectedColumnIds?.includes(c.id))
			: dataset.columns;
	const columns = rawCols.length > 0 ? rawCols : [{ id: "file.name", label: t(options.locale, "reportColItem") }];
	const colCount = Math.max(1, columns.length);
	const widths = columns.map((c) => c.label.length + 4);
	for (const row of dataset.rows) {
		columns.forEach((col, i) => {
			const len = (row.values[col.id] ?? "").length + 3;
			if (len > (widths[i] ?? 0)) {
				widths[i] = len;
			}
		});
	}

	const rowXmls: string[] = [];
	const headerCells = columns
		.map((col, ci) => buildCellXml(`${colIndexToLetter(ci)}1`, col.label, 1))
		.join("");
	rowXmls.push(`<row r="1" ht="24" customHeight="1">${headerCells}</row>`);

	dataset.rows.forEach((row, ri) => {
		const rowNum = ri + 2;
		const styleIndex = ri % 2 === 1 ? 2 : 0;
		const cells = columns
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
	const insights = computeScheduleInsights(dataset, {
		capacityThreshold: options.workloadCapacityThreshold ?? 2,
		locale,
		today,
	});
	const criticalSet = new Set(insights.criticalChain.map((c) => c.filePath));
	const title = options.title.trim() || dataset.title;
	const yesStr = t(locale, "reportYes");
	const doneStr = t(locale, "statusDone");
	const inProgStr = t(locale, "statusInProgress");

	const tableHeaderRow = 14;
	const firstDataRow = tableHeaderRow + 1;
	const lastDataRow = Math.max(firstDataRow, tableHeaderRow + dataset.rows.length);
	const hasRows = dataset.rows.length > 0;

	const rows: string[] = [];
	rows.push(`<row r="1" ht="26" customHeight="1">${buildCellXml("A1", title, 1)}${buildCellXml("B1", formatIsoDate(dataset.generatedAt), 1)}</row>`);

	const kpiDefs: Array<{ label: string; formula?: string; cached: number }> = [
		{ label: t(locale, "kpiTotal"), formula: hasRows ? `COUNTA(A${firstDataRow}:A${lastDataRow})` : undefined, cached: kpis.totalItems },
		{ label: t(locale, "kpiScheduled"), cached: kpis.scheduledItems },
		{ label: t(locale, "kpiUnscheduled"), cached: kpis.unscheduledItems },
		{ label: t(locale, "kpiCompleted"), formula: hasRows ? `COUNTIF(H${firstDataRow}:H${lastDataRow},"${doneStr}")` : undefined, cached: kpis.completedItems },
		{ label: t(locale, "kpiInProgress"), formula: hasRows ? `COUNTIF(H${firstDataRow}:H${lastDataRow},"${inProgStr}")` : undefined, cached: kpis.inProgressItems },
		{ label: t(locale, "kpiOverdue"), formula: hasRows ? `COUNTIF(J${firstDataRow}:J${lastDataRow},"${yesStr}")` : undefined, cached: kpis.overdueItems },
		{ label: `${t(locale, "kpiAvgProgress")} (%)`, formula: hasRows ? `ROUND(AVERAGE(I${firstDataRow}:I${lastDataRow}),0)` : undefined, cached: kpis.averageProgress },
		{ label: t(locale, "insightsHealthScore"), cached: insights.healthScore },
		{ label: t(locale, "reportTotalDays"), formula: hasRows ? `SUM(G${firstDataRow}:G${lastDataRow})` : undefined, cached: dataset.rows.reduce((sum, r) => {
			const res = resolveRowDates(r);
			return sum + (res ? Math.max(1, diffUtcDays(res.startDate, res.endDate) + 1) : 0);
		}, 0) },
	];

	kpiDefs.forEach((item, idx) => {
		const rn = idx + 3;
		const st = idx % 2 === 1 ? 2 : 0;
		const valCell = item.formula
			? buildFormulaCellXml(`B${rn}`, item.formula, item.cached, st)
			: buildCellXml(`B${rn}`, item.cached, st);
		rows.push(`<row r="${rn}">${buildCellXml(`A${rn}`, item.label, 3)}${valCell}</row>`);
	});

	const headers = [
		t(locale, "reportColItem"),
		t(locale, "reportColGroup"),
		t(locale, "editPriorityLabel"),
		t(locale, "createOwnerLabel"),
		t(locale, "reportColStart"),
		t(locale, "reportColEnd"),
		t(locale, "reportColDays"),
		t(locale, "reportColStatus"),
		`${t(locale, "reportColProgress")} (%)`,
		t(locale, "reportColOverdue"),
		t(locale, "reportColVariance"),
		t(locale, "reportColCritical"),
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
		const progressVal: CellScalar = tone === "done" ? 100 : row.progress;
		const canonicalStatus =
			tone === "done"
				? doneStr
				: tone === "in-progress"
					? inProgStr
					: tone === "blocked"
						? t(locale, "statusBlocked")
						: tone === "overdue"
							? t(locale, "statusOverdue")
							: t(locale, "statusPlanned");
		const varianceDays =
			resolved && row.baselineEnd ? diffUtcDays(row.baselineEnd, resolved.endDate) : null;
		const isCrit = criticalSet.has(row.filePath);
		const styleIndex = tone === "overdue" ? 4 : isCrit ? 5 : idx % 2 === 1 ? 2 : 0;

		const values: CellScalar[] = [
			row.fileName,
			row.groupKey || "",
			row.priority || "",
			row.owner || "",
			resolved ? formatIsoDate(resolved.startDate) : "",
			resolved ? formatIsoDate(resolved.endDate) : "",
			durationDays,
			canonicalStatus,
			progressVal,
			tone === "overdue" ? yesStr : t(locale, "reportNo"),
			varianceDays,
			isCrit ? yesStr : t(locale, "reportNo"),
		];
		rows.push(
			`<row r="${rn}">${values
				.map((v, ci) => buildCellXml(`${colIndexToLetter(ci)}${rn}`, v, styleIndex))
				.join("")}</row>`,
		);
	});

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${buildColsXml([28, 16, 12, 16, 13, 13, 9, 15, 13, 11, 13, 12])}
  <sheetData>${rows.join("")}</sheetData>
</worksheet>`;
}

function buildWorkloadSheetXml(dataset: NormalizedDataset, options: ReportExportOptions): string {
	const { locale } = options;
	const insights = computeScheduleInsights(dataset, {
		capacityThreshold: options.workloadCapacityThreshold ?? 2,
		locale,
		today: options.today,
	});
	const { workload } = insights;
	const rows: string[] = [];

	const headers = [
		t(locale, "createOwnerLabel"),
		t(locale, "kpiTotal"),
		t(locale, "workloadActive"),
		t(locale, "kpiCompleted"),
		t(locale, "kpiOverdue"),
		t(locale, "workloadPeak"),
		t(locale, "workloadOverloadPeriods"),
		t(locale, "reportColStatus"),
	];
	rows.push(
		`<row r="1" ht="24" customHeight="1">${headers
			.map((h, ci) => buildCellXml(`${colIndexToLetter(ci)}1`, h, 1))
			.join("")}</row>`,
	);

	const isUnlimited = workload.capacityThreshold === 0;
	workload.owners.forEach((owner, idx) => {
		const rn = idx + 2;
		const isOver = owner.overloadedBuckets > 0;
		const st = isOver ? 4 : idx % 2 === 1 ? 2 : 0;
		const statusLabel = isUnlimited
			? t(locale, "workloadStatusUnlimited")
			: isOver
				? t(locale, "workloadOverloaded")
				: t(locale, "workloadBalanced");
		const vals: CellScalar[] = [
			owner.owner,
			owner.total,
			owner.active,
			owner.completed,
			owner.overdue,
			owner.peakLoad,
			owner.overloadedBuckets,
			statusLabel,
		];
		rows.push(
			`<row r="${rn}">${vals
				.map((v, ci) => buildCellXml(`${colIndexToLetter(ci)}${rn}`, v, st))
				.join("")}</row>`,
		);
	});

	if (workload.owners.length > 0) {
		const lastRow = workload.owners.length + 1;
		const totalRow = lastRow + 1;
		const sumTotal = workload.owners.reduce((a, o) => a + o.total, 0);
		const sumActive = workload.owners.reduce((a, o) => a + o.active, 0);
		const sumDone = workload.owners.reduce((a, o) => a + o.completed, 0);
		const sumOverdue = workload.owners.reduce((a, o) => a + o.overdue, 0);
		const maxPeak = workload.owners.reduce((a, o) => Math.max(a, o.peakLoad), 0);
		const sumOverBuckets = workload.owners.reduce((a, o) => a + o.overloadedBuckets, 0);

		rows.push(
			`<row r="${totalRow}">${[
				buildCellXml(`A${totalRow}`, t(locale, "kpiTotal"), 3),
				buildFormulaCellXml(`B${totalRow}`, `SUM(B2:B${lastRow})`, sumTotal, 3),
				buildFormulaCellXml(`C${totalRow}`, `SUM(C2:C${lastRow})`, sumActive, 3),
				buildFormulaCellXml(`D${totalRow}`, `SUM(D2:D${lastRow})`, sumDone, 3),
				buildFormulaCellXml(`E${totalRow}`, `SUM(E2:E${lastRow})`, sumOverdue, 3),
				buildFormulaCellXml(`F${totalRow}`, `MAX(F2:F${lastRow})`, maxPeak, 3),
				buildFormulaCellXml(`G${totalRow}`, `SUM(G2:G${lastRow})`, sumOverBuckets, 3),
				buildCellXml(`H${totalRow}`, "", 3),
			].join("")}</row>`,
		);
	}

	return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  ${buildColsXml([24, 12, 12, 13, 12, 15, 16, 16])}
  <sheetData>${rows.join("")}</sheetData>
</worksheet>`;
}

/**
 * Generates a styled, 3-sheet OOXML Excel (.xlsx) workbook with live Excel formulas
 * and zero runtime dependencies:
 * - Sheet 1: Data (frozen header, auto-filter, column selection)
 * - Sheet 2: Schedule summary (live COUNTA/COUNTIF/AVERAGE/SUM formulas + variance + CPM)
 * - Sheet 3: Team workload (per-owner capacity + live SUM/MAX totals + overload alerts)
 */
export function buildXlsxReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): Uint8Array {
	const dataSheetName = sanitizeSheetName(t(options.locale, "reportDataSheet"), "Data");
	const summarySheetName = sanitizeSheetName(t(options.locale, "reportSummarySheet"), "Summary");
	const workloadSheetName = sanitizeSheetName(t(options.locale, "tabWorkload"), "Workload");
	const headerHex = `FF${normalizeHexColor(options.accentColor, "#1e293b").replace("#", "").toUpperCase()}`;

	const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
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
    <sheet name="${sanitizeXmlText(workloadSheetName)}" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

	const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

	// Style indices:
	// 0 = normal, 1 = bold header, 2 = zebra row, 3 = bold summary label/total, 4 = overdue/overloaded red, 5 = critical soft amber
	const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="${headerHex}"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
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
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

	const sheet1Xml = buildDataSheetXml(dataset, options);
	const sheet2Xml = buildSummarySheetXml(dataset, options);
	const sheet3Xml = buildWorkloadSheetXml(dataset, options);

	return buildZip([
		{ name: "[Content_Types].xml", content: encoder.encode(contentTypesXml) },
		{ name: "_rels/.rels", content: encoder.encode(rootRelsXml) },
		{ name: "xl/workbook.xml", content: encoder.encode(workbookXml) },
		{ name: "xl/_rels/workbook.xml.rels", content: encoder.encode(workbookRelsXml) },
		{ name: "xl/styles.xml", content: encoder.encode(stylesXml) },
		{ name: "xl/worksheets/sheet1.xml", content: encoder.encode(sheet1Xml) },
		{ name: "xl/worksheets/sheet2.xml", content: encoder.encode(sheet2Xml) },
		{ name: "xl/worksheets/sheet3.xml", content: encoder.encode(sheet3Xml) },
	]);
}
