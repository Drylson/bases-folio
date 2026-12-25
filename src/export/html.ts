import {
	DEFAULT_REPORT_SECTIONS,
	normalizeHexColor,
	type NormalizedDataset,
	type ReportExportOptions,
	type ReportTheme,
} from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "../gantt/date-parser";
import { computeScheduleInsights } from "../gantt/insights";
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

function formatHtmlCellText(raw: string): string {
	return raw.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match, target: string, alias?: string) => {
		if (alias && alias.trim()) {
			return alias.trim();
		}
		const trimmed = target.trim();
		const slashIdx = trimmed.lastIndexOf("/");
		return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
	});
}

function getThemeCss(theme: ReportTheme, accentOverride?: string): string {
	const accent = normalizeHexColor(accentOverride, theme === "editorial" ? "#8b5a2b" : "#4f46e5");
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
  --accent: ${accent};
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
  --accent: ${accent};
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
  --accent: ${accent};
  --kpi-bg: #f8fafc;
}`;
}

/**
 * Generates a fully self-contained, zero-external-dependency HTML executive report
 * with print-ready CSS, offline logo support, accent theming, Health & Risk Radar,
 * Team Workload summary, embedded SVG Gantt chart, and column-filtered table.
 */
export function buildHtmlReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string {
	const { locale, theme } = options;
	const template = options.template ?? "executive";
	const sections = options.sections ?? DEFAULT_REPORT_SECTIONS[template];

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
	const footer = options.footer.trim() || t(locale, "reportFooterDefault");
	const generatedStr = formatIsoDate(dataset.generatedAt);

	const logoHtml =
		options.logoDataUrl && options.logoDataUrl.startsWith("data:image/")
			? `<img class="hero-logo" src="${escapeHtml(options.logoDataUrl)}" alt="Logo" />`
			: "";

	const kpiBlock = sections.includeKpis
		? `<section class="kpis">
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiTotal"))}</div><div class="kpi-value">${kpis.totalItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiCompleted"))}</div><div class="kpi-value">${kpis.completedItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiInProgress"))}</div><div class="kpi-value">${kpis.inProgressItems}</div></div>
    <div class="kpi kpi-overdue"><div class="kpi-label">${escapeHtml(t(locale, "kpiOverdue"))}</div><div class="kpi-value">${kpis.overdueItems}</div></div>
    <div class="kpi"><div class="kpi-label">${escapeHtml(t(locale, "kpiAvgProgress"))}</div><div class="kpi-value">${kpis.averageProgress}%</div></div>
    <div class="kpi kpi-health-${insights.healthGrade}"><div class="kpi-label">${escapeHtml(t(locale, "insightsHealthScore"))}</div><div class="kpi-value">${insights.healthScore}/100</div></div>
  </section>`
		: "";

	const svgBlock =
		sections.includeGantt && layout.bars.length > 0
			? `<section class="section">
  <h2>${escapeHtml(t(locale, "reportTimelineHeading"))}</h2>
  <div class="gantt-wrap">${buildGanttSvgString(layout, locale, theme, undefined, {
		showWeekends: options.showWeekends !== false,
		showDependencies: options.showDependencies !== false,
		showCriticalPath: Boolean(options.showCriticalPath),
		showBaseline: Boolean(options.showBaseline),
		accentColor: options.accentColor,
	})}</div>
</section>`
			: "";

	const riskDetails: Array<{ cls: string; tag: string; text: string }> = [];
	for (const item of insights.overdueItems) {
		riskDetails.push({ cls: "is-overdue", tag: t(locale, "kpiOverdue"), text: `${item.fileName} (${item.detail})` });
	}
	for (const edge of insights.conflictEdges) {
		riskDetails.push({
			cls: "is-conflict",
			tag: t(locale, "legendConflict"),
			text: `${edge.fromName} → ${edge.toName} (${edge.overlapDays}${t(locale, "daysSuffix")})`,
		});
	}
	for (const cyc of insights.cycles) {
		riskDetails.push({
			cls: "is-conflict",
			tag: t(locale, "insightsCyclesTitle"),
			text: cyc.join(" → "),
		});
	}
	for (const item of insights.slippedItems) {
		riskDetails.push({
			cls: "is-slip",
			tag: t(locale, "insightsSlippageTitle"),
			text: `${item.fileName} (+${item.varianceDays}${t(locale, "daysSuffix")})`,
		});
	}
	for (const name of insights.overloadedOwners) {
		riskDetails.push({
			cls: "is-overload",
			tag: t(locale, "workloadOverloaded"),
			text: name,
		});
	}
	const riskDetailsHtml =
		riskDetails.length > 0
			? `<h3 class="risk-subheading">${escapeHtml(t(locale, "reportRiskDetailsHeading"))}</h3>
  <ul class="risk-details">
    ${riskDetails
			.slice(0, 10)
			.map(
				(d) => `<li><span class="risk-tag ${d.cls}">${escapeHtml(d.tag)}</span><span>${escapeHtml(d.text)}</span></li>`,
			)
			.join("\n    ")}
  </ul>`
			: "";

	const risksBlock = sections.includeRisks
		? `<section class="section">
  <h2>${escapeHtml(t(locale, "sectionRisksHeading"))}</h2>
  <div class="risk-grid">
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsOverdueTitle"))}</span><strong>${insights.overdueItems.length}</strong></div>
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsConflictsTitle"))}</span><strong>${insights.conflictEdges.length}</strong></div>
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsCyclesTitle"))}</span><strong>${insights.cycles.length}</strong></div>
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsCriticalTitle"))}</span><strong>${insights.criticalChain.length}</strong></div>
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsSlippageTitle"))}</span><strong>${insights.slippedItems.length}</strong></div>
    <div class="risk-card"><span>${escapeHtml(t(locale, "insightsOverloadTitle"))}</span><strong>${insights.overloadedOwners.length}</strong></div>
  </div>
  ${riskDetailsHtml}
</section>`
		: "";

	const isUnlimited = insights.workload.capacityThreshold === 0;
	const workloadBlock =
		sections.includeWorkload && insights.workload.owners.length > 0
			? `<section class="section">
  <h2>${escapeHtml(t(locale, "tabWorkload"))}</h2>
  <div class="table-wrap">
    <table>
      <thead><tr>
        <th>${escapeHtml(t(locale, "createOwnerLabel"))}</th>
        <th>${escapeHtml(t(locale, "kpiTotal"))}</th>
        <th>${escapeHtml(t(locale, "workloadActive"))}</th>
        <th>${escapeHtml(t(locale, "kpiCompleted"))}</th>
        <th>${escapeHtml(t(locale, "kpiOverdue"))}</th>
        <th>${escapeHtml(t(locale, "workloadPeak"))}</th>
        <th>${escapeHtml(t(locale, "reportColStatus"))}</th>
      </tr></thead>
      <tbody>
        ${insights.workload.owners
					.map(
						(o) => `<tr class="${o.overloadedBuckets > 0 ? "row-overloaded" : ""}">
          <td>${escapeHtml(o.owner)}</td>
          <td>${o.total}</td>
          <td>${o.active}</td>
          <td>${o.completed}</td>
          <td>${o.overdue}</td>
          <td>${o.peakLoad}</td>
          <td>${escapeHtml(
							isUnlimited
								? t(locale, "workloadStatusUnlimited")
								: o.overloadedBuckets > 0
									? t(locale, "workloadOverloaded")
									: t(locale, "workloadBalanced"),
						)}</td>
        </tr>`,
					)
					.join("\n")}
      </tbody>
    </table>
  </div>
</section>`
			: "";

	const rawCols =
		options.selectedColumnIds && options.selectedColumnIds.length > 0
			? dataset.columns.filter((c) => options.selectedColumnIds?.includes(c.id))
			: dataset.columns;
	const columns = rawCols.length > 0 ? rawCols : dataset.columns;

	const headerCells = columns.map((col) => `<th>${escapeHtml(col.label)}</th>`).join("");
	const bodyRows = dataset.rows
		.map((row) => {
			const cells = columns
				.map((col) => `<td>${escapeHtml(formatHtmlCellText(row.values[col.id] ?? ""))}</td>`)
				.join("");
			return `<tr>${cells}</tr>`;
		})
		.join("\n");

	const tableBlock = sections.includeTable
		? `<section class="section">
    <h2>${escapeHtml(t(locale, "reportDetailsHeading"))}</h2>
    <div class="table-wrap">
      <table>
        <thead><tr>${headerCells}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
  </section>`
		: "";

	return `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
${getThemeCss(theme, options.accentColor)}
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
  padding: 26px 32px;
  display: flex;
  align-items: center;
  gap: 18px;
  border-bottom: 4px solid var(--accent);
}
.hero-logo {
  max-height: 44px;
  max-width: 140px;
  background: #ffffff;
  padding: 4px 6px;
  border-radius: 6px;
  object-fit: contain;
}
.hero h1 { margin: 0 0 6px; font-size: 25px; letter-spacing: -0.02em; }
.hero .subtitle { margin: 0; opacity: 0.88; font-size: 14px; }
.hero .meta { margin-top: 8px; font-size: 12px; opacity: 0.78; }
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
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
.kpi-health-good .kpi-value { color: #059669; }
.kpi-health-warn .kpi-value { color: #d97706; }
.kpi-health-risk .kpi-value { color: #dc2626; }
.section { padding: 22px 32px 8px; }
.section h2 { margin: 0 0 12px; font-size: 16px; border-bottom: 2px solid var(--accent); padding-bottom: 6px; display: inline-block; }
.risk-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
}
.risk-card {
  background: var(--kpi-bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
}
.risk-subheading { margin: 14px 0 8px; font-size: 13px; color: var(--muted); }
.risk-details { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; }
.risk-details li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  padding: 6px 10px;
  background: var(--kpi-bg);
  border: 1px solid var(--border);
  border-radius: 6px;
}
.risk-tag {
  flex: 0 0 auto;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.risk-tag.is-overdue, .risk-tag.is-conflict { background: #fee2e2; color: #b91c1c; }
.risk-tag.is-slip { background: #ffedd5; color: #c2410c; }
.risk-tag.is-overload { background: #fef3c7; color: #b45309; }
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
tbody tr.row-overloaded { background: #fee2e2; }
.footer {
  margin-top: 18px;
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
  .section { padding: 14px 0; break-inside: auto; }
  .gantt-wrap { break-inside: avoid; }
  tr { break-inside: avoid; }
}
</style>
</head>
<body>
<main class="sheet">
  <header class="hero">
    ${logoHtml}
    <div>
      <h1>${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ""}
      <div class="meta">${escapeHtml(t(locale, "reportGeneratedOn"))}: ${escapeHtml(generatedStr)} · ${escapeHtml(dataset.baseName)}</div>
    </div>
  </header>

  ${kpiBlock}
  ${svgBlock}
  ${risksBlock}
  ${workloadBlock}
  ${tableBlock}

  <footer class="footer">
    <span>${escapeHtml(footer)}</span>
    <span>${escapeHtml(generatedStr)}</span>
  </footer>
</main>
</body>
</html>
`;
}
