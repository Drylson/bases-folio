import {
	BasesView,
	Keymap,
	Notice,
	parsePropertyId,
	TFile,
	type BasesEntry,
	type BasesPropertyId,
	type HoverParent,
	type HoverPopover,
	type QueryController,
} from "obsidian";
import {
	BASES_FOLIO_VIEW_TYPE,
	isProFormat,
	isProZoomScale,
	type CellScalar,
	type ColumnDef,
	type ExportFormat,
	type NormalizedDataset,
	type NormalizedRow,
	type ReportExportOptions,
	type ResolvedLocale,
	type ZoomScale,
} from "../types";
import { t } from "../i18n";
import { formatIsoDate, parseFlexibleDate, parseProgress } from "../gantt/date-parser";
import { buildGanttLayout } from "../gantt/layout";
import { renderGanttSvgToElement } from "../gantt/svg-renderer";
import { exportReportToVault } from "../export/vault-writer";
import { EditScheduleModal, ExportReportModal } from "./modals";

export interface BasesFolioHost {
	getLocale: () => ResolvedLocale;
	isProUnlocked: () => boolean;
	getExportFolder: () => string;
	getDefaultExportOptions: (baseTitle: string, baseName: string, zoomScale: ZoomScale, highlightOverdue: boolean) => ReportExportOptions;
	openProModal: () => void;
	createStarterBase: () => Promise<void>;
	onViewDatasetReady?: (view: BasesFolioView) => void;
}

const DEFAULT_PROP_START = "note.start";
const DEFAULT_PROP_END = "note.due";
const DEFAULT_PROP_STATUS = "note.status";
const DEFAULT_PROP_PROGRESS = "note.progress";

function extractScalar(raw: unknown): CellScalar {
	if (raw === null || raw === undefined) {
		return null;
	}
	if (typeof raw === "number" || typeof raw === "boolean") {
		return raw;
	}
	if (typeof raw === "string") {
		return raw;
	}
	if (typeof raw === "object") {
		const candidate = raw as { data?: unknown; toString?: () => string };
		if (typeof candidate.data === "number" || typeof candidate.data === "boolean") {
			return candidate.data;
		}
		if (typeof candidate.toString === "function") {
			const str = candidate.toString();
			return str === "[object Object]" ? "" : str;
		}
	}
	return null;
}

function safeValueToString(value: { isTruthy?: () => boolean; toString: () => string } | null): string {
	if (!value) {
		return "";
	}
	try {
		const text = value.toString();
		if (!text || text === "null" || text === "undefined") {
			return "";
		}
		return text;
	} catch {
		return "";
	}
}

function stripPropertyPrefix(propId: string): string {
	try {
		const parsed = parsePropertyId(propId as BasesPropertyId);
		return parsed.name;
	} catch {
		const dotIdx = propId.indexOf(".");
		return dotIdx >= 0 ? propId.slice(dotIdx + 1) : propId;
	}
}

export class BasesFolioView extends BasesView implements HoverParent {
	public readonly type = BASES_FOLIO_VIEW_TYPE;
	public hoverPopover: HoverPopover | null = null;
	private containerEl: HTMLElement;
	private host: BasesFolioHost;
	private currentZoomOverride: ZoomScale | null = null;

	constructor(controller: QueryController, parentEl: HTMLElement, host: BasesFolioHost) {
		super(controller);
		this.host = host;
		this.containerEl = parentEl.createDiv({ cls: "bf-view-root" });
	}

	private getConfiguredPropId(key: string, fallback: string): BasesPropertyId {
		const configured = this.config.getAsPropertyId(key);
		if (configured) {
			return configured;
		}
		const available = this.allProperties ?? [];
		const matched = available.find((p) => p === fallback);
		if (matched) {
			return matched;
		}
		return fallback as BasesPropertyId;
	}

	private resolveZoomScale(): ZoomScale {
		if (this.currentZoomOverride) {
			if (!isProZoomScale(this.currentZoomOverride) || this.host.isProUnlocked()) {
				return this.currentZoomOverride;
			}
		}
		const rawVal = this.config.get("zoomScale");
		const raw = typeof rawVal === "string" ? rawVal : "week";
		if (raw === "day" || raw === "week" || raw === "month" || raw === "quarter") {
			if (isProZoomScale(raw) && !this.host.isProUnlocked()) {
				return "week";
			}
			return raw;
		}
		return "week";
	}

	private resolveHighlightOverdue(): boolean {
		if (!this.host.isProUnlocked()) {
			return false;
		}
		const raw = this.config.get("highlightOverdue");
		return raw === undefined ? true : Boolean(raw);
	}

