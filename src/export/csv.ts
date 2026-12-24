import type { NormalizedDataset } from "../types";

export interface CsvExportOptions {
	includeBom?: boolean;
	sanitizeFormulas?: boolean;
}

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function sanitizeCsvFormula(value: string): string {
	if (FORMULA_PREFIX_REGEX.test(value)) {
		return `'${value}`;
	}
	return value;
}

function escapeCsvField(raw: string, sanitizeFormulas: boolean): string {
	const value = sanitizeFormulas ? sanitizeCsvFormula(raw) : raw;
	if (
		value.includes('"') ||
		value.includes(",") ||
		value.includes("\n") ||
		value.includes("\r")
	) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/**
 * Serializes a NormalizedDataset to RFC 4180 CSV with optional UTF-8 BOM
 * (improves Spanish accent handling in Excel) and formula-injection protection.
 */
export function buildCsvReport(
	dataset: NormalizedDataset,
	options: CsvExportOptions = {},
): string {
	const includeBom = options.includeBom ?? true;
	const sanitizeFormulas = options.sanitizeFormulas ?? true;

	const headerRow = dataset.columns
		.map((col) => escapeCsvField(col.label, sanitizeFormulas))
		.join(",");

	const dataRows = dataset.rows.map((row) =>
		dataset.columns
			.map((col) => escapeCsvField(row.values[col.id] ?? "", sanitizeFormulas))
			.join(","),
	);

	const body = [headerRow, ...dataRows].join("\r\n");
	return includeBom ? `\uFEFF${body}\r\n` : `${body}\r\n`;
}
