import type { NormalizedDataset, ReportExportOptions, ReportTheme } from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "../gantt/date-parser";
import { buildGanttLayout } from "../gantt/layout";
import { buildGanttSvgString } from "../gantt/svg-renderer";

function escapeHtml(input: string): string {
	return input
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

function getThemeCss(theme: ReportTheme): string {
	if (theme === "minimal") {
		return `
:root {
  --bg: #ffffff;
  --surface: #f8fafc;
  --header-bg: #f1f5f9;
  --header-fg: #0f172a;
  --border: #cbd5e1;
  --text: #0f172a;
  --muted: #475569;
  --accent: #0f172a;
  --kpi-bg: #f8fafc;
}`;
	}
	if (theme === "editorial") {
		return `
:root {
  --bg: #fffdf9;
  --surface: #f7f3ec;
  --header-bg: #3f3830;
  --header-fg: #fdfaf5;
  --border: #d6cbb8;
  --text: #292524;
  --muted: #6c635a;
  --accent: #8b5a2b;
  --kpi-bg: #f7f3ec;
}`;
	}
	return `
:root {
  --bg: #f1f5f9;
  --surface: #ffffff;
  --header-bg: #0f172a;
  --header-fg: #f8fafc;
  --border: #cbd5e1;
  --text: #0f172a;
  --muted: #64748b;
  --accent: #4f46e5;
  --kpi-bg: #f8fafc;
}`;
}

/**
 * Generates a fully self-contained, zero-external-dependency HTML executive report
 * with print-ready CSS, KPI cards, embedded vector SVG Gantt chart, and styled table.
 */
export function buildHtmlReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string {
	const { locale, theme } = options;
	const layout = buildGanttLayout(dataset, {
		scale: options.zoomScale,
		locale,
		highlightOverdue: options.highlightOverdue,
		today: options.today,
	});
	const { kpis } = layout;
	const title = options.title.trim() || dataset.title;
	const subtitle = options.subtitle.trim();
	const footer = options.footer.trim() || t(locale, "reportFooterDefault");
	const generatedStr = formatIsoDate(dataset.generatedAt);

	const svgBlock =
		layout.bars.length > 0
			? `<section class="section">
  <h2>${escapeHtml(t(locale, "reportTimelineHeading"))}</h2>
  <div class="gantt-wrap">${buildGanttSvgString(layout, locale, theme)}</div>
</section>`
			: "";

	const headerCells = dataset.columns
		.map((col) => `<th>${escapeHtml(col.label)}</th>`)
		.join("");

	const bodyRows = dataset.rows
		.map((row) => {
			const cells = dataset.columns
				.map((col) => `<td>${escapeHtml(row.values[col.id] ?? "")}</td>`)
				.join("");
			return `<tr>${cells}</tr>`;
		})
		.join("\n");

	return `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
${getThemeCss(theme)}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 24px;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.45;
}
.sheet {
  max-width: 1180px;
  margin: 0 auto;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}
.hero {
  background: var(--header-bg);
  color: var(--header-fg);
  padding: 28px 32px;
}
.hero h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
.hero .subtitle { margin: 0; opacity: 0.88; font-size: 14px; }
.hero .meta { margin-top: 10px; font-size: 12px; opacity: 0.78; }
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
  gap: 12px;
  padding: 20px 32px 0;
}
.kpi {
  background: var(--kpi-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px 14px;
}
.kpi-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.kpi-value { font-size: 22px; font-weight: 700; margin-top: 2px; color: var(--text); }
.kpi-overdue .kpi-value { color: #dc2626; }
.section { padding: 24px 32px; }
.section h2 { margin: 0 0 12px; font-size: 16px; border-bottom: 2px solid var(--accent); padding-bottom: 6px; display: inline-block; }
.gantt-wrap {
  overflow-x: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #ffffff;
}
.table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; font-size: 13px; background: #ffffff; }
thead { background: var(--header-bg); color: var(--header-fg); display: table-header-group; }
th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
tbody tr:nth-child(even) { background: rgba(100, 116, 139, 0.05); }
.footer {
  padding: 14px 32px;
  font-size: 11px;
  color: var(--muted);
  border-top: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
@media print {
  body { padding: 0; background: #ffffff; }
  .sheet { border: none; border-radius: 0; max-width: none; }
  .section { padding: 16px 0; break-inside: auto; }
  .gantt-wrap { break-inside: avoid; }
  tr { break-inside: avoid; }
}
</style>
</head>
<body>
<main class="sheet">
  <header class="hero">
    <h1>${escapeHtml(title)}</h1>
    ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ""}
    <div class="meta">${escapeHtml(t(locale, "reportGeneratedOn"))}: ${escapeHtml(generatedStr)} · ${escapeHtml(dataset.baseName)}</div>
  </header>

  <section class="kpis">
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiTotal"))}</div><div class="kpi-value">${kpis.totalItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiCompleted"))}</div><div class="kpi-value">${kpis.completedItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiInProgress"))}</div><div class="kpi-value">${kpis.inProgressItems}</div></div>
    <div class="kpi kpi-overdue"><div class="kpi-label">${escapeHtml(t(locale, "kpiOverdue"))}</div><div class="kpi-value">${kpis.overdueItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiAvgProgress"))}</div><div class="kpi-value">${kpis.averageProgress}%</div></div>
  </section>

  ${svgBlock}

  <section class="section">
    <h2>${escapeHtml(t(locale, "reportDetailsHeading"))}</h2>
    <div class="table-wrap">
      <table>
        <thead><tr>${headerCells}</tr></thead>
        <tbody>
${bodyRows}
        </tbody>
      </table>
    </div>
  </section>

  <footer class="footer">
    <span>${escapeHtml(footer)}</span>
    <span>${escapeHtml(generatedStr)}</span>
  </footer>
</main>
</body>
</html>
`;
}