	/**
	 * Extracts a plain detached dataset without retaining references to `this.data` or `BasesEntry`.
	 */
	public buildDatasetSnapshot(): NormalizedDataset {
		const order = this.config.getOrder();
		const fallbackProps = order.length > 0 ? order : (this.data.properties ?? []);
		const columns: ColumnDef[] = fallbackProps.map((propId) => ({
			id: propId,
			label: this.config.getDisplayName(propId) || stripPropertyPrefix(propId),
		}));

		if (!columns.some((c) => c.id === "file.name")) {
			columns.unshift({ id: "file.name", label: t(this.host.getLocale(), "reportColItem") });
		}

		const startProp = this.getConfiguredPropId("startDateProp", DEFAULT_PROP_START);
		const endProp = this.getConfiguredPropId("endDateProp", DEFAULT_PROP_END);
		const statusProp = this.getConfiguredPropId("statusProp", DEFAULT_PROP_STATUS);
		const progressProp = this.getConfiguredPropId("progressProp", DEFAULT_PROP_PROGRESS);

		const rows: NormalizedRow[] = [];
		const groupNames: string[] = [];
		const seenGroups = new Set<string>();

		const appendEntry = (entry: BasesEntry, groupKey: string) => {
			if (!seenGroups.has(groupKey)) {
				seenGroups.add(groupKey);
				groupNames.push(groupKey);
			}
			const values: Record<string, string> = {};
			const rawValues: Record<string, CellScalar> = {};
			for (const col of columns) {
				if (col.id === "file.name") {
					values[col.id] = entry.file.basename;
					rawValues[col.id] = entry.file.basename;
					continue;
				}
				const val = entry.getValue(col.id as BasesPropertyId);
				values[col.id] = safeValueToString(val);
				rawValues[col.id] = val ? extractScalar(val) : null;
			}

			const startVal = entry.getValue(startProp);
			const endVal = entry.getValue(endProp);
			const statusVal = entry.getValue(statusProp);
			const progressVal = entry.getValue(progressProp);

			const startDate = parseFlexibleDate(startVal);
			const endDate = parseFlexibleDate(endVal);
			const statusStr = safeValueToString(statusVal);
			const progress = parseProgress(progressVal ? extractScalar(progressVal) : null);

			rows.push({
				filePath: entry.file.path,
				fileName: entry.file.basename,
				groupKey,
				values,
				rawValues,
				startDate,
				endDate,
				progress,
				status: statusStr,
				isMilestone: (startDate !== null && endDate === null) || (startDate === null && endDate !== null),
			});
		};

		for (const group of this.data.groupedData) {
			const groupKey = group.hasKey() && group.key ? safeValueToString(group.key) : "";
			for (const entry of group.entries) {
				appendEntry(entry, groupKey);
			}
		}

		const baseName = this.config.name || "Base";
		return {
			title: baseName,
			baseName,
			columns,
			rows,
			groups: groupNames,
			generatedAt: new Date(),
			startDateProp: startProp,
			endDateProp: endProp,
			statusProp,
			progressProp,
		};
	}

	public openExportModal(presetFormat?: ExportFormat): void {
		const locale = this.host.getLocale();
		const dataset = this.buildDatasetSnapshot();
		const scale = this.resolveZoomScale();
		const highlightOverdue = this.resolveHighlightOverdue();
		const defaults = this.host.getDefaultExportOptions(
			dataset.title,
			dataset.baseName,
			scale,
			highlightOverdue,
		);
		if (presetFormat) {
			defaults.format = presetFormat;
		}

		new ExportReportModal(this.app, {
			locale,
			isPro: this.host.isProUnlocked(),
			initial: defaults,
			onRequirePro: () => this.host.openProModal(),
			onExport: async (chosenOptions) => {
				try {
					const created = await exportReportToVault(
						this.app,
						this.host.getExportFolder(),
						dataset,
						chosenOptions,
					);
					const noticeEl = createFragment();
					noticeEl.appendText(`${t(locale, "exportSuccess", { path: created.path })} `);
					const openLink = noticeEl.createEl("a", {
						text: t(locale, "exportOpenFile"),
						href: "#",
					});
					openLink.addEventListener("click", (evt) => {
						evt.preventDefault();
						void this.app.workspace.openLinkText(created.path, "", true);
					});
					new Notice(noticeEl, 7000);
				} catch (err) {
					const reason = err instanceof Error ? err.message : String(err);
					new Notice(t(locale, "exportFailed", { reason }));
				}
			},
		}).open();
	}

