import type {
	GanttBar,
	GanttLayout,
	PriorityTone,
	ReportTheme,
	ResolvedLocale,
	StatusTone,
} from "../types";
import { normalizeHexColor } from "../types";
import { t } from "../i18n";
import { addUtcDays, diffUtcDays, formatIsoDate } from "./date-parser";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface SvgPalette {
	bg: string;
	surface: string;
	headerBg: string;
	border: string;
	gridLine: string;
	weekend: string;
	text: string;
	muted: string;
	today: string;
	groupBg: string;
	depNormal: string;
	depConflict: string;
	depCritical: string;
	baseline: string;
	tone: Record<StatusTone, { fill: string; progress: string }>;
}

export interface SvgRenderFlags {
	showWeekends?: boolean;
	showDependencies?: boolean;
	showCriticalPath?: boolean;
	showBaseline?: boolean;
	accentColor?: string;
}

export function getReportSvgPalette(theme: ReportTheme, accentOverride?: string): SvgPalette {
	const accent = accentOverride ? normalizeHexColor(accentOverride, "#4f46e5") : null;
	if (theme === "minimal") {
		return {
			bg: "#ffffff",
			surface: "#f8fafc",
			headerBg: "#f1f5f9",
			border: "#cbd5e1",
			gridLine: "#e2e8f0",
			weekend: "#f1f5f9",
			text: "#0f172a",
			muted: "#64748b",
			today: "#dc2626",
			groupBg: "#f1f5f9",
			depNormal: "#94a3b8",
			depConflict: "#dc2626",
			depCritical: "#0891b2",
			baseline: "#94a3b8",
			tone: {
				done: { fill: "#86efac", progress: "#15803d" },
				"in-progress": { fill: "#93c5fd", progress: accent ?? "#1d4ed8" },
				blocked: { fill: "#fdba74", progress: "#c2410c" },
				overdue: { fill: "#fca5a5", progress: "#b91c1c" },
				planned: { fill: "#cbd5e1", progress: "#475569" },
			},
		};
	}
	if (theme === "editorial") {
		return {
			bg: "#fffdf9",
			surface: "#f7f3ec",
			headerBg: "#efe9dd",
			border: "#d6cbb8",
			gridLine: "#e9e2d5",
			weekend: "#f3ece0",
			text: "#292524",
			muted: "#78716c",
			today: "#be123c",
			groupBg: "#f0e9dc",
			depNormal: "#a8a29e",
			depConflict: "#be123c",
			depCritical: "#0891b2",
			baseline: "#a8a29e",
			tone: {
				done: { fill: "#a7d7b8", progress: "#2f6f4e" },
				"in-progress": { fill: "#d8b4fe", progress: accent ?? "#6b21a8" },
				blocked: { fill: "#fcd34d", progress: "#92400e" },
				overdue: { fill: "#fca5a5", progress: "#991b1b" },
				planned: { fill: "#d6d3d1", progress: "#57534e" },
			},
		};
	}
	return {
		bg: "#ffffff",
		surface: "#f8fafc",
		headerBg: "#1e293b",
		border: "#cbd5e1",
		gridLine: "#e2e8f0",
		weekend: "#f1f5f9",
		text: "#0f172a",
		muted: "#64748b",
		today: "#ef4444",
		groupBg: "#eef2ff",
		depNormal: "#94a3b8",
		depConflict: "#dc2626",
		depCritical: "#0891b2",
		baseline: "#94a3b8",
		tone: {
			done: { fill: "#6ee7b7", progress: "#059669" },
			"in-progress": { fill: "#a5b4fc", progress: accent ?? "#4f46e5" },
			blocked: { fill: "#fcd34d", progress: "#d97706" },
			overdue: { fill: "#fca5a5", progress: "#dc2626" },
			planned: { fill: "#cbd5e1", progress: "#64748b" },
		},
	};
}

