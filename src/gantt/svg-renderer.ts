import type { GanttBar, GanttLayout, PriorityTone, ReportTheme, ResolvedLocale, StatusTone } from "../types";
import { t } from "../i18n";
import { formatIsoDate } from "./date-parser";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface SvgPalette {
	bg: string;
	surface: string;
	headerBg: string;
	border: string;
	gridLine: string;
	text: string;
	muted: string;
	today: string;
	groupBg: string;
	tone: Record<StatusTone, { fill: string; progress: string }>;
}

export function getReportSvgPalette(theme: ReportTheme): SvgPalette {
	if (theme === "minimal") {
		return {
			bg: "#ffffff",
			surface: "#f8fafc",
			headerBg: "#f1f5f9",
			border: "#cbd5e1",
			gridLine: "#e2e8f0",
			text: "#0f172a",
			muted: "#64748b",
			today: "#dc2626",
			groupBg: "#f1f5f9",
			tone: {
				done: { fill: "#86efac", progress: "#15803d" },
				"in-progress": { fill: "#93c5fd", progress: "#1d4ed8" },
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
			text: "#292524",
			muted: "#78716c",
			today: "#be123c",
			groupBg: "#f0e9dc",
			tone: {
				done: { fill: "#a7d7b8", progress: "#2f6f4e" },
				"in-progress": { fill: "#d8b4fe", progress: "#6b21a8" },
				blocked: { fill: "#fcd34d", progress: "#92400e" },
				overdue: { fill: "#fca5a5", progress: "#991b1b" },
				planned: { fill: "#d6d3d1", progress: "#57534e" },
			},
		};
	}
	// Default: slate
	return {
		bg: "#ffffff",
		surface: "#f8fafc",
		headerBg: "#1e293b",
		border: "#cbd5e1",
		gridLine: "#e2e8f0",
		text: "#0f172a",
		muted: "#64748b",
		today: "#ef4444",
		groupBg: "#eef2ff",
		tone: {
			done: { fill: "#6ee7b7", progress: "#059669" },
			"in-progress": { fill: "#a5b4fc", progress: "#4f46e5" },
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

function buildBarTooltip(bar: GanttBar): string {
	let text = `${bar.label} — ${formatIsoDate(bar.startDate)} → ${formatIsoDate(bar.endDate)} (${bar.progress}%)`;
	if (bar.priority) {
		text += ` · ${bar.priority}`;
	}
	if (bar.owner) {
		text += ` · ${bar.owner}`;
	}
	return text;
}

function getPriorityDotHex(tone: PriorityTone): string {
	switch (tone) {
		case "high":
			return "#ef4444";
		case "medium":
			return "#f59e0b";
		case "low":
			return "#94a3b8";
		case "custom":
			return "#6366f1";
		default:
			return "";
	}
}

/**
 * Generates a self-contained, XML-safe standalone SVG string for export or HTML embedding.
 */
export function buildGanttSvgString(
	layout: GanttLayout,
	locale: ResolvedLocale,
	theme: ReportTheme = "slate",
	title?: string,
): string {
	const palette = getReportSvgPalette(theme);
	const headerTextColor = theme === "slate" ? "#f8fafc" : palette.text;
	const headerMutedColor = theme === "slate" ? "#cbd5e1" : palette.muted;
	const topOffset = title ? 40 : 0;
	const svgHeight = layout.totalHeight + topOffset;

	const parts: string[] = [];
	parts.push(
		`<svg xmlns="${SVG_NS}" viewBox="0 0 ${layout.totalWidth} ${svgHeight}" width="${layout.totalWidth}" height="${svgHeight}" role="img" aria-label="${escapeXml(title || t(locale, "reportTimelineHeading"))}">`,
	);
	parts.push(`<rect x="0" y="0" width="${layout.totalWidth}" height="${svgHeight}" fill="${palette.bg}" />`);

	if (title) {
		parts.push(
			`<text x="14" y="26" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="16" font-weight="700" fill="${palette.text}">${escapeXml(title)}</text>`,
		);
	}

	parts.push(`<g transform="translate(0, ${topOffset})">`);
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

	// Rows and bars
	const hasAnyPriority = layout.bars.some((b) => Boolean(b.priorityTone));
	const labelX = hasAnyPriority ? 24 : 12;
	const labelMaxChars = hasAnyPriority ? 26 : 28;
	for (let i = 0; i < layout.bars.length; i += 1) {
		const bar = layout.bars[i];
		if (!bar) continue;
		const rowTop = bar.y - Math.round((layout.rowHeight - bar.height) / 2);
		const rowBottom = rowTop + layout.rowHeight;
		if (i % 2 === 1) {
			parts.push(`<rect x="0" y="${rowTop}" width="${layout.totalWidth}" height="${layout.rowHeight}" fill="${palette.surface}" fill-opacity="0.55" />`);
		}
		parts.push(`<line x1="0" y1="${rowBottom}" x2="${layout.totalWidth}" y2="${rowBottom}" stroke="${palette.gridLine}" stroke-width="1" />`);
		if (bar.priorityTone) {
			parts.push(
				`<circle cx="14" cy="${bar.y + 10}" r="3.5" fill="${getPriorityDotHex(bar.priorityTone)}" />`,
			);
		}
		parts.push(
			`<text x="${labelX}" y="${bar.y + 14}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="11.5" fill="${palette.text}">${escapeXml(truncateLabel(bar.label, labelMaxChars))}</text>`,
		);

		const colors = palette.tone[bar.statusTone];
		const tooltipText = buildBarTooltip(bar);

		if (bar.isMilestone) {
			const cx = bar.x + 8;
			const cy = bar.y + Math.round(bar.height / 2);
			parts.push(`<polygon points="${buildDiamondPoints(cx, cy, 8)}" fill="${colors.progress}"><title>${escapeXml(tooltipText)}</title></polygon>`);
		} else {
			parts.push(`<rect x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="5" ry="5" fill="${colors.fill}"><title>${escapeXml(tooltipText)}</title></rect>`);
			if (bar.progressWidth > 0) {
				parts.push(`<rect x="${bar.x}" y="${bar.y}" width="${Math.min(bar.width, bar.progressWidth)}" height="${bar.height}" rx="5" ry="5" fill="${colors.progress}" />`);
			}
			const metaLabel = bar.width >= 60 ? `${bar.progress}%` : `${bar.durationDays}${t(locale, "daysSuffix")}`;
			if (bar.width >= 42) {
				parts.push(
					`<text x="${bar.x + bar.width + 6}" y="${bar.y + 14}" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="10" fill="${palette.muted}">${escapeXml(metaLabel)}</text>`,
				);
			}
		}
	}

	// Separator between label column and timeline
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
}

/**
 * Builds an interactive SVG chart using DOM APIs exclusively (zero innerHTML, zero inline .style assignments).
 * All colors come from CSS classes defined in styles.css using Obsidian theme variables.
 */
export function renderGanttSvgToElement(
	containerEl: HTMLElement,
	layout: GanttLayout,
	locale: ResolvedLocale,
	callbacks: InteractiveGanttCallbacks,
): SVGSVGElement {
	const doc = containerEl.ownerDocument;
	const svg = createSvgEl(doc, "svg", {
		class: "bf-gantt-svg",
		viewBox: `0 0 ${layout.totalWidth} ${layout.totalHeight}`,
		width: layout.totalWidth,
		height: layout.totalHeight,
		role: "img",
		"aria-label": t(locale, "reportTimelineHeading"),
	}) as SVGSVGElement;

	// Header background
	svg.appendChild(
		createSvgEl(doc, "rect", {
			class: "bf-gantt-header-bg",
			x: 0,
			y: 0,
			width: layout.totalWidth,
			height: layout.headerHeight,
		}),
	);

	const headerLabel = createSvgEl(doc, "text", {
		class: "bf-gantt-header-title",
		x: 12,
		y: Math.round(layout.headerHeight / 2 + 4),
	});
	headerLabel.textContent = t(locale, "reportColItem");
	svg.appendChild(headerLabel);

	// Ticks
	for (const tick of layout.ticks) {
		const tx = layout.labelColumnWidth + tick.x;
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: tick.isMajor ? "bf-gantt-grid-major" : "bf-gantt-grid-line",
				x1: tx,
				y1: 0,
				x2: tx,
				y2: layout.totalHeight,
			}),
		);
		if (tick.subLabel) {
			const sub = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-sub",
				x: tx + 6,
				y: 19,
			});
			sub.textContent = tick.subLabel;
			svg.appendChild(sub);

			const main = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-main",
				x: tx + 6,
				y: 38,
			});
			main.textContent = tick.label;
			svg.appendChild(main);
		} else {
			const main = createSvgEl(doc, "text", {
				class: "bf-gantt-tick-main",
				x: tx + 6,
				y: 32,
			});
			main.textContent = tick.label;
			svg.appendChild(main);
		}
	}

	// Group headers
	for (const group of layout.groupHeaders) {
		svg.appendChild(
			createSvgEl(doc, "rect", {
				class: "bf-gantt-group-bg",
				x: 0,
				y: group.y,
				width: layout.totalWidth,
				height: 28,
			}),
		);
		const gt = createSvgEl(doc, "text", {
			class: "bf-gantt-group-label",
			x: 12,
			y: group.y + 18,
		});
		gt.textContent = `${group.label} (${group.count})`;
		svg.appendChild(gt);
	}

	// Bars and row labels
	const hasAnyPriority = layout.bars.some((b) => Boolean(b.priorityTone));
	const labelX = hasAnyPriority ? 24 : 12;
	const labelMaxChars = hasAnyPriority ? 26 : 28;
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
					width: layout.totalWidth,
					height: layout.rowHeight,
				}),
			);
		}
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: "bf-gantt-grid-line",
				x1: 0,
				y1: rowBottom,
				x2: layout.totalWidth,
				y2: rowBottom,
			}),
		);

		const rowGroup = createSvgEl(doc, "g", {
			class: `bf-gantt-bar-group bf-tone-${bar.statusTone}`,
		});

		if (bar.priorityTone) {
			rowGroup.appendChild(
				createSvgEl(doc, "circle", {
					class: `bf-gantt-priority-dot is-${bar.priorityTone}`,
					cx: 14,
					cy: bar.y + 10,
					r: 3.5,
				}),
			);
		}

		const labelText = createSvgEl(doc, "text", {
			class: "bf-gantt-row-label",
			x: labelX,
			y: bar.y + 14,
		});
		labelText.textContent = truncateLabel(bar.label, labelMaxChars);
		rowGroup.appendChild(labelText);

		const titleEl = createSvgEl(doc, "title", {});
		titleEl.textContent = buildBarTooltip(bar);
		rowGroup.appendChild(titleEl);

		if (bar.isMilestone) {
			const cx = bar.x + 8;
			const cy = bar.y + Math.round(bar.height / 2);
			rowGroup.appendChild(
				createSvgEl(doc, "polygon", {
					class: "bf-gantt-milestone",
					points: buildDiamondPoints(cx, cy, 8),
				}),
			);
		} else {
			rowGroup.appendChild(
				createSvgEl(doc, "rect", {
					class: "bf-gantt-bar-track",
					x: bar.x,
					y: bar.y,
					width: bar.width,
					height: bar.height,
					rx: 5,
					ry: 5,
				}),
			);
			if (bar.progressWidth > 0) {
				rowGroup.appendChild(
					createSvgEl(doc, "rect", {
						class: "bf-gantt-bar-fill",
						x: bar.x,
						y: bar.y,
						width: Math.min(bar.width, bar.progressWidth),
						height: bar.height,
						rx: 5,
						ry: 5,
					}),
				);
			}
			const meta = createSvgEl(doc, "text", {
				class: "bf-gantt-bar-meta",
				x: bar.x + bar.width + 6,
				y: bar.y + 14,
			});
			meta.textContent = bar.width >= 42 ? `${bar.progress}%` : `${bar.durationDays}${t(locale, "daysSuffix")}`;
			rowGroup.appendChild(meta);
		}

		rowGroup.addEventListener("click", (evt) => {
			callbacks.onOpenFile(bar, evt);
		});
		rowGroup.addEventListener("mouseover", (evt) => {
			callbacks.onHoverFile(bar, rowGroup, evt);
		});

		svg.appendChild(rowGroup);
	}

	// Column divider
	svg.appendChild(
		createSvgEl(doc, "line", {
			class: "bf-gantt-divider",
			x1: layout.labelColumnWidth,
			y1: 0,
			x2: layout.labelColumnWidth,
			y2: layout.totalHeight,
		}),
	);

	// Today marker
	if (layout.todayX !== null) {
		svg.appendChild(
			createSvgEl(doc, "line", {
				class: "bf-gantt-today-line",
				x1: layout.todayX,
				y1: layout.headerHeight,
				x2: layout.todayX,
				y2: layout.totalHeight,
			}),
		);
		svg.appendChild(
			createSvgEl(doc, "rect", {
				class: "bf-gantt-today-pill",
				x: layout.todayX - 20,
				y: layout.headerHeight - 16,
				width: 40,
				height: 14,
				rx: 3,
			}),
		);
		const todayText = createSvgEl(doc, "text", {
			class: "bf-gantt-today-text",
			x: layout.todayX,
			y: layout.headerHeight - 6,
			"text-anchor": "middle",
		});
		todayText.textContent = t(locale, "todayLabel").toUpperCase();
		svg.appendChild(todayText);
	}

	containerEl.appendChild(svg);
	return svg;
}