	private openEditScheduleModal(row: NormalizedRow): void {
		const locale = this.host.getLocale();
		const file = this.app.vault.getFileByPath(row.filePath);
		if (!(file instanceof TFile)) {
			new Notice(t(locale, "editMissingFile"));
			return;
		}
		const startKey = stripPropertyPrefix(this.getConfiguredPropId("startDateProp", DEFAULT_PROP_START));
		const endKey = stripPropertyPrefix(this.getConfiguredPropId("endDateProp", DEFAULT_PROP_END));
		const statusKey = stripPropertyPrefix(this.getConfiguredPropId("statusProp", DEFAULT_PROP_STATUS));
		const progressKey = stripPropertyPrefix(this.getConfiguredPropId("progressProp", DEFAULT_PROP_PROGRESS));

		new EditScheduleModal(
			this.app,
			locale,
			row.fileName,
			{
				startDate: formatIsoDate(row.startDate),
				endDate: formatIsoDate(row.endDate),
				status: row.status,
				progress: row.progress !== null ? String(row.progress) : "",
			},
			async (updated) => {
				await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
					if (updated.startDate) {
						fm[startKey] = updated.startDate;
					} else {
						delete fm[startKey];
					}
					if (updated.endDate) {
						fm[endKey] = updated.endDate;
					} else {
						delete fm[endKey];
					}
					if (updated.status) {
						fm[statusKey] = updated.status;
					} else {
						delete fm[statusKey];
					}
					if (updated.progress !== null) {
						fm[progressKey] = updated.progress;
					} else {
						delete fm[progressKey];
					}
				});
				new Notice(t(locale, "editSaved", { name: row.fileName }));
			},
		).open();
	}

	public onDataUpdated(): void {
		this.render();
		this.host.onViewDatasetReady?.(this);
	}

	public refreshFromHost(): void {
		this.render();
	}

	private render(): void {
		const locale = this.host.getLocale();
		const isPro = this.host.isProUnlocked();
		const dataset = this.buildDatasetSnapshot();
		const zoomScale = this.resolveZoomScale();
		const highlightOverdue = this.resolveHighlightOverdue();

		this.containerEl.empty();

		// Empty state (no rows at all)
		if (dataset.rows.length === 0) {
			const emptyEl = this.containerEl.createDiv({ cls: "bf-empty-state" });
			emptyEl.createEl("h3", { text: t(locale, "emptyTitle") });
			emptyEl.createEl("p", { text: t(locale, "emptyBody") });
			const starterBtn = emptyEl.createEl("button", {
				cls: "mod-cta",
				text: t(locale, "cmdCreateStarterBase"),
			});
			starterBtn.addEventListener("click", () => {
				void this.host.createStarterBase();
			});
			return;
		}

		const layout = buildGanttLayout(dataset, {
			scale: zoomScale,
			locale,
			highlightOverdue,
		});

		// Toolbar
		const toolbar = this.containerEl.createDiv({ cls: "bf-toolbar" });
		const zoomGroup = toolbar.createDiv({ cls: "bf-zoom-group" });
		zoomGroup.createSpan({ cls: "bf-toolbar-label", text: t(locale, "toolbarZoomLabel") });

		const scales: Array<{ id: ZoomScale; label: string }> = [
			{ id: "day", label: t(locale, "zoomDay") },
			{ id: "week", label: t(locale, "zoomWeek") },
			{ id: "month", label: t(locale, "zoomMonth") },
			{ id: "quarter", label: t(locale, "zoomQuarter") },
		];
		for (const s of scales) {
			const locked = isProZoomScale(s.id) && !isPro;
			const btn = zoomGroup.createEl("button", {
				cls: `bf-zoom-btn${zoomScale === s.id ? " is-active" : ""}${locked ? " is-locked" : ""}`,
				text: locked ? `${s.label} (${t(locale, "proBadge")})` : s.label,
			});
			btn.addEventListener("click", () => {
				if (locked) {
					this.host.openProModal();
					return;
				}
				this.currentZoomOverride = s.id;
				this.config.set("zoomScale", s.id);
				this.render();
			});
		}

		const exportGroup = toolbar.createDiv({ cls: "bf-export-group" });
		const quickFormats: Array<{ fmt: ExportFormat; label: string }> = [
			{ fmt: "csv", label: "CSV" },
			{ fmt: "markdown", label: "MD" },
			{ fmt: "pdf", label: "PDF" },
			{ fmt: "xlsx", label: "Excel" },
			{ fmt: "html", label: "HTML" },
			{ fmt: "svg", label: "SVG" },
		];
		for (const item of quickFormats) {
			const locked = isProFormat(item.fmt) && !isPro;
			const btn = exportGroup.createEl("button", {
				cls: `bf-export-btn${locked ? " is-locked" : ""}`,
				text: locked ? `${item.label} · ${t(locale, "proBadge")}` : item.label,
			});
			btn.addEventListener("click", () => {
				if (locked) {
					this.host.openProModal();
					return;
				}
				this.openExportModal(item.fmt);
			});
		}

		// KPI strip
		const kpiStrip = this.containerEl.createDiv({ cls: "bf-kpi-strip" });
		const kpis: Array<{ label: string; value: string; mod?: string }> = [
			{ label: t(locale, "kpiTotal"), value: String(layout.kpis.totalItems) },
			{ label: t(locale, "kpiCompleted"), value: String(layout.kpis.completedItems), mod: "done" },
			{ label: t(locale, "kpiInProgress"), value: String(layout.kpis.inProgressItems), mod: "active" },
			...(highlightOverdue ? [{ label: t(locale, "kpiOverdue"), value: String(layout.kpis.overdueItems), mod: "overdue" }] : []),
			{ label: t(locale, "kpiAvgProgress"), value: `${layout.kpis.averageProgress}%` },
		];
		for (const k of kpis) {
			const card = kpiStrip.createDiv({ cls: `bf-kpi-card${k.mod ? ` is-${k.mod}` : ""}` });
			card.createDiv({ cls: "bf-kpi-label", text: k.label });
			card.createDiv({ cls: "bf-kpi-value", text: k.value });
		}

		// Gantt chart or guidance
		if (layout.bars.length === 0) {
			const nodates = this.containerEl.createDiv({ cls: "bf-empty-state" });
			nodates.createEl("h3", { text: t(locale, "noDatesTitle") });
			nodates.createEl("p", { text: t(locale, "noDatesBody") });
		} else {
			const chartWrap = this.containerEl.createDiv({ cls: "bf-gantt-scroll" });
			renderGanttSvgToElement(chartWrap, layout, locale, {
				onOpenFile: (bar, evt) => {
					evt.preventDefault();
					void this.app.workspace.openLinkText(
						bar.filePath,
						"",
						Keymap.isModEvent(evt),
					);
				},
				onHoverFile: (bar, targetEl, evt) => {
					this.app.workspace.trigger("hover-link", {
						event: evt,
						source: BASES_FOLIO_VIEW_TYPE,
						hoverParent: this,
						targetEl,
						linktext: bar.filePath,
					});
				},
			});

			// Compact legend
			const legend = this.containerEl.createDiv({ cls: "bf-legend" });
			const legendItems: Array<{ cls: string; label: string }> = [
				{ cls: "done", label: t(locale, "legendDone") },
				{ cls: "in-progress", label: t(locale, "legendInProgress") },
				{ cls: "planned", label: t(locale, "legendPlanned") },
				{ cls: "blocked", label: t(locale, "legendBlocked") },
				...(highlightOverdue ? [{ cls: "overdue", label: t(locale, "legendOverdue") }] : []),
			];
			for (const li of legendItems) {
				const itemEl = legend.createSpan({ cls: "bf-legend-item" });
				itemEl.createSpan({ cls: `bf-legend-dot is-${li.cls}` });
				itemEl.createSpan({ text: li.label });
			}
		}

		if (layout.truncatedCount > 0) {
			this.containerEl.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "truncatedBanner", { shown: layout.bars.length }),
			});
		}

		if (layout.kpis.unscheduledItems > 0) {
			this.containerEl.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "undatedBanner", { count: layout.kpis.unscheduledItems }),
			});
		}

		// Quick-edit item strip (makes editing dates/progress painless on desktop & mobile)
		const listWrap = this.containerEl.createDiv({ cls: "bf-quick-list" });
		const visibleRows = dataset.rows.slice(0, 80);
		for (const row of visibleRows) {
			const rowEl = listWrap.createDiv({ cls: "bf-quick-row" });
			const linkEl = rowEl.createEl("a", {
				cls: "bf-quick-title",
				text: row.fileName,
				href: "#",
			});
			linkEl.addEventListener("click", (evt) => {
				evt.preventDefault();
				void this.app.workspace.openLinkText(row.filePath, "", Keymap.isModEvent(evt));
			});
			linkEl.addEventListener("mouseover", (evt) => {
				this.app.workspace.trigger("hover-link", {
					event: evt,
					source: BASES_FOLIO_VIEW_TYPE,
					hoverParent: this,
					targetEl: linkEl,
					linktext: row.filePath,
				});
			});

			const datesText = [formatIsoDate(row.startDate), formatIsoDate(row.endDate)]
				.filter(Boolean)
				.join(" → ");
			rowEl.createSpan({
				cls: "bf-quick-meta",
				text: datesText || "—",
			});

			const editBtn = rowEl.createEl("button", {
				cls: "bf-quick-edit-btn",
				text: t(locale, "editScheduleButton"),
				attr: { "aria-label": t(locale, "editItemAria", { name: row.fileName }) },
			});
			editBtn.addEventListener("click", () => this.openEditScheduleModal(row));
		}
	}
}