export function escapeXml(input: string): string {
	return input
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function truncateLabel(label: string, maxChars: number): string {
	if (label.length <= maxChars) {
		return label;
	}
	return `${label.slice(0, Math.max(1, maxChars - 1))}…`;
}

function buildDiamondPoints(cx: number, cy: number, radius: number): string {
	return `${cx},${cy - radius} ${cx + radius},${cy} ${cx},${cy + radius} ${cx - radius},${cy}`;
}

function formatVarianceTag(days: number): string {
	if (days > 0) return `+${days}d`;
	if (days < 0) return `${days}d`;
	return "0d";
}

function buildBarTooltip(bar: GanttBar, locale: ResolvedLocale): string {
	let text = `${bar.label} — ${formatIsoDate(bar.startDate)} → ${formatIsoDate(bar.endDate)} (${bar.progress}%)`;
	if (bar.priority) {
		text += ` · ${bar.priority}`;
	}
	if (bar.owner) {
		text += ` · ${bar.owner}`;
	}
	if (bar.isCritical) {
		text += ` · ${t(locale, "toolbarCriticalPath")}`;
	}
	if (typeof bar.varianceDays === "number" && bar.varianceDays !== 0) {
		text += ` · ${t(locale, "baselineVariancePrefix")} ${formatVarianceTag(bar.varianceDays)}`;
	}
	return text;
}

function renderPrioritySvgShape(tone: PriorityTone, cx: number, cy: number): string {
	switch (tone) {
		case "high":
			return `<polygon points="${cx},${cy - 4} ${cx + 4.2},${cy + 3.5} ${cx - 4.2},${cy + 3.5}" fill="#be185d" />`;
		case "medium":
			return `<rect x="${cx - 4.5}" y="${cy - 2}" width="9" height="4" rx="1" fill="#6366f1" />`;
		case "low":
			return `<polygon points="${cx},${cy + 4} ${cx + 4.2},${cy - 3.5} ${cx - 4.2},${cy - 3.5}" fill="#94a3b8" />`;
		case "custom":
			return `<polygon points="${buildDiamondPoints(cx, cy, 4)}" fill="#6366f1" />`;
		default:
			return "";
	}
}

function getPriorityGlyph(tone: PriorityTone): string {
	switch (tone) {
		case "high":
			return "▲";
		case "medium":
			return "▬";
		case "low":
			return "▼";
		case "custom":
			return "◆";
		default:
			return "";
	}
}

/**
 * Builds an orthogonal elbow connector path from predecessor bar right edge
 * to successor bar left edge.
 */
export function buildDependencyPath(fromBar: GanttBar, toBar: GanttBar, xOffset = 0): string {
	const x1 = (fromBar.isMilestone ? fromBar.x + 16 : fromBar.x + fromBar.width) - xOffset;
	const y1 = fromBar.y + Math.round(fromBar.height / 2);
	const x2 = toBar.x - xOffset;
	const y2 = toBar.y + Math.round(toBar.height / 2);
	const stub = 10;

	if (x2 >= x1 + stub * 2) {
		const midX = Math.round(x1 + Math.min(18, (x2 - x1) / 2));
		return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
	}
	const midY = y2 >= y1 ? y1 + Math.round((y2 - y1) / 2) : y1 - Math.round((y1 - y2) / 2);
	const detourY = y1 === y2 ? y1 + 18 : midY;
	return `M ${x1} ${y1} L ${x1 + stub} ${y1} L ${x1 + stub} ${detourY} L ${x2 - stub} ${detourY} L ${x2 - stub} ${y2} L ${x2} ${y2}`;
}

/**
 * Generates a self-contained, XML-safe standalone SVG string for export (SVG, HTML, PNG).
 */
export function buildGanttSvgString(
	layout: GanttLayout,
	locale: ResolvedLocale,
	theme: ReportTheme = "slate",
	title?: string,
	flags: SvgRenderFlags = {},
): string {
	const showWeekends = flags.showWeekends !== false;
	const showDependencies = flags.showDependencies !== false;
	const showCriticalPath = Boolean(flags.showCriticalPath);
	const showBaseline = Boolean(flags.showBaseline);

	const palette = getReportSvgPalette(theme, flags.accentColor);
	const headerTextColor = theme === "slate" ? "#f8fafc" : palette.text;
	const headerMutedColor = theme === "slate" ? "#cbd5e1" : palette.muted;
	const topOffset = title ? 40 : 0;
	const svgHeight = layout.totalHeight + topOffset;

	const parts: string[] = [];
	parts.push(
		`<svg xmlns="${SVG_NS}" viewBox="0 0 ${layout.totalWidth} ${svgHeight}" width="${layout.totalWidth}" height="${svgHeight}" role="img" aria-label="${escapeXml(title || t(locale, "reportTimelineHeading"))}">`,
	);
	parts.push(
		`<defs>
  <marker id="bf-arrow-normal" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="${palette.depNormal}"/></marker>
  <marker id="bf-arrow-conflict" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="${palette.depConflict}"/></marker>
  <marker id="bf-arrow-critical" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 7 4 L 0 7 z" fill="${palette.depCritical}"/></marker>
</defs>`,
	);
	parts.push(`<rect x="0" y="0" width="${layout.totalWidth}" height="${svgHeight}" fill="${palette.bg}" />`);

	if (title) {
		parts.push(
			`<text x="14" y="26" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(title)}</text>`,
		);
	}

	parts.push(`<g transform="translate(0, ${topOffset})">`);

	// Weekend shading behind grid lines
	if (showWeekends) {
		for (const band of layout.weekendBands) {
			parts.push(
				`<rect x="${layout.labelColumnWidth + band.x}" y="${layout.headerHeight}" width="${band.width}" height="${layout.totalHeight - layout.headerHeight}" fill="${palette.weekend}" />`,
			);
		}
	}

	parts.push(`<rect x="0" y="0" width="${layout.totalWidth}" height="${layout.headerHeight}" fill="${palette.headerBg}" />`);
	parts.push(
		`<text x="12" y="${Math.round(layout.headerHeight / 2 + 5)}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12" font-weight="600" fill="${headerTextColor}">${escapeXml(t(locale, "reportColItem"))}</text>`,
	);

	// Grid ticks
	for (const tick of layout.ticks) {
		const tx = layout.labelColumnWidth + tick.x;
		parts.push(
			`<line x1="${tx}" y1="0" x2="${tx}" y2="${layout.totalHeight}" stroke="${tick.isMajor ? palette.border : palette.gridLine}" stroke-width="${tick.isMajor ? 1.2 : 1}" />`,
		);
		if (tick.subLabel) {
			parts.push(
				`<text x="${tx + 6}" y="20" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="10" fill="${headerMutedColor}">${escapeXml(tick.subLabel)}</text>`,
			);
			parts.push(
				`<text x="${tx + 6}" y="38" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" font-weight="600" fill="${headerTextColor}">${escapeXml(tick.label)}</text>`,
			);
		} else {
			parts.push(
				`<text x="${tx + 6}" y="32" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" font-weight="600" fill="${headerTextColor}">${escapeXml(tick.label)}</text>`,
			);
		}
	}

	// Group headers
	for (const group of layout.groupHeaders) {
		parts.push(`<rect x="0" y="${group.y}" width="${layout.totalWidth}" height="28" fill="${palette.groupBg}" />`);
		parts.push(
			`<text x="12" y="${group.y + 18}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11" font-weight="700" fill="${palette.text}">${escapeXml(`${group.label} (${group.count})`)}</text>`,
		);
	}

	// Dependency arrows behind bars
	if (showDependencies && layout.dependencies.length > 0) {
		for (const dep of layout.dependencies) {
			const fromBar = layout.bars[dep.fromIndex];
			const toBar = layout.bars[dep.toIndex];
			if (!fromBar || !toBar) continue;
			const isCrit = showCriticalPath && dep.isCritical;
			const stroke = dep.isConflict ? palette.depConflict : isCrit ? palette.depCritical : palette.depNormal;
			const markerId = dep.isConflict ? "bf-arrow-conflict" : isCrit ? "bf-arrow-critical" : "bf-arrow-normal";
			const dash = dep.isConflict ? ' stroke-dasharray="4 3"' : "";
			const strokeW = isCrit || dep.isConflict ? 1.8 : 1.2;
			parts.push(
				`<path d="${buildDependencyPath(fromBar, toBar, 0)}" fill="none" stroke="${stroke}" stroke-width="${strokeW}"${dash} marker-end="url(#${markerId})" />`,
			);
		}
	}

	// Rows and bars
	const hasAnyPriority = layout.bars.some((b) => Boolean(b.priorityTone));
	const labelX = hasAnyPriority ? 24 : 12;
	const labelMaxChars = hasAnyPriority ? 26 : 29;
	for (let i = 0; i < layout.bars.length; i += 1) {
		const bar = layout.bars[i];
		if (!bar) continue;
		const rowTop = bar.y - Math.round((layout.rowHeight - bar.height) / 2);
		const rowBottom = rowTop + layout.rowHeight;
		if (i % 2 === 1) {
			parts.push(`<rect x="0" y="${rowTop}" width="${layout.totalWidth}" height="${layout.rowHeight}" fill="${palette.surface}" fill-opacity="0.45" />`);
		}
		parts.push(`<line x1="0" y1="${rowBottom}" x2="${layout.totalWidth}" y2="${rowBottom}" stroke="${palette.gridLine}" stroke-width="1" />`);
		if (bar.priorityTone) {
			parts.push(renderPrioritySvgShape(bar.priorityTone, 14, bar.y + 10));
		}
		parts.push(
			`<text x="${labelX}" y="${bar.y + 14}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11.5" fill="${palette.text}">${escapeXml(truncateLabel(bar.label, labelMaxChars))}</text>`,
		);

		// Baseline ghost bar
		if (showBaseline && bar.baselineX !== null && bar.baselineX !== undefined && bar.baselineWidth !== null && bar.baselineWidth !== undefined) {
			parts.push(
				`<rect x="${bar.baselineX}" y="${bar.y + bar.height + 2}" width="${bar.baselineWidth}" height="4" rx="2" fill="${palette.baseline}" fill-opacity="0.55" />`,
			);
		}

		const colors = palette.tone[bar.statusTone];
		const tooltipText = buildBarTooltip(bar, locale);
		const isCritBar = showCriticalPath && Boolean(bar.isCritical);
		const critStroke = isCritBar ? ` stroke="${palette.depCritical}" stroke-width="2"` : "";

		if (bar.isMilestone) {
			const cx = bar.x + 8;
			const cy = bar.y + Math.round(bar.height / 2);
			parts.push(`<polygon points="${buildDiamondPoints(cx, cy, 8)}" fill="${colors.progress}"${critStroke}><title>${escapeXml(tooltipText)}</title></polygon>`);
		} else {
			parts.push(`<rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="5" ry="5" fill="${colors.fill}"${critStroke}><title>${escapeXml(tooltipText)}</title></rect>`);
			if (bar.progressWidth > 0) {
				parts.push(`<rect x="${bar.x}" y="${bar.y}" width="${Math.min(bar.width, bar.progressWidth)}" height="${bar.height}" rx="5" ry="5" fill="${colors.progress}" />`);
			}
			const metaParts: string[] = [];
			metaParts.push(bar.width >= 42 ? `${bar.progress}%` : `${bar.durationDays}${t(locale, "daysSuffix")}`);
			if (showBaseline && typeof bar.varianceDays === "number" && bar.varianceDays !== 0) {
				metaParts.push(formatVarianceTag(bar.varianceDays));
			}
			parts.push(
				`<text x="${bar.x + bar.width + 6}" y="${bar.y + 14}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="10" fill="${palette.muted}">${escapeXml(metaParts.join(" · "))}</text>`,
			);
		}
	}

	// Column divider
	parts.push(
		`<line x1="${layout.labelColumnWidth}" y1="0" x2="${layout.labelColumnWidth}" y2="${layout.totalHeight}" stroke="${palette.border}" stroke-width="1.5" />`,
	);

	// Today line
	if (layout.todayX !== null) {
		parts.push(
			`<line x1="${layout.todayX}" y1="${layout.headerHeight}" x2="${layout.todayX}" y2="${layout.totalHeight}" stroke="${palette.today}" stroke-width="1.5" stroke-dasharray="4 3" />`,
		);
		parts.push(
			`<rect x="${layout.todayX - 20}" y="${layout.headerHeight - 16}" width="40" height="14" rx="3" fill="${palette.today}" />`,
		);
		parts.push(
			`<text x="${layout.todayX}" y="${layout.headerHeight - 6}" text-anchor="middle" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="9" font-weight="700" fill="#ffffff">${escapeXml(t(locale, "todayLabel").toUpperCase())}</text>`,
		);
	}

	parts.push("</g></svg>");
	return parts.join("\n");
}

function createSvgEl(doc: Document, tag: string, attrs: Record<string, string | number>): SVGElement {
	const el = doc.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) {
		el.setAttribute(k, String(v));
	}
	return el;
}

