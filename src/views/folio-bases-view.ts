import {
	BasesView,
	Keymap,
	normalizePath,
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
import { detectCanonicalPriority, sanitizeNoteFileName } from "../gantt/schedule-validation";
import type { NoteScheduleSnapshot } from "../gantt/frontmatter-sync";
import { buildGanttLayout } from "../gantt/layout";
import { renderGanttSvgToElement } from "../gantt/svg-renderer";
import { exportReportToVault } from "../export/vault-writer";
import {
	ConfirmDeleteModal,
	CreateTaskModal,
	EditScheduleModal,
	ExportReportModal,
} from "./modals";

export interface TrackedFieldSchema {
	startKey: string;
	endKey: string;
	statusKey: string;
	progressKey: string;
}

export interface BasesFolioHost {
	getLocale: () => ResolvedLocale;
	isProUnlocked: () => boolean;
	getExportFolder: () => string;
	getDefaultExportOptions: (baseTitle: string, baseName: string, zoomScale: ZoomScale, highlightOverdue: boolean) => ReportExportOptions;
	openProModal: () => void;
	createStarterBase: () => Promise<void>;
	registerTrackedBaseNotes: (
		folderPaths: string[],
		schema: TrackedFieldSchema,
		snapshots: Array<{ filePath: string; snapshot: NoteScheduleSnapshot }>,
	) => void;
	onViewDatasetReady?: (view: BasesFolioView) => void;
}

const DEFAULT_PROP_START = "note.start";
const DEFAULT_PROP_END = "note.due";
const DEFAULT_PROP_STATUS = "note.status";
const DEFAULT_PROP_PROGRESS = "note.progress";
const DEFAULT_PROP_PRIORITY = "note.priority";
const DEFAULT_PROP_OWNER = "note.owner";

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

function parentFolderPath(filePath: string): string {
	const slashIdx = filePath.lastIndexOf("/");
	return slashIdx >= 0 ? filePath.slice(0, slashIdx) : "";
}

function yamlQuoted(value: string): string {
	return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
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

	private getTrackedSchema(): TrackedFieldSchema {
		return {
			startKey: stripPropertyPrefix(this.getConfiguredPropId("startDateProp", DEFAULT_PROP_START)),
			endKey: stripPropertyPrefix(this.getConfiguredPropId("endDateProp", DEFAULT_PROP_END)),
			statusKey: stripPropertyPrefix(this.getConfiguredPropId("statusProp", DEFAULT_PROP_STATUS)),
			progressKey: stripPropertyPrefix(this.getConfiguredPropId("progressProp", DEFAULT_PROP_PROGRESS)),
		};
	}

	private getPriorityKey(): string {
		return stripPropertyPrefix(this.getConfiguredPropId("priorityProp", DEFAULT_PROP_PRIORITY));
	}

	private getOwnerKey(): string {
		return stripPropertyPrefix(this.getConfiguredPropId("ownerProp", DEFAULT_PROP_OWNER));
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
		const priorityProp = this.getConfiguredPropId("priorityProp", DEFAULT_PROP_PRIORITY);
		const ownerProp = this.getConfiguredPropId("ownerProp", DEFAULT_PROP_OWNER);

		const rows: NormalizedRow[] = [];
		const groupNames: string[] = [];
		const seenGroups = new Set<string>();
		const folderSet = new Set<string>();
		const trackedSnapshots: Array<{ filePath: string; snapshot: NoteScheduleSnapshot }> = [];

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
			const priorityVal = entry.getValue(priorityProp);
			const ownerVal = entry.getValue(ownerProp);

			const startDate = parseFlexibleDate(startVal);
			const endDate = parseFlexibleDate(endVal);
			const statusStr = safeValueToString(statusVal);
			const progress = parseProgress(progressVal ? extractScalar(progressVal) : null);
			const priorityStr = safeValueToString(priorityVal);
			const ownerStr = safeValueToString(ownerVal);

			const folder = parentFolderPath(entry.file.path);
			if (folder) {
				folderSet.add(folder);
			}
			trackedSnapshots.push({
				filePath: entry.file.path,
				snapshot: {
					startDate: formatIsoDate(startDate),
					endDate: formatIsoDate(endDate),
					status: statusStr,
					progress,
				},
			});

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
				priority: priorityStr,
				owner: ownerStr,
				isMilestone: (startDate !== null && endDate === null) || (startDate === null && endDate !== null),
			});
		};

		for (const group of this.data.groupedData) {
			const groupKey = group.hasKey() && group.key ? safeValueToString(group.key) : "";
			for (const entry of group.entries) {
				appendEntry(entry, groupKey);
			}
		}

		this.host.registerTrackedBaseNotes(
			Array.from(folderSet),
			this.getTrackedSchema(),
			trackedSnapshots,
		);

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
			priorityProp,
			ownerProp,
		};
	}

	private resolveTargetFolder(dataset: NormalizedDataset): string {
		const counts = new Map<string, number>();
		for (const row of dataset.rows) {
			const folder = parentFolderPath(row.filePath);
			counts.set(folder, (counts.get(folder) ?? 0) + 1);
		}
		if (counts.size > 0) {
			let bestFolder = "";
			let bestCount = -1;
			for (const [folder, count] of counts.entries()) {
				if (count > bestCount) {
					bestFolder = folder;
					bestCount = count;
				}
			}
			return bestFolder;
		}
		const activeFile = this.app.workspace.getActiveFile();
		if (activeFile && activeFile.parent) {
			return activeFile.parent.path === "/" ? "" : activeFile.parent.path;
		}
		return "";
	}

	public openCreateTaskModal(): void {
		const locale = this.host.getLocale();
		const dataset = this.buildDatasetSnapshot();
		const targetFolder = this.resolveTargetFolder(dataset);
		const schema = this.getTrackedSchema();

		new CreateTaskModal(this.app, locale, async (payload) => {
			const safeBase = sanitizeNoteFileName(payload.title);
			let candidatePath = normalizePath(targetFolder ? `${targetFolder}/${safeBase}.md` : `${safeBase}.md`);
			let suffix = 2;
			while (this.app.vault.getAbstractFileByPath(candidatePath)) {
				candidatePath = normalizePath(
					targetFolder ? `${targetFolder}/${safeBase} ${suffix}.md` : `${safeBase} ${suffix}.md`,
				);
				suffix += 1;
			}

			const fmLines: string[] = [];
			if (payload.startDate) {
				fmLines.push(`${schema.startKey}: ${payload.startDate}`);
			}
			if (payload.endDate) {
				fmLines.push(`${schema.endKey}: ${payload.endDate}`);
			}
			if (payload.status) {
				fmLines.push(`${schema.statusKey}: ${yamlQuoted(payload.status)}`);
			}
			fmLines.push(`${schema.progressKey}: ${payload.progress}`);
			if (payload.priority) {
				fmLines.push(`${this.getPriorityKey()}: ${yamlQuoted(payload.priority)}`);
			}
			if (payload.owner) {
				fmLines.push(`${this.getOwnerKey()}: ${yamlQuoted(payload.owner)}`);
			}

			const content = `---\n${fmLines.join("\n")}\n---\n\n# ${payload.title}\n`;
			await this.app.vault.create(candidatePath, content);
			new Notice(t(locale, "createTaskSuccess", { name: payload.title }));
		}).open();
	}

	private openDeleteTaskModal(row: NormalizedRow): void {
		const locale = this.host.getLocale();
		const file = this.app.vault.getFileByPath(row.filePath);
		if (!(file instanceof TFile)) {
			new Notice(t(locale, "editMissingFile"));
			return;
		}

		new ConfirmDeleteModal(this.app, locale, row.fileName, async () => {
			await this.app.fileManager.trashFile(file);
			new Notice(t(locale, "deleteTaskSuccess", { name: row.fileName }));
		}).open();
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
		const schema = this.getTrackedSchema();
		const priorityKey = this.getPriorityKey();
		const ownerKey = this.getOwnerKey();

		new EditScheduleModal(
			this.app,
			locale,
			row.fileName,
			{
				startDate: formatIsoDate(row.startDate),
				endDate: formatIsoDate(row.endDate),
				status: row.status,
				progress: row.progress,
				priority: row.priority ?? "",
				owner: row.owner ?? "",
			},
			async (updated) => {
				await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
					if (updated.startDate) {
						fm[schema.startKey] = updated.startDate;
					} else {
						delete fm[schema.startKey];
					}
					if (updated.endDate) {
						fm[schema.endKey] = updated.endDate;
					} else {
						delete fm[schema.endKey];
					}
					if (updated.status) {
						fm[schema.statusKey] = updated.status;
					} else {
						delete fm[schema.statusKey];
					}
					fm[schema.progressKey] = updated.progress;
					if (updated.priority) {
						fm[priorityKey] = updated.priority;
					} else if (Object.prototype.hasOwnProperty.call(fm, priorityKey)) {
						delete fm[priorityKey];
					}
					if (updated.owner) {
						fm[ownerKey] = updated.owner;
					} else if (Object.prototype.hasOwnProperty.call(fm, ownerKey)) {
						delete fm[ownerKey];
					}
				});
				new Notice(t(locale, "editSaved", { name: row.fileName }));
			},
			() => this.openDeleteTaskModal(row),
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
			const btnRow = emptyEl.createDiv({ cls: "bf-quick-actions" });
			const newTaskBtn = btnRow.createEl("button", {
				cls: "mod-cta",
				text: `+ ${t(locale, "toolbarNewTask")}`,
				attr: { type: "button" },
			});
			newTaskBtn.addEventListener("click", () => this.openCreateTaskModal());
			const starterBtn = btnRow.createEl("button", {
				text: t(locale, "cmdCreateStarterBase"),
				attr: { type: "button" },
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
				attr: { type: "button" },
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
		const newTaskBtn = exportGroup.createEl("button", {
			cls: "bf-new-task-btn mod-cta",
			text: `+ ${t(locale, "toolbarNewTask")}`,
			attr: { type: "button" },
		});
		newTaskBtn.addEventListener("click", () => this.openCreateTaskModal());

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
				attr: { type: "button" },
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
			if (layout.bars.some((b) => b.priorityTone === "high" || b.priorityTone === "medium" || b.priorityTone === "low")) {
				legend.createSpan({
					cls: "bf-legend-sep",
					text: "|",
					attr: { "aria-hidden": "true" },
				});
				legend.createSpan({
					cls: "bf-legend-group-label",
					text: `${t(locale, "legendPriorityLabel")}:`,
				});
				const priorityLegendItems: Array<{ cls: string; label: string }> = [
					{ cls: "priority-high", label: t(locale, "priorityHigh") },
					{ cls: "priority-medium", label: t(locale, "priorityMedium") },
					{ cls: "priority-low", label: t(locale, "priorityLow") },
				];
				for (const pi of priorityLegendItems) {
					const itemEl = legend.createSpan({ cls: "bf-legend-item" });
					itemEl.createSpan({ cls: `bf-legend-dot is-${pi.cls}` });
					itemEl.createSpan({ text: pi.label });
				}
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

		// Quick-edit item strip (makes editing/deleting tasks painless on desktop & mobile)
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

			const priorityText = (row.priority ?? "").trim();
			const ownerText = (row.owner ?? "").trim();
			if (priorityText || ownerText) {
				const badgesWrap = rowEl.createDiv({ cls: "bf-quick-badges" });
				if (priorityText) {
					const detected = detectCanonicalPriority(priorityText);
					const tone =
						detected === "high" || detected === "medium" || detected === "low"
							? detected
							: "custom";
					badgesWrap.createSpan({
						cls: `bf-priority-badge is-${tone}`,
						text: priorityText,
					});
				}
				if (ownerText) {
					badgesWrap.createSpan({
						cls: "bf-owner-badge",
						text: ownerText,
					});
				}
			}

			const datesText = [formatIsoDate(row.startDate), formatIsoDate(row.endDate)]
				.filter(Boolean)
				.join(" → ");
			rowEl.createSpan({
				cls: "bf-quick-meta",
				text: datesText || "—",
			});

			const actionsWrap = rowEl.createDiv({ cls: "bf-quick-actions" });
			const editBtn = actionsWrap.createEl("button", {
				cls: "bf-quick-edit-btn",
				text: t(locale, "editScheduleButton"),
				attr: {
					type: "button",
					"aria-label": t(locale, "editItemAria", { name: row.fileName }),
				},
			});
			editBtn.addEventListener("click", () => this.openEditScheduleModal(row));

			const deleteBtn = actionsWrap.createEl("button", {
				cls: "bf-quick-delete-btn",
				text: t(locale, "deleteButton"),
				attr: {
					type: "button",
					"aria-label": t(locale, "deleteItemAria", { name: row.fileName }),
				},
			});
			deleteBtn.addEventListener("click", () => this.openDeleteTaskModal(row));
		}
	}
}
