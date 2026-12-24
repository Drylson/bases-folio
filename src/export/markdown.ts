import type { NormalizedDataset, ReportExportOptions } from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "../gantt/date-parser";
import { buildGanttLayout } from "../gantt/layout";

function escapeMarkdownCell(text: string): string {
	return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function sanitizeMermaidText(text: string): string {
	return text.replace(/[:;,[\]{}<>|#]/g, " ").replace(/\s+/g, " ").trim() || "Item";
}

function escapeYamlString(text: string): string {
	return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ")}"`;
}

/**
 * Generates an Obsidian-native Markdown executive brief containing YAML metadata,
 * KPI callout, escaped Markdown table, and a Mermaid gantt chart for scheduled rows.
 */
export function buildMarkdownReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string {
	const { locale } = options;
	const layout = buildGanttLayout(dataset, {
		scale: options.zoomScale,
		locale,
		highlightOverdue: options.highlightOverdue,
		today: options.today,
	});
	const { kpis } = layout;
	const generatedIso = formatIsoDate(dataset.generatedAt);
	const reportTitle = options.title.trim() || dataset.title;

	const lines: string[] = [];
	lines.push("---");
	lines.push(`title: ${escapeYamlString(reportTitle)}`);
	lines.push(`source_base: ${escapeYamlString(dataset.baseName)}`);
	lines.push(`exported_at: ${generatedIso}`);
	lines.push(`total_items: ${kpis.totalItems}`);
	lines.push(`average_progress: ${kpis.averageProgress}`);
	lines.push("---");
	lines.push("");
	lines.push(`# ${reportTitle}`);
	if (options.subtitle.trim()) {
		lines.push(`*${options.subtitle.trim()}*`);
	}
	lines.push("");
	lines.push(`> [!summary] ${t(locale, "reportGeneratedOn")}: ${generatedIso}`);
	lines.push(
		`> - **${t(locale, "kpiTotal")}:** ${kpis.totalItems} · **${t(locale, "kpiScheduled")}:** ${kpis.scheduledItems} · **${t(locale, "kpiUnscheduled")}:** ${kpis.unscheduledItems}`,
	);
	lines.push(
		`> - **${t(locale, "kpiCompleted")}:** ${kpis.completedItems} · **${t(locale, "kpiInProgress")}:** ${kpis.inProgressItems} · **${t(locale, "kpiOverdue")}:** ${kpis.overdueItems}`,
	);
	lines.push(`> - **${t(locale, "kpiAvgProgress")}:** ${kpis.averageProgress}%`);
	lines.push("");

	if (layout.bars.length > 0) {
		lines.push(`## ${t(locale, "reportTimelineHeading")}`);
		lines.push("");
		lines.push("```mermaid");
		lines.push("gantt");
		lines.push(`    title ${sanitizeMermaidText(reportTitle)}`);
		lines.push("    dateFormat YYYY-MM-DD");

		let currentGroup = "__initial__";
		for (const bar of layout.bars) {
			if (bar.groupKey !== currentGroup) {
				currentGroup = bar.groupKey;
				if (currentGroup) {
					lines.push(`    section ${sanitizeMermaidText(currentGroup)}`);
				}
			}
			const label = sanitizeMermaidText(bar.label);
			const start = formatIsoDate(bar.startDate);
			const end = formatIsoDate(bar.endDate);
			const tags: string[] = [];
			if (bar.isMilestone) {
				tags.push("milestone");
			}
			if (bar.statusTone === "done") {
				tags.push("done");
			} else if (bar.statusTone === "in-progress") {
				tags.push("active");
			} else if (bar.statusTone === "overdue" || bar.statusTone === "blocked") {
				tags.push("crit");
			}
			const tagPrefix = tags.length > 0 ? `${tags.join(", ")}, ` : "";
			if (bar.isMilestone) {
				lines.push(`    ${label} :${tagPrefix}${start}, 0d`);
			} else {
				lines.push(`    ${label} :${tagPrefix}${start}, ${end}`);
			}
		}
		lines.push("```");
		lines.push("");
	}

	lines.push(`## ${t(locale, "reportDetailsHeading")}`);
	lines.push("");
	const headers = dataset.columns.map((c) => escapeMarkdownCell(c.label));
	const divider = dataset.columns.map(() => "---");
	lines.push(`| ${headers.join(" | ")} |`);
	lines.push(`| ${divider.join(" | ")} |`);

	for (const row of dataset.rows) {
		const cells = dataset.columns.map((col) => escapeMarkdownCell(row.values[col.id] ?? ""));
		lines.push(`| ${cells.join(" | ")} |`);
	}

	if (options.footer.trim()) {
		lines.push("");
		lines.push("---");
		lines.push(`*${options.footer.trim()}*`);
	}

	lines.push("");
	return lines.join("\n");
}