export interface InteractiveGanttCallbacks {
	onOpenFile: (bar: GanttBar, evt: MouseEvent) => void;
	onHoverFile: (bar: GanttBar, targetEl: Element, evt: MouseEvent) => void;
	onEditBar: (bar: GanttBar) => void;
	onRescheduleBar: (bar: GanttBar, nextStartIso: string, nextEndIso: string) => void;
}

export interface InteractiveGanttHandle {
	scrollToToday: () => void;
	scrollToLeft: (x: number) => void;
	getScrollLeft: () => number;
	cleanup: () => void;
}

type DragMode = "move" | "resize-start" | "resize-end";

/**
 * Renders an interactive two-pane sticky Gantt chart with:
 * - Sticky task label column (priority dots, clickable titles, critical path & variance pills, quick edit)
 * - Scrollable SVG timeline (weekend shading, dependency arrows, critical path highlight, baseline ghost bars)
 * - Direct pointer drag & resize with live non-inverted clamping and floating date tooltip
 */
export function renderInteractiveGantt(
	containerEl: HTMLElement,
	layout: GanttLayout,
	locale: ResolvedLocale,
	flags: SvgRenderFlags,
	callbacks: InteractiveGanttCallbacks,
): InteractiveGanttHandle {
	const doc = containerEl.ownerDocument;
	const showWeekends = flags.showWeekends !== false;
	const showDependencies = flags.showDependencies !== false;
	const showCriticalPath = Boolean(flags.showCriticalPath);
	const showBaseline = Boolean(flags.showBaseline);
	const xOffset = layout.labelColumnWidth;

	const shell = containerEl.createDiv({ cls: "bf-gantt-shell" });
	const leftPane = shell.createDiv({ cls: "bf-gantt-left-pane" });
	const rightPane = shell.createDiv({ cls: "bf-gantt-right-pane" });
	const dragTooltip = shell.createDiv({ cls: "bf-drag-tooltip bf-hidden" });

	// Build left sticky pane aligned pixel-for-pixel with SVG coordinates
	const leftHeader = leftPane.createDiv({ cls: "bf-gantt-left-header" });
	leftHeader.setText(t(locale, "reportColItem"));

	// Build ordered sequence of group headers and bars matching SVG y positions
	interface LeftEntry {
		kind: "group" | "bar";
		y: number;
		group?: { label: string; count: number };
		bar?: GanttBar;
		alt?: boolean;
	}
	const entries: LeftEntry[] = [];
	for (const g of layout.groupHeaders) {
		entries.push({ kind: "group", y: g.y, group: g });
	}
	layout.bars.forEach((bar, idx) => {
		const rowTop = bar.y - Math.round((layout.rowHeight - bar.height) / 2);
		entries.push({ kind: "bar", y: rowTop, bar, alt: idx % 2 === 1 });
	});
	entries.sort((a, b) => a.y - b.y);

	for (const entry of entries) {
		if (entry.kind === "group" && entry.group) {
			const gEl = leftPane.createDiv({ cls: "bf-gantt-left-group" });
			gEl.setText(`${entry.group.label} (${entry.group.count})`);
			continue;
		}
		const bar = entry.bar;
		if (!bar) continue;
		const rowEl = leftPane.createDiv({
			cls: `bf-gantt-left-row${entry.alt ? " is-alt" : ""}`,
		});

		if (bar.priorityTone) {
			rowEl.createSpan({
				cls: `bf-left-priority-icon is-${bar.priorityTone}`,
				text: getPriorityGlyph(bar.priorityTone),
				attr: { title: bar.priority || "" },
			});
		}

		const linkEl = rowEl.createEl("a", {
			cls: "bf-gantt-left-title",
			text: bar.label,
			href: "#",
			attr: { title: buildBarTooltip(bar, locale) },
		});
		linkEl.addEventListener("click", (evt) => {
			callbacks.onOpenFile(bar, evt);
		});
		linkEl.addEventListener("mouseover", (evt) => {
			callbacks.onHoverFile(bar, linkEl, evt);
		});

		if (showCriticalPath && bar.isCritical) {
			rowEl.createSpan({
				cls: "bf-mini-pill is-critical",
				text: "CP",
				attr: { title: t(locale, "toolbarCriticalPath") },
			});
		}
		if (showBaseline && typeof bar.varianceDays === "number" && bar.varianceDays !== 0) {
			rowEl.createSpan({
				cls: `bf-mini-pill ${bar.varianceDays > 0 ? "is-slip" : "is-ahead"}`,
				text: formatVarianceTag(bar.varianceDays),
			});
		}

		const editMini = rowEl.createEl("button", {
			cls: "bf-gantt-left-edit-btn",
			text: "⋯",
			attr: {
				type: "button",
				"aria-label": t(locale, "editItemAria", { name: bar.label }),
				title: t(locale, "editScheduleButton"),
			},
		});
		editMini.addEventListener("click", (evt) => {
			evt.stopPropagation();
			callbacks.onEditBar(bar);
		});
	}

	// Build right scrollable SVG timeline (shifted so x=0 aligns with minDate)
	const svg = createSvgEl(doc, "svg", {
		class: "bf-gantt-svg",
		viewBox: `0 0 ${layout.timelineWidth} ${layout.totalHeight}`,
		width: layout.timelineWidth,
		height: layout.totalHeight,
		role: "img",
		"aria-label": t(locale, "reportTimelineHeading"),
	}) as SVGSVGElement;

	const defs = createSvgEl(doc, "defs", {});
	const addMarker = (id: string, cls: string) => {
		const m = createSvgEl(doc, "marker", {
			id,
			viewBox: "0 0 8 8",
			refX: 7,
			refY: 4,
			markerWidth: 6,
			markerHeight: 6,
			orient: "auto",
		});
		m.appendChild(createSvgEl(doc, "path", { d: "M 0 1 L 7 4 L 0 7 z", class: cls }));
		defs.appendChild(m);
	};
	addMarker("bf-int-arrow-normal", "bf-gantt-arrow-head");
	addMarker("bf-int-arrow-conflict", "bf-gantt-arrow-head is-conflict");
	addMarker("bf-int-arrow-critical", "bf-gantt-arrow-head is-critical");
	svg.appendChild(defs);

	// Weekend shading
	if (showWeekends) {
		for (const band of layout.weekendBands) {
			svg.appendChild(
				createSvgEl(doc, "rect", {
					class: "bf-gantt-weekend",
					x: band.x,
					y: layout.headerHeight,
					width: band.width,
					height: layout.totalHeight - layout.headerHeight,
				}),
			);
		}
	}

	// Header bg
	svg.appendChild(
		createSvgEl(doc, "rect", {
			class: "bf-gantt-header-bg",
			x: 0,
			y: 0,
			width: layout.timelineWidth,
			height: layout.headerHeight,
		}),
	);

	// Ticks
	for (const tick of layout.ticks) {
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: tick.isMajor ? "bf-gantt-grid-major" : "bf-gantt-grid-line",
				x1: tick.x,
				y1: 0,
				x2: tick.x,
				y2: layout.totalHeight,
			}),
		);
		if (tick.subLabel) {
			const sub = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-sub",
				x: tick.x + 6,
				y: 19,
			});
			sub.textContent = tick.subLabel;
			svg.appendChild(sub);

			const main = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-main",
				x: tick.x + 6,
				y: 38,
			});
			main.textContent = tick.label;
			svg.appendChild(main);
		} else {
			const main = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-main",
				x: tick.x + 6,
				y: 32,
			});
			main.textContent = tick.label;
			svg.appendChild(main);
		}
	}

	// Group bands
	for (const group of layout.groupHeaders) {
		svg.appendChild(
			createSvgEl(doc, "rect", {
				class: "bf-gantt-group-bg",
				x: 0,
				y: group.y,
				width: layout.timelineWidth,
				height: 28,
			}),
		);
	}

	// Alternating row backgrounds and gridlines
	for (let i = 0; i < layout.bars.length; i += 1) {
		const bar = layout.bars[i];
		if (!bar) continue;
		const rowTop = bar.y - Math.round((layout.rowHeight - bar.height) / 2);
		const rowBottom = rowTop + layout.rowHeight;
		if (i % 2 === 1) {
			svg.appendChild(
				createSvgEl(doc, "rect", {
					class: "bf-gantt-row-alt",
					x: 0,
					y: rowTop,
					width: layout.timelineWidth,
					height: layout.rowHeight,
				}),
			);
		}
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: "bf-gantt-grid-line",
				x1: 0,
				y1: rowBottom,
				x2: layout.timelineWidth,
				y2: rowBottom,
			}),
		);
	}

	// Dependency arrows behind bars
	if (showDependencies && layout.dependencies.length > 0) {
		const depLayer = createSvgEl(doc, "g", { class: "bf-gantt-dep-layer" });
		for (const dep of layout.dependencies) {
			const fromBar = layout.bars[dep.fromIndex];
			const toBar = layout.bars[dep.toIndex];
			if (!fromBar || !toBar) continue;
			const isCrit = showCriticalPath && dep.isCritical;
			const cls = `bf-gantt-dep-arrow${dep.isConflict ? " is-conflict" : isCrit ? " is-critical" : ""}`;
			const markerId = dep.isConflict
				? "bf-int-arrow-conflict"
				: isCrit
					? "bf-int-arrow-critical"
					: "bf-int-arrow-normal";
			depLayer.appendChild(
				createSvgEl(doc, "path", {
					class: cls,
					d: buildDependencyPath(fromBar, toBar, xOffset),
					"marker-end": `url(#${markerId})`,
				}),
			);
		}
		svg.appendChild(depLayer);
	}

	// Drag state + cleanup registry
	let activeCleanup: (() => void) | null = null;
	const cleanup = () => {
		if (activeCleanup) {
			activeCleanup();
			activeCleanup = null;
		}
	};

	const startDrag = (
		bar: GanttBar,
		mode: DragMode,
		evt: PointerEvent,
		trackEl: SVGElement,
		fillEl: SVGElement | null,
		metaEl: SVGElement | null,
		leftHandle: SVGElement | null = null,
		rightHandle: SVGElement | null = null,
	) => {
		if (evt.button !== 0 && evt.pointerType === "mouse") {
			return;
		}
		evt.preventDefault();
		evt.stopPropagation();

		const startClientX = evt.clientX;
		const origX = bar.x - xOffset;
		const origWidth = bar.width;
		const origFillWidth = fillEl ? fillEl.getAttribute("width") : null;
		const origMetaX = metaEl ? metaEl.getAttribute("x") : null;
		const origDiamondPoints = bar.isMilestone ? trackEl.getAttribute("points") : null;
		const origStart = bar.startDate;
		const origEnd = bar.endDate;
		const origDurationDays = Math.max(1, diffUtcDays(origStart, origEnd) + 1);
		let movedBeyondDeadzone = false;
		let currentDeltaDays = 0;
		let previewStart = origStart;
		let previewEnd = origEnd;

		const deadzone = evt.pointerType === "touch" ? 10 : 5;

		const restoreOriginalGeometry = () => {
			if (bar.isMilestone) {
				if (origDiamondPoints !== null) {
					trackEl.setAttribute("points", origDiamondPoints);
				}
			} else {
				trackEl.setAttribute("x", String(origX));
				trackEl.setAttribute("width", String(origWidth));
				if (fillEl) {
					fillEl.setAttribute("x", String(origX));
					if (origFillWidth !== null) {
						fillEl.setAttribute("width", origFillWidth);
					}
				}
				if (metaEl && origMetaX !== null) {
					metaEl.setAttribute("x", origMetaX);
				}
				if (leftHandle) {
					leftHandle.setAttribute("x", String(origX - 2));
				}
				if (rightHandle) {
					rightHandle.setAttribute("x", String(origX + origWidth - 6));
				}
			}
		};

		const positionTooltip = (clientX: number, clientY: number) => {
			const shellRect = shell.getBoundingClientRect();
			const maxTipX = Math.max(8, shellRect.width - 190);
			const tipX = Math.max(8, Math.min(maxTipX, clientX - shellRect.left + 12));
			const tipY = Math.max(8, clientY - shellRect.top - 34);
			dragTooltip.setCssProps({
				"--bf-tip-x": `${Math.round(tipX)}px`,
				"--bf-tip-y": `${Math.round(tipY)}px`,
			});
		};

		const applyPreview = (deltaDays: number) => {
			let nextStart = origStart;
			let nextEnd = origEnd;

			if (mode === "move") {
				nextStart = addUtcDays(origStart, deltaDays);
				nextEnd = addUtcDays(origEnd, deltaDays);
			} else if (mode === "resize-start") {
				const maxShift = origDurationDays - 1;
				const clampedShift = Math.min(maxShift, deltaDays);
				nextStart = addUtcDays(origStart, clampedShift);
				nextEnd = origEnd;
			} else {
				const minShift = -(origDurationDays - 1);
				const clampedShift = Math.max(minShift, deltaDays);
				nextStart = origStart;
				nextEnd = addUtcDays(origEnd, clampedShift);
			}

			previewStart = nextStart;
			previewEnd = nextEnd;

			const nextStartOffset = diffUtcDays(layout.minDate, nextStart);
			const nextDur = Math.max(1, diffUtcDays(nextStart, nextEnd) + 1);
			const nextX = Math.round(nextStartOffset * layout.pxPerDay);
			const nextWidth = bar.isMilestone ? 16 : Math.max(14, Math.round(nextDur * layout.pxPerDay));

			if (bar.isMilestone) {
				const cx = nextX + 8;
				const cy = bar.y + Math.round(bar.height / 2);
				trackEl.setAttribute("points", buildDiamondPoints(cx, cy, 8));
			} else {
				trackEl.setAttribute("x", String(nextX));
				trackEl.setAttribute("width", String(nextWidth));
				if (fillEl) {
					fillEl.setAttribute("x", String(nextX));
					fillEl.setAttribute("width", String(Math.round((nextWidth * bar.progress) / 100)));
				}
				if (metaEl) {
					metaEl.setAttribute("x", String(nextX + nextWidth + 6));
				}
				if (leftHandle) {
					leftHandle.setAttribute("x", String(nextX - 2));
				}
				if (rightHandle) {
					rightHandle.setAttribute("x", String(nextX + nextWidth - 6));
				}
			}

			dragTooltip.setText(
				`${formatIsoDate(nextStart)} → ${formatIsoDate(nextEnd)} (${nextDur}${t(locale, "daysSuffix")})`,
			);
		};

		const onMove = (moveEvt: PointerEvent) => {
			const dx = moveEvt.clientX - startClientX;
			if (!movedBeyondDeadzone && Math.abs(dx) < deadzone) {
				return;
			}
			movedBeyondDeadzone = true;
			dragTooltip.removeClass("bf-hidden");
			shell.addClass("is-dragging");
			positionTooltip(moveEvt.clientX, moveEvt.clientY);

			const deltaDays = Math.round(dx / layout.pxPerDay);
			if (deltaDays !== currentDeltaDays) {
				currentDeltaDays = deltaDays;
				applyPreview(deltaDays);
			}
		};

		const detachListeners = () => {
			doc.removeEventListener("pointermove", onMove);
			doc.removeEventListener("pointerup", finish);
			doc.removeEventListener("pointercancel", cancelDrag);
			activeCleanup = null;
			dragTooltip.addClass("bf-hidden");
			shell.removeClass("is-dragging");
		};

		const cancelDrag = () => {
			detachListeners();
			restoreOriginalGeometry();
		};

		const finish = (upEvt: PointerEvent) => {
			detachListeners();

			if (!movedBeyondDeadzone) {
				// Restore position & treat as normal click to open note
				restoreOriginalGeometry();
				callbacks.onOpenFile(bar, upEvt);
				return;
			}

			const nextStartIso = formatIsoDate(previewStart);
			const nextEndIso = formatIsoDate(previewEnd);
			if (
				nextStartIso !== formatIsoDate(origStart) ||
				nextEndIso !== formatIsoDate(origEnd)
			) {
				callbacks.onRescheduleBar(bar, nextStartIso, nextEndIso);
			}
		};

		doc.addEventListener("pointermove", onMove);
		doc.addEventListener("pointerup", finish);
		doc.addEventListener("pointercancel", cancelDrag);
		activeCleanup = () => {
			detachListeners();
			restoreOriginalGeometry();
		};
	};

	// Bars layer
	for (const bar of layout.bars) {
		const bx = bar.x - xOffset;
		const isCritBar = showCriticalPath && Boolean(bar.isCritical);
		const rowGroup = createSvgEl(doc, "g", {
			class: `bf-gantt-bar-group bf-tone-${bar.statusTone}${isCritBar ? " bf-is-critical" : ""}`,
		});

		const titleEl = createSvgEl(doc, "title", {});
		titleEl.textContent = buildBarTooltip(bar, locale);
		rowGroup.appendChild(titleEl);

		// Baseline ghost bar
		if (
			showBaseline &&
			bar.baselineX !== null &&
			bar.baselineX !== undefined &&
			bar.baselineWidth !== null &&
			bar.baselineWidth !== undefined
		) {
			rowGroup.appendChild(
				createSvgEl(doc, "rect", {
					class: "bf-gantt-baseline-bar",
					x: bar.baselineX - xOffset,
					y: bar.y + bar.height + 2,
					width: bar.baselineWidth,
					height: 4,
					rx: 2,
				}),
			);
		}

		if (bar.isMilestone) {
			const cx = bx + 8;
			const cy = bar.y + Math.round(bar.height / 2);
			const diamond = createSvgEl(doc, "polygon", {
				class: "bf-gantt-milestone bf-draggable-bar",
				points: buildDiamondPoints(cx, cy, 8),
			});
			rowGroup.appendChild(diamond);
			diamond.addEventListener("pointerdown", (evt) => {
				startDrag(bar, "move", evt, diamond, null, null, null, null);
			});
		} else {
			const trackEl = createSvgEl(doc, "rect", {
				class: "bf-gantt-bar-track bf-draggable-bar",
				x: bx,
				y: bar.y,
				width: bar.width,
				height: bar.height,
				rx: 5,
				ry: 5,
			});
			rowGroup.appendChild(trackEl);

			let fillEl: SVGElement | null = null;
			if (bar.progressWidth > 0) {
				fillEl = createSvgEl(doc, "rect", {
					class: "bf-gantt-bar-fill",
					x: bx,
					y: bar.y,
					width: Math.min(bar.width, bar.progressWidth),
					height: bar.height,
					rx: 5,
					ry: 5,
				});
				rowGroup.appendChild(fillEl);
			}

			const metaParts: string[] = [];
			metaParts.push(bar.width >= 42 ? `${bar.progress}%` : `${bar.durationDays}${t(locale, "daysSuffix")}`);
			const metaEl = createSvgEl(doc, "text", {
				class: "bf-gantt-bar-meta",
				x: bx + bar.width + 6,
				y: bar.y + 14,
			});
			metaEl.textContent = metaParts.join(" · ");
			rowGroup.appendChild(metaEl);

			// Invisible-until-hover edge resize handles
			const leftHandle = createSvgEl(doc, "rect", {
				class: "bf-gantt-handle bf-handle-left",
				x: bx - 2,
				y: bar.y,
				width: 8,
				height: bar.height,
				rx: 3,
			});
			const rightHandle = createSvgEl(doc, "rect", {
				class: "bf-gantt-handle bf-handle-right",
				x: bx + bar.width - 6,
				y: bar.y,
				width: 8,
				height: bar.height,
				rx: 3,
			});
			rowGroup.appendChild(leftHandle);
			rowGroup.appendChild(rightHandle);

			trackEl.addEventListener("pointerdown", (evt) => {
				startDrag(bar, "move", evt, trackEl, fillEl, metaEl, leftHandle, rightHandle);
			});
			leftHandle.addEventListener("pointerdown", (evt) => {
				startDrag(bar, "resize-start", evt, trackEl, fillEl, metaEl, leftHandle, rightHandle);
			});
			rightHandle.addEventListener("pointerdown", (evt) => {
				startDrag(bar, "resize-end", evt, trackEl, fillEl, metaEl, leftHandle, rightHandle);
			});
		}

		rowGroup.addEventListener("mouseover", (evt) => {
			callbacks.onHoverFile(bar, rowGroup, evt);
		});

		svg.appendChild(rowGroup);
	}

	// Today marker
	if (layout.todayX !== null) {
		const tx = layout.todayX - xOffset;
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: "bf-gantt-today-line",
				x1: tx,
				y1: layout.headerHeight,
				x2: tx,
				y2: layout.totalHeight,
			}),
		);
		svg.appendChild(
			createSvgEl(doc, "rect", {
				class: "bf-gantt-today-pill",
				x: tx - 20,
				y: layout.headerHeight - 16,
				width: 40,
				height: 14,
				rx: 3,
			}),
		);
		const todayText = createSvgEl(doc, "text", {
			class: "bf-gantt-today-text",
			x: tx,
			y: layout.headerHeight - 6,
			"text-anchor": "middle",
		});
		todayText.textContent = t(locale, "todayLabel").toUpperCase();
		svg.appendChild(todayText);
	}

	rightPane.appendChild(svg);

	return {
		scrollToToday: () => {
			if (layout.todayX === null) {
				return;
			}
			const tx = layout.todayX - xOffset;
			const target = Math.max(0, tx - Math.round(rightPane.clientWidth * 0.35));
			rightPane.scrollLeft = target;
		},
		scrollToLeft: (x: number) => {
			rightPane.scrollLeft = Math.max(0, x);
		},
		getScrollLeft: () => rightPane.scrollLeft,
		cleanup,
	};
}
