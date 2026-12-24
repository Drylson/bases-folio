import { normalizePath, TFile, TFolder, type App } from "obsidian";
import type { ExportFormat, NormalizedDataset, ReportExportOptions } from "../types";
import { buildGanttLayout } from "../gantt/layout";
import { buildGanttSvgString } from "../gantt/svg-renderer";
import { buildCsvReport } from "./csv";
import { buildHtmlReport } from "./html";
import { buildMarkdownReport } from "./markdown";
import { buildPdfReport } from "./pdf";
import { buildXlsxReport } from "./xlsx";

export function sanitizeFilenameSegment(name: string): string {
	const cleaned = name
		.replace(/[\\/:*?"<>|]/g, "-")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 80);
	return cleaned || "bases-folio-report";
}

export function getExtensionForFormat(format: ExportFormat): string {
	switch (format) {
		case "csv":
			return "csv";
		case "markdown":
			return "md";
		case "pdf":
			return "pdf";
		case "xlsx":
			return "xlsx";
		case "html":
			return "html";
		case "svg":
			return "svg";
	}
}

async function ensureFolderExists(app: App, folderPath: string): Promise<string> {
	const normalized = normalizePath(folderPath.trim() || "Exports/Bases Folio");
	if (!normalized || normalized === "/") {
		return "";
	}
	const parts = normalized.split("/");
	let current = "";
	for (const part of parts) {
		if (!part) continue;
		current = current ? `${current}/${part}` : part;
		const existing = app.vault.getAbstractFileByPath(current);
		if (!existing) {
			await app.vault.createFolder(current);
		} else if (!(existing instanceof TFolder)) {
			throw new Error(`Path "${current}" exists and is not a folder.`);
		}
	}
	return normalized;
}

function buildUniquePath(app: App, folder: string, baseStem: string, ext: string): string {
	const candidate = normalizePath(folder ? `${folder}/${baseStem}.${ext}` : `${baseStem}.${ext}`);
	if (!app.vault.getAbstractFileByPath(candidate)) {
		return candidate;
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
	const stamped = normalizePath(
		folder ? `${folder}/${baseStem}-${stamp}.${ext}` : `${baseStem}-${stamp}.${ext}`,
	);
	if (!app.vault.getAbstractFileByPath(stamped)) {
		return stamped;
	}
	let counter = 2;
	while (counter < 100) {
		const numbered = normalizePath(
			folder
				? `${folder}/${baseStem}-${stamp}-${counter}.${ext}`
				: `${baseStem}-${stamp}-${counter}.${ext}`,
		);
		if (!app.vault.getAbstractFileByPath(numbered)) {
			return numbered;
		}
		counter += 1;
	}
	throw new Error("Could not determine a unique export filename.");
}

export function generateReportArtifact(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string | Uint8Array {
	switch (options.format) {
		case "csv":
			return buildCsvReport(dataset, {
				includeBom: options.csvIncludeBom,
				sanitizeFormulas: options.csvSanitizeFormulas,
			});
		case "markdown":
			return buildMarkdownReport(dataset, options);
		case "html":
			return buildHtmlReport(dataset, options);
		case "svg": {
			const layout = buildGanttLayout(dataset, {
				scale: options.zoomScale,
				locale: options.locale,
				highlightOverdue: options.highlightOverdue,
				today: options.today,
			});
			return buildGanttSvgString(
				layout,
				options.locale,
				options.theme,
				options.title.trim() || dataset.title,
			);
		}
		case "xlsx":
			return buildXlsxReport(dataset, options);
		case "pdf":
			return buildPdfReport(dataset, options);
	}
}

export async function exportReportToVault(
	app: App,
	exportFolder: string,
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): Promise<TFile> {
	const folder = await ensureFolderExists(app, exportFolder);
	const ext = getExtensionForFormat(options.format);
	const stem = sanitizeFilenameSegment(options.title.trim() || dataset.baseName || dataset.title);
	const targetPath = buildUniquePath(app, folder, stem, ext);
	const artifact = generateReportArtifact(dataset, options);

	if (typeof artifact === "string") {
		return app.vault.create(targetPath, artifact);
	}
	const copy = new Uint8Array(artifact.byteLength);
	copy.set(artifact);
	return app.vault.createBinary(targetPath, copy.buffer);
}
