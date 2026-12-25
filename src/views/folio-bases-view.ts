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
	type GanttBar,
	type NormalizedDataset,
	type NormalizedRow,
	type ReportExportOptions,
	type ReportTemplate,
	type ResolvedLocale,
	type ViewSubTab,
	type ZoomScale,
} from "../types";
import { t } from "../i18n";
import { classifyStatusTone, formatIsoDate, parseFlexibleDate, parseProgress } from "../gantt/date-parser";
import {
	computeCascadePlan,
	computeCriticalPath,
	parseDependsOnRaw,
	resolveDependencyGraph,
} from "../gantt/dependencies";
import { computeScheduleInsights } from "../gantt/insights";
import { buildGanttLayout } from "../gantt/layout";
import {
	canonicalStatusLabel,
	detectCanonicalPriority,
	detectCanonicalStatus,
	formatAssigneesInput,
	parseAssigneesRaw,
	sanitizeNoteFileName,
	syncProgressForStatusChange,
	type CanonicalStatusKey,
} from "../gantt/schedule-validation";
import type { NoteScheduleSnapshot } from "../gantt/frontmatter-sync";
import {
	renderInteractiveGantt,
	type InteractiveGanttHandle,
} from "../gantt/svg-renderer";
import {
	ScheduleUndoStack,
	type FrontmatterMutationRecord,
} from "../gantt/undo-stack";
import { computeWorkloadSummary } from "../gantt/workload";
import { exportReportToVault } from "../export/vault-writer";
import {
	BulkShiftModal,
	ConfirmActionModal,
	ConfirmDeleteModal,
	CreateTaskModal,
	EditScheduleModal,
	ExportReportModal,
	QuickGuideModal,
	type AvailableTaskOption,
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
	getShowWeekends: () => boolean;
	getWorkloadCapacity: () => number;
	setWorkloadCapacity: (limit: number) => Promise<void>;
	getAccentColor: () => string;
	getDefaultExportOptions: (baseTitle: string, baseName: string, zoomScale: ZoomScale, highlightOverdue: boolean) => ReportExportOptions;
	openProModal: () => void;
	openLicenseSettings: () => void;
	createStarterBase: () => Promise<void>;
	registerTrackedBaseNotes: (
		folderPaths: string[],
		schema: TrackedFieldSchema,
		snapshots: Array<{ filePath: string; snapshot: NoteScheduleSnapshot }>,
	) => void;
	runFrontmatterMutation: (file: TFile, mutate: (fm: Record<string, unknown>) => void) => Promise<void>;
	onViewDatasetReady?: (view: BasesFolioView) => void;
}

const DEFAULT_PROP_START = "note.start";
const DEFAULT_PROP_END = "note.due";
const DEFAULT_PROP_STATUS = "note.status";
const DEFAULT_PROP_PROGRESS = "note.progress";
const DEFAULT_PROP_PRIORITY = "note.priority";
const DEFAULT_PROP_OWNER = "note.owner";
const DEFAULT_PROP_DEPENDS_ON = "note.depends_on";
const DEFAULT_PROP_BASELINE_START = "note.baseline_start";
const DEFAULT_PROP_BASELINE_END = "note.baseline_due";

function extractScalar(raw: unknown): CellScalar {
	if (raw === null || raw === undefined) return null;
	if (typeof raw === "number" || typeof raw === "boolean" || typeof raw === "string") return raw;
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

function safeValueToString(value: { toString: () => string } | null): string {
	if (!value) return "";
	try {
		const text = value.toString();
		if (!text || text === "null" || text === "undefined") return "";
		return text;
	} catch {
		return "";
	}
}

function stripPropertyPrefix(propId: string): string {
	try {
		return parsePropertyId(propId as BasesPropertyId).name;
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

function formatVarianceBadge(days: number): string {
	if (days > 0) return `+${days}d`;
	if (days < 0) return `${days}d`;
	return "0d";
}

export class BasesFolioView extends BasesView implements HoverParent {
	public readonly type = BASES_FOLIO_VIEW_TYPE;
	public hoverPopover: HoverPopover | null = null;
	private containerEl: HTMLElement;
	private host: BasesFolioHost;

	private currentZoomOverride: ZoomScale | null = null;
	private activeTab: ViewSubTab = "timeline";
	private showCriticalPath = false;
	private showBaseline = false;

	private filterQuery = "";
	private filterStatus = "";
	private filterPriority = "";
	private filterOwner = "";

	private selectedWorkloadKey: { owner: string; bucketStartIso: string } | null = null;
	private undoStack = new ScheduleUndoStack(20);
	private savedScrollLeft = 0;
	private activeGanttHandle: InteractiveGanttHandle | null = null;
	private bodyContainerEl: HTMLElement | null = null;
	private latestDataset: NormalizedDataset | null = null;

	constructor(controller: QueryController, parentEl: HTMLElement, host: BasesFolioHost) {
		super(controller);
		this.host = host;
		this.containerEl = parentEl.createDiv({ cls: "bf-view-root" });
	}

	public cleanup(): void {
		if (this.activeGanttHandle) {
			this.activeGanttHandle.cleanup();
			this.activeGanttHandle = null;
		}
		this.undoStack.clear();
	}

	private getConfiguredPropId(key: string, fallback: string): BasesPropertyId {
		const configured = this.config.getAsPropertyId(key);
		if (configured) return configured;
		const available = this.allProperties ?? [];
		const matched = available.find((p) => p === fallback);
		if (matched) return matched;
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

	private getDependsOnKey(): string {
		return stripPropertyPrefix(this.getConfiguredPropId("dependsOnProp", DEFAULT_PROP_DEPENDS_ON));
	}

	private getBaselineStartKey(): string {
		return stripPropertyPrefix(this.getConfiguredPropId("baselineStartProp", DEFAULT_PROP_BASELINE_START));
	}

	private getBaselineEndKey(): string {
		return stripPropertyPrefix(this.getConfiguredPropId("baselineEndProp", DEFAULT_PROP_BASELINE_END));
	}

	private resolveZoomScale(): ZoomScale {
		if (this.currentZoomOverride) {
			if (!isProZoomScale(this.currentZoomOverride) || this.host.isProUnlocked()) {
				return this.currentZoomOverride;
			}
		}
		const rawVal = this.config.get("zoomScale");
		const raw = typeof rawVal === "string" ? rawVal : "week";
		if (raw === "day" || raw === "week" || raw === "month" || raw === "quarter" || raw === "year") {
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
		const dependsOnProp = this.getConfiguredPropId("dependsOnProp", DEFAULT_PROP_DEPENDS_ON);
		const baselineStartProp = this.getConfiguredPropId("baselineStartProp", DEFAULT_PROP_BASELINE_START);
		const baselineEndProp = this.getConfiguredPropId("baselineEndProp", DEFAULT_PROP_BASELINE_END);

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

			const startDate = parseFlexibleDate(entry.getValue(startProp));
			const endDate = parseFlexibleDate(entry.getValue(endProp));
			const statusStr = safeValueToString(entry.getValue(statusProp));
			const progressVal = entry.getValue(progressProp);
			const progress = parseProgress(progressVal ? extractScalar(progressVal) : null);
			const priorityStr = safeValueToString(entry.getValue(priorityProp));
			const assignees = parseAssigneesRaw(entry.getValue(ownerProp));
			const ownerStr = formatAssigneesInput(assignees);
			const dependsOn = parseDependsOnRaw(entry.getValue(dependsOnProp));
			const baselineStart = parseFlexibleDate(entry.getValue(baselineStartProp));
			const baselineEnd = parseFlexibleDate(entry.getValue(baselineEndProp));

			const folder = parentFolderPath(entry.file.path);
			if (folder) folderSet.add(folder);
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
				assignees,
				dependsOn,
				baselineStart,
				baselineEnd,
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
			dependsOnProp,
			baselineStartProp,
			baselineEndProp,
		};
	}

	private applyQuickFilters(dataset: NormalizedDataset): NormalizedDataset {
		const q = this.filterQuery.trim().toLowerCase();
		const hasFilter = Boolean(q || this.filterStatus || this.filterPriority || this.filterOwner);
		if (!hasFilter) {
			return dataset;
		}
		const today = new Date();
		const filteredRows = dataset.rows.filter((row) => {
			if (q) {
				const haystack = `${row.fileName} ${row.owner ?? ""} ${row.priority ?? ""} ${row.status}`.toLowerCase();
				if (!haystack.includes(q)) return false;
			}
			if (this.filterStatus) {
				const tone = classifyStatusTone(row.status, row.progress, row.endDate, today, this.resolveHighlightOverdue());
				if (tone !== this.filterStatus) return false;
			}
			if (this.filterPriority) {
				const detected = detectCanonicalPriority(row.priority ?? "");
				if (detected !== this.filterPriority) return false;
			}
			if (this.filterOwner) {
				const rowAssignees =
					row.assignees && row.assignees.length > 0
						? row.assignees
						: parseAssigneesRaw(row.owner);
				if (this.filterOwner === "__unassigned__") {
					if (rowAssignees.length > 0) return false;
				} else if (!rowAssignees.includes(this.filterOwner)) {
					return false;
				}
			}
			return true;
		});
		return { ...dataset, rows: filteredRows };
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

	private getAvailableTaskOptions(dataset: NormalizedDataset, excludePath?: string): AvailableTaskOption[] {
		return dataset.rows
			.filter((r) => r.filePath !== excludePath)
			.map((r) => ({ filePath: r.filePath, fileName: r.fileName }));
	}

	private getKnownAssignees(dataset: NormalizedDataset): string[] {
		const seen = new Map<string, string>();
		for (const row of dataset.rows) {
			const names =
				row.assignees && row.assignees.length > 0
					? row.assignees
					: parseAssigneesRaw(row.owner);
			for (const name of names) {
				const key = name.toLowerCase();
				if (!seen.has(key)) {
					seen.set(key, name);
				}
			}
		}
		return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
	}

	public openCreateTaskModal(): void {
		const locale = this.host.getLocale();
		const dataset = this.buildDatasetSnapshot();
		const targetFolder = this.resolveTargetFolder(dataset);
		const schema = this.getTrackedSchema();
		const priorityKey = this.getPriorityKey();
		const ownerKey = this.getOwnerKey();
		const dependsOnKey = this.getDependsOnKey();

		new CreateTaskModal(
			this.app,
			locale,
			async (payload) => {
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
				if (payload.startDate) fmLines.push(`${schema.startKey}: ${payload.startDate}`);
				if (payload.endDate) fmLines.push(`${schema.endKey}: ${payload.endDate}`);
				if (payload.status) fmLines.push(`${schema.statusKey}: ${yamlQuoted(payload.status)}`);
				fmLines.push(`${schema.progressKey}: ${payload.progress}`);
				if (payload.priority) fmLines.push(`${priorityKey}: ${yamlQuoted(payload.priority)}`);
				if (payload.assignees.length > 1) {
					fmLines.push(`${ownerKey}:`);
					for (const person of payload.assignees) {
						fmLines.push(`  - ${yamlQuoted(person)}`);
					}
				} else if (payload.assignees.length === 1) {
					fmLines.push(`${ownerKey}: ${yamlQuoted(payload.assignees[0] ?? "")}`);
				}
				if (payload.dependsOn.length > 0) {
					fmLines.push(`${dependsOnKey}:`);
					for (const dep of payload.dependsOn) {
						fmLines.push(`  - ${yamlQuoted(`[[${dep}]]`)}`);
					}
				}

				const content = `---\n${fmLines.join("\n")}\n---\n\n# ${payload.title}\n`;
				await this.app.vault.create(candidatePath, content);
				new Notice(t(locale, "createTaskSuccess", { name: payload.title }));
			},
			this.getAvailableTaskOptions(dataset),
			this.getKnownAssignees(dataset),
		).open();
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

	public openExportModal(presetFormat?: ExportFormat, presetTemplate?: ReportTemplate): void {
		const locale = this.host.getLocale();
		const fullDataset = this.buildDatasetSnapshot();
		const filteredDataset = this.applyQuickFilters(fullDataset);
		const scale = this.resolveZoomScale();
		const highlightOverdue = this.resolveHighlightOverdue();
		const defaults = this.host.getDefaultExportOptions(
			fullDataset.title,
			fullDataset.baseName,
			scale,
			highlightOverdue,
		);
		defaults.showCriticalPath = this.showCriticalPath;
		defaults.showBaseline = this.showBaseline;
		defaults.showDependencies = true;
		defaults.showWeekends = this.host.getShowWeekends();
		defaults.workloadCapacityThreshold = this.host.getWorkloadCapacity();
		if (presetFormat) {
			defaults.format = presetFormat;
		}
		if (presetTemplate) {
			defaults.template = presetTemplate;
		}

		new ExportReportModal(this.app, {
			locale,
			isPro: this.host.isProUnlocked(),
			initial: defaults,
			availableColumns: fullDataset.columns,
			fullDataset,
			filteredDataset,
			onRequirePro: () => this.host.openProModal(),
			onExport: async (chosenOptions, chosenDataset) => {
				try {
					const created = await exportReportToVault(
						this.app,
						this.host.getExportFolder(),
						chosenDataset,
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

	private openEditScheduleModal(row: NormalizedRow, dataset: NormalizedDataset): void {
		const locale = this.host.getLocale();
		const file = this.app.vault.getFileByPath(row.filePath);
		if (!(file instanceof TFile)) {
			new Notice(t(locale, "editMissingFile"));
			return;
		}
		const schema = this.getTrackedSchema();
		const priorityKey = this.getPriorityKey();
		const ownerKey = this.getOwnerKey();
		const dependsOnKey = this.getDependsOnKey();

		// Convert resolved dependency paths back to readable task names for pre-checking
		const rowByPath = new Map(dataset.rows.map((r) => [r.filePath, r.fileName]));
		const initialDeps = (row.dependsOn ?? []).map((d) => rowByPath.get(d) ?? d);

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
				assignees: row.assignees ?? parseAssigneesRaw(row.owner),
				dependsOn: initialDeps,
			},
			async (updated) => {
				await this.host.runFrontmatterMutation(file, (fm) => {
					if (updated.startDate) fm[schema.startKey] = updated.startDate;
					else delete fm[schema.startKey];

					if (updated.endDate) fm[schema.endKey] = updated.endDate;
					else delete fm[schema.endKey];

					if (updated.status) fm[schema.statusKey] = updated.status;
					else delete fm[schema.statusKey];

					fm[schema.progressKey] = updated.progress;

					if (updated.priority) fm[priorityKey] = updated.priority;
					else if (Object.prototype.hasOwnProperty.call(fm, priorityKey)) delete fm[priorityKey];

					if (updated.assignees.length > 1) fm[ownerKey] = updated.assignees;
					else if (updated.assignees.length === 1) fm[ownerKey] = updated.assignees[0];
					else if (Object.prototype.hasOwnProperty.call(fm, ownerKey)) delete fm[ownerKey];

					if (updated.dependsOn.length > 0) {
						fm[dependsOnKey] = updated.dependsOn.map((dep) => `[[${dep}]]`);
					} else if (Object.prototype.hasOwnProperty.call(fm, dependsOnKey)) {
						delete fm[dependsOnKey];
					}
				});
				new Notice(t(locale, "editSaved", { name: row.fileName }));
			},
			() => this.openDeleteTaskModal(row),
			this.getAvailableTaskOptions(dataset, row.filePath),
			this.getKnownAssignees(dataset),
		).open();
	}

	private async applyMutations(
		mutations: FrontmatterMutationRecord[],
		direction: "before" | "after",
	): Promise<void> {
		for (const mut of mutations) {
			const file = this.app.vault.getFileByPath(mut.filePath);
			if (!(file instanceof TFile)) continue;
			const target = direction === "before" ? mut.before : mut.after;
			await this.host.runFrontmatterMutation(file, (fm) => {
				for (const [k, v] of Object.entries(target)) {
					if (v === undefined || v === "") {
						delete fm[k];
					} else {
						fm[k] = v;
					}
				}
			});
		}
	}

	private async handleRescheduleBar(bar: GanttBar, nextStartIso: string, nextEndIso: string): Promise<void> {
		const locale = this.host.getLocale();
		const file = this.app.vault.getFileByPath(bar.filePath);
		if (!(file instanceof TFile)) {
			new Notice(t(locale, "editMissingFile"));
			return;
		}
		const schema = this.getTrackedSchema();
		const origRow = this.latestDataset?.rows.find((r) => r.filePath === bar.filePath);
		const rawBeforeStart = origRow ? (formatIsoDate(origRow.startDate) || undefined) : formatIsoDate(bar.startDate);
		const rawBeforeEnd = origRow ? (formatIsoDate(origRow.endDate) || undefined) : (bar.isMilestone ? undefined : formatIsoDate(bar.endDate));

		const mutation: FrontmatterMutationRecord = {
			filePath: bar.filePath,
			before: {
				[schema.startKey]: rawBeforeStart,
				[schema.endKey]: rawBeforeEnd,
			},
			after: bar.isMilestone
				? { [schema.startKey]: nextStartIso, [schema.endKey]: nextStartIso }
				: { [schema.startKey]: nextStartIso, [schema.endKey]: nextEndIso },
		};

		await this.applyMutations([mutation], "after");
		this.undoStack.push({
			label: `${t(locale, "undoActionReschedule")}: ${bar.label}`,
			mutations: [mutation],
		});
		new Notice(t(locale, "rescheduledNotice", { name: bar.label }));
	}

	private async handleUndo(): Promise<void> {
		const entry = this.undoStack.popUndo();
		if (!entry) return;
		await this.applyMutations(entry.mutations, "before");
		new Notice(t(this.host.getLocale(), "undoDoneNotice", { label: entry.label }));
	}

	private async handleRedo(): Promise<void> {
		const entry = this.undoStack.popRedo();
		if (!entry) return;
		await this.applyMutations(entry.mutations, "after");
		new Notice(t(this.host.getLocale(), "redoDoneNotice", { label: entry.label }));
	}

	private handleSaveBaseline(dataset: NormalizedDataset): void {
		const locale = this.host.getLocale();
		if (!this.host.isProUnlocked()) {
			this.host.openProModal();
			return;
		}
		const datedRows = dataset.rows.filter((r) => r.startDate || r.endDate);
		if (datedRows.length === 0) {
			new Notice(t(locale, "baselineNoneToSave"));
			return;
		}
		const baseStartKey = this.getBaselineStartKey();
		const baseEndKey = this.getBaselineEndKey();
		const hasExisting = datedRows.some((r) => r.baselineStart || r.baselineEnd);

		const runSave = async () => {
			const mutations: FrontmatterMutationRecord[] = [];
			for (const row of datedRows) {
				const s = formatIsoDate(row.startDate ?? row.endDate);
				const e = formatIsoDate(row.endDate ?? row.startDate);
				mutations.push({
					filePath: row.filePath,
					before: {
						[baseStartKey]: formatIsoDate(row.baselineStart ?? null) || undefined,
						[baseEndKey]: formatIsoDate(row.baselineEnd ?? null) || undefined,
					},
					after: {
						[baseStartKey]: s,
						[baseEndKey]: e,
					},
				});
			}
			await this.applyMutations(mutations, "after");
			this.undoStack.push({
				label: t(locale, "undoActionBaseline"),
				mutations,
			});
			this.showBaseline = true;
			new Notice(t(locale, "baselineSavedNotice", { count: mutations.length }));
		};

		if (hasExisting) {
			new ConfirmActionModal(this.app, {
				title: t(locale, "baselineOverwriteTitle"),
				body: t(locale, "baselineOverwriteBody", { count: datedRows.length }),
				confirmLabel: t(locale, "baselineOverwriteConfirm"),
				cancelLabel: t(locale, "exportCancel"),
				onConfirm: runSave,
			}).open();
		} else {
			void runSave();
		}
	}

	private handleCascade(dataset: NormalizedDataset): void {
		const locale = this.host.getLocale();
		if (!this.host.isProUnlocked()) {
			this.host.openProModal();
			return;
		}
		const graph = resolveDependencyGraph(dataset.rows);
		const plan = computeCascadePlan(dataset.rows, graph.edges, graph.cyclicPaths);
		if (plan.length === 0) {
			new Notice(t(locale, "cascadeNoneNotice"));
			return;
		}
		const schema = this.getTrackedSchema();
		const previewLines = plan.map(
			(s) => `${s.fileName}: ${s.oldStart} → ${s.newStart} (+${s.shiftDays}${t(locale, "daysSuffix")})`,
		);

		new ConfirmActionModal(this.app, {
			title: t(locale, "cascadeTitle"),
			body: t(locale, "cascadeBody", { count: plan.length }),
			bulletLines: previewLines,
			confirmLabel: t(locale, "cascadeConfirm"),
			cancelLabel: t(locale, "exportCancel"),
			onConfirm: async () => {
				const mutations: FrontmatterMutationRecord[] = plan.map((step) => ({
					filePath: step.filePath,
					before: {
						[schema.startKey]: step.oldStart,
						[schema.endKey]: step.oldEnd,
					},
					after: {
						[schema.startKey]: step.newStart,
						[schema.endKey]: step.newEnd,
					},
				}));
				await this.applyMutations(mutations, "after");
				this.undoStack.push({
					label: `${t(locale, "undoActionCascade")} (${plan.length})`,
					mutations,
				});
				new Notice(t(locale, "cascadeAppliedNotice", { count: plan.length }));
			},
		}).open();
	}

	private handleBulkShift(dataset: NormalizedDataset): void {
		const locale = this.host.getLocale();
		if (!this.host.isProUnlocked()) {
			this.host.openProModal();
			return;
		}
		const schema = this.getTrackedSchema();
		new BulkShiftModal(this.app, locale, dataset.rows, async (delta, _scope, steps) => {
			const mutations: FrontmatterMutationRecord[] = steps.map((step) => {
				const before: Record<string, string | number | undefined> = {};
				const after: Record<string, string | number | undefined> = {};
				if (step.newStart !== undefined) {
					before[schema.startKey] = step.oldStart;
					after[schema.startKey] = step.newStart;
				}
				if (step.newEnd !== undefined) {
					before[schema.endKey] = step.oldEnd;
					after[schema.endKey] = step.newEnd;
				}
				return { filePath: step.filePath, before, after };
			});
			await this.applyMutations(mutations, "after");
			const tag = delta > 0 ? `+${delta}` : String(delta);
			this.undoStack.push({
				label: `${t(locale, "undoActionBulkShift")} (${tag}d)`,
				mutations,
			});
			new Notice(t(locale, "bulkShiftAppliedNotice", { count: steps.length, days: tag }));
		}).open();
	}

	private async handleMoveBoardTask(row: NormalizedRow, targetStatusKey: CanonicalStatusKey): Promise<void> {
		const locale = this.host.getLocale();
		const schema = this.getTrackedSchema();
		const nextProgress = syncProgressForStatusChange(targetStatusKey, row.progress ?? 0);
		const nextStatus = canonicalStatusLabel(targetStatusKey, locale);
		const mutation: FrontmatterMutationRecord = {
			filePath: row.filePath,
			before: {
				[schema.statusKey]: row.status || undefined,
				[schema.progressKey]: row.progress ?? undefined,
			},
			after: {
				[schema.statusKey]: nextStatus,
				[schema.progressKey]: nextProgress,
			},
		};
		await this.applyMutations([mutation], "after");
		this.undoStack.push({
			label: `${t(locale, "undoActionMove")}: ${row.fileName}`,
			mutations: [mutation],
		});
		new Notice(t(locale, "boardMovedNotice", { name: row.fileName, status: nextStatus }));
	}

	public onDataUpdated(): void {
		this.render();
		this.host.onViewDatasetReady?.(this);
	}

	public refreshFromHost(): void {
		this.render();
	}

	private render(): void {
		if (this.activeGanttHandle) {
			this.savedScrollLeft = this.activeGanttHandle.getScrollLeft();
			this.activeGanttHandle.cleanup();
			this.activeGanttHandle = null;
		}

		const locale = this.host.getLocale();
		const isPro = this.host.isProUnlocked();
		const fullDataset = this.buildDatasetSnapshot();
		this.latestDataset = fullDataset;

		this.containerEl.empty();

		if (fullDataset.rows.length === 0) {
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

		const insightsForBadge = computeScheduleInsights(fullDataset, {
			capacityThreshold: this.host.getWorkloadCapacity(),
			locale,
		});
		const alertCount =
			insightsForBadge.overdueItems.length +
			insightsForBadge.conflictEdges.length +
			insightsForBadge.cycles.length;

		// Sub-view tab bar
		const tabs = this.containerEl.createDiv({ cls: "bf-tabs" });
		const tabDefs: Array<{ id: ViewSubTab; label: string; pro?: boolean; badge?: number }> = [
			{ id: "timeline", label: t(locale, "tabTimeline") },
			{ id: "board", label: t(locale, "tabBoard") },
			{ id: "workload", label: t(locale, "tabWorkload"), pro: !isPro },
			{ id: "insights", label: t(locale, "tabInsights"), pro: !isPro, badge: isPro && alertCount > 0 ? alertCount : undefined },
		];
		for (const tab of tabDefs) {
			const btn = tabs.createEl("button", {
				cls: `bf-tab-btn${this.activeTab === tab.id ? " is-active" : ""}`,
				attr: { type: "button" },
			});
			btn.appendText(tab.label);
			if (tab.pro) {
				btn.createSpan({ cls: "bf-tab-badge", text: t(locale, "proBadge") });
			} else if (tab.badge !== undefined) {
				btn.createSpan({ cls: "bf-tab-badge is-alert", text: String(tab.badge) });
			}
			btn.addEventListener("click", () => {
				this.activeTab = tab.id;
				this.renderBody();
				tabs.querySelectorAll(".bf-tab-btn").forEach((el, idx) => {
					if (tabDefs[idx]?.id === tab.id) el.addClass("is-active");
					else el.removeClass("is-active");
				});
			});
		}

		const guideBtn = tabs.createEl("button", {
			cls: "bf-tab-guide-btn",
			text: `? ${t(locale, "quickGuideButton")}`,
			attr: { type: "button", title: t(locale, "tipQuickGuide") },
		});
		guideBtn.addEventListener("click", () => {
			new QuickGuideModal(this.app, locale).open();
		});

		// Quick filter bar (persists across body re-renders so search input keeps focus!)
		const filterBar = this.containerEl.createDiv({ cls: "bf-filter-bar" });
		const searchInput = filterBar.createEl("input", {
			cls: "bf-filter-search",
			type: "search",
			value: this.filterQuery,
			attr: { placeholder: t(locale, "filterSearchPlaceholder") },
		});
		searchInput.addEventListener("input", () => {
			this.filterQuery = searchInput.value;
			this.renderBody();
		});

		const statusSel = filterBar.createEl("select", { cls: "bf-filter-select" });
		const statusOptions: Array<[string, string]> = [
			["", t(locale, "filterAllStatuses")],
			["planned", t(locale, "statusPlanned")],
			["in-progress", t(locale, "statusInProgress")],
			["blocked", t(locale, "statusBlocked")],
			["done", t(locale, "statusDone")],
			...(isPro ? ([["overdue", t(locale, "statusOverdue")]] as Array<[string, string]>) : []),
		];
		for (const [val, label] of statusOptions) {
			const opt = statusSel.createEl("option", { value: val, text: label });
			if (this.filterStatus === val) opt.selected = true;
		}
		statusSel.addEventListener("change", () => {
			this.filterStatus = statusSel.value;
			this.renderBody();
		});

		const prioSel = filterBar.createEl("select", { cls: "bf-filter-select" });
		for (const [val, label] of [
			["", t(locale, "filterAllPriorities")],
			["high", t(locale, "priorityHigh")],
			["medium", t(locale, "priorityMedium")],
			["low", t(locale, "priorityLow")],
		] as const) {
			const opt = prioSel.createEl("option", { value: val, text: label });
			if (this.filterPriority === val) opt.selected = true;
		}
		prioSel.addEventListener("change", () => {
			this.filterPriority = prioSel.value;
			this.renderBody();
		});

		const ownersSet = new Set<string>();
		let hasUnassigned = false;
		for (const r of fullDataset.rows) {
			const rowAssignees =
				r.assignees && r.assignees.length > 0
					? r.assignees
					: parseAssigneesRaw(r.owner);
			if (rowAssignees.length > 0) {
				for (const person of rowAssignees) {
					ownersSet.add(person);
				}
			} else {
				hasUnassigned = true;
			}
		}
		const ownerSel = filterBar.createEl("select", { cls: "bf-filter-select" });
		ownerSel.createEl("option", { value: "", text: t(locale, "filterAllOwners") });
		for (const ow of Array.from(ownersSet).sort()) {
			const opt = ownerSel.createEl("option", { value: ow, text: ow });
			if (this.filterOwner === ow) opt.selected = true;
		}
		if (hasUnassigned) {
			const opt = ownerSel.createEl("option", {
				value: "__unassigned__",
				text: t(locale, "workloadUnassigned"),
			});
			if (this.filterOwner === "__unassigned__") opt.selected = true;
		}
		ownerSel.addEventListener("change", () => {
			this.filterOwner = ownerSel.value;
			this.renderBody();
		});

		const resetBtn = filterBar.createEl("button", {
			cls: "bf-filter-reset",
			text: t(locale, "filterReset"),
			attr: { type: "button" },
		});
		resetBtn.addEventListener("click", () => {
			this.filterQuery = "";
			this.filterStatus = "";
			this.filterPriority = "";
			this.filterOwner = "";
			searchInput.value = "";
			statusSel.value = "";
			prioSel.value = "";
			ownerSel.value = "";
			this.renderBody();
		});

		this.bodyContainerEl = this.containerEl.createDiv({ cls: "bf-body" });
		this.renderBody();
	}

	private renderBody(): void {
		if (!this.bodyContainerEl || !this.latestDataset) return;
		if (this.activeGanttHandle) {
			this.savedScrollLeft = this.activeGanttHandle.getScrollLeft();
			this.activeGanttHandle.cleanup();
			this.activeGanttHandle = null;
		}

		const body = this.bodyContainerEl;
		body.empty();

		const locale = this.host.getLocale();
		const isPro = this.host.isProUnlocked();
		const fullDataset = this.latestDataset;
		const dataset = this.applyQuickFilters(fullDataset);

		if (dataset.rows.length === 0) {
			const empty = body.createDiv({ cls: "bf-empty-state" });
			empty.createEl("p", { text: t(locale, "filterNoMatches") });
			return;
		}

		if (this.activeTab === "board") {
			this.renderBoardTab(body, dataset, fullDataset, locale, isPro);
			return;
		}

		if (this.activeTab === "workload") {
			this.renderWorkloadTab(body, dataset, fullDataset, locale, isPro);
			return;
		}

		if (this.activeTab === "insights") {
			this.renderInsightsTab(body, dataset, fullDataset, locale, isPro);
			return;
		}

		this.renderTimelineTab(body, dataset, fullDataset, locale, isPro);
	}

	private renderProLockedCard(parent: HTMLElement, title: string, bodyText: string, locale: ResolvedLocale): void {
		const card = parent.createDiv({ cls: "bf-empty-state" });
		card.createEl("h3", { text: title });
		card.createEl("p", { text: bodyText });
		const actions = card.createDiv({ cls: "bf-modal-actions" });
		const enterBtn = actions.createEl("button", {
			text: t(locale, "proEnterKeyButton"),
			attr: { type: "button" },
		});
		enterBtn.addEventListener("click", () => this.host.openLicenseSettings());
		const btn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(locale, "proGetKeyButton"),
			attr: { type: "button" },
		});
		btn.addEventListener("click", () => this.host.openProModal());
	}

	private renderBoardTab(
		body: HTMLElement,
		dataset: NormalizedDataset,
		fullDataset: NormalizedDataset,
		locale: ResolvedLocale,
		isPro: boolean,
	): void {
		const toolbar = body.createDiv({ cls: "bf-toolbar" });
		const leftGroup = toolbar.createDiv({ cls: "bf-zoom-group" });
		const newTaskBtn = leftGroup.createEl("button", {
			cls: "bf-new-task-btn mod-cta",
			text: `+ ${t(locale, "toolbarNewTask")}`,
			attr: { type: "button" },
		});
		newTaskBtn.addEventListener("click", () => this.openCreateTaskModal());

		const rightGroup = toolbar.createDiv({ cls: "bf-planning-group" });
		const undoBtn = rightGroup.createEl("button", {
			cls: "bf-tool-btn",
			text: t(locale, "toolbarUndo"),
			attr: { type: "button", title: this.undoStack.peekUndoLabel() ?? "" },
		});
		undoBtn.disabled = !this.undoStack.canUndo();
		undoBtn.addEventListener("click", () => void this.handleUndo());

		const redoBtn = rightGroup.createEl("button", {
			cls: "bf-tool-btn",
			text: t(locale, "toolbarRedo"),
			attr: { type: "button", title: this.undoStack.peekRedoLabel() ?? "" },
		});
		redoBtn.disabled = !this.undoStack.canRedo();
		redoBtn.addEventListener("click", () => void this.handleRedo());

		const shiftBtn = rightGroup.createEl("button", {
			cls: `bf-tool-btn${!isPro ? " is-locked" : ""}`,
			text: isPro ? t(locale, "toolbarBulkShift") : `${t(locale, "toolbarBulkShift")} (${t(locale, "proBadge")})`,
			attr: { type: "button", title: t(locale, "tipBulkShift") },
		});
		shiftBtn.addEventListener("click", () => this.handleBulkShift(dataset));

		const studioBtn = rightGroup.createEl("button", {
			cls: "bf-export-btn",
			text: t(locale, "toolbarStudio"),
			attr: { type: "button", title: t(locale, "tipStudio") },
		});
		studioBtn.addEventListener("click", () => this.openExportModal());

		const graph = isPro ? resolveDependencyGraph(dataset.rows) : null;
		const criticalMap = graph ? computeCriticalPath(dataset.rows, graph.edges, graph.cyclicPaths) : null;
		const highlightOverdue = this.resolveHighlightOverdue();
		const today = new Date();

		const columns: Array<{ key: CanonicalStatusKey; label: string }> = [
			{ key: "planned", label: t(locale, "statusPlanned") },
			{ key: "in-progress", label: t(locale, "statusInProgress") },
			{ key: "blocked", label: t(locale, "statusBlocked") },
			{ key: "done", label: t(locale, "statusDone") },
		];

		const buckets = new Map<CanonicalStatusKey, NormalizedRow[]>();
		for (const col of columns) {
			buckets.set(col.key, []);
		}
		for (const row of dataset.rows) {
			const detected = detectCanonicalStatus(row.status);
			const pct = row.progress ?? 0;
			const colKey: CanonicalStatusKey =
				detected ?? (pct >= 100 ? "done" : pct > 0 ? "in-progress" : "planned");
			buckets.get(colKey)?.push(row);
		}

		const grid = body.createDiv({ cls: "bf-board-grid" });
		for (const col of columns) {
			const colRows = buckets.get(col.key) ?? [];
			const colEl = grid.createDiv({ cls: `bf-board-col is-${col.key}` });

			colEl.addEventListener("dragover", (evt) => {
				evt.preventDefault();
				colEl.addClass("is-drop-target");
			});
			colEl.addEventListener("dragleave", (evt) => {
				if (!colEl.contains(evt.relatedTarget as Node | null)) {
					colEl.removeClass("is-drop-target");
				}
			});
			colEl.addEventListener("drop", (evt) => {
				evt.preventDefault();
				colEl.removeClass("is-drop-target");
				const filePath = evt.dataTransfer?.getData("text/plain") ?? "";
				if (!filePath) return;
				const draggedRow = dataset.rows.find((r) => r.filePath === filePath);
				if (!draggedRow) return;
				const currentCol =
					detectCanonicalStatus(draggedRow.status) ??
					((draggedRow.progress ?? 0) >= 100 ? "done" : (draggedRow.progress ?? 0) > 0 ? "in-progress" : "planned");
				if (currentCol !== col.key) {
					void this.handleMoveBoardTask(draggedRow, col.key);
				}
			});

			const head = colEl.createDiv({ cls: "bf-board-col-head" });
			const titleWrap = head.createSpan({ cls: "bf-board-col-title" });
			titleWrap.createSpan({ cls: `bf-legend-dot is-${col.key}` });
			titleWrap.createSpan({ text: col.label });
			head.createSpan({ cls: "bf-board-col-count", text: String(colRows.length) });

			const cardsWrap = colEl.createDiv({ cls: "bf-board-cards" });
			if (colRows.length === 0) {
				cardsWrap.createDiv({ cls: "bf-board-empty", text: t(locale, "boardEmptyColumn") });
				continue;
			}

			for (const row of colRows) {
				const tone = classifyStatusTone(row.status, row.progress, row.endDate, today, highlightOverdue);
				const isOverdue = highlightOverdue && tone === "overdue";
				const isCritical = Boolean(criticalMap?.get(row.filePath)?.isCritical);
				const pct = col.key === "done" ? 100 : Math.max(0, Math.min(100, Math.round(row.progress ?? 0)));

				const card = cardsWrap.createDiv({
					cls: `bf-board-card${isOverdue ? " is-overdue" : ""}`,
					attr: { draggable: "true" },
				});
				card.addEventListener("dragstart", (evt) => {
					evt.dataTransfer?.setData("text/plain", row.filePath);
					if (evt.dataTransfer) {
						evt.dataTransfer.effectAllowed = "move";
					}
				});

				const top = card.createDiv({ cls: "bf-board-card-top" });
				const link = top.createEl("a", {
					cls: "bf-board-card-title",
					text: row.fileName,
					href: "#",
					attr: { title: row.fileName },
				});
				link.addEventListener("click", (evt) => {
					evt.preventDefault();
					void this.app.workspace.openLinkText(row.filePath, "", Keymap.isModEvent(evt));
				});
				link.addEventListener("mouseover", (evt) => {
					this.app.workspace.trigger("hover-link", {
						event: evt,
						source: BASES_FOLIO_VIEW_TYPE,
						hoverParent: this,
						targetEl: link,
						linktext: row.filePath,
					});
				});

				const editBtn = top.createEl("button", {
					cls: "bf-gantt-left-edit-btn",
					text: "⋯",
					attr: {
						type: "button",
						"aria-label": t(locale, "editItemAria", { name: row.fileName }),
						title: t(locale, "editScheduleButton"),
					},
				});
				editBtn.addEventListener("click", () => this.openEditScheduleModal(row, fullDataset));

				const prioText = (row.priority ?? "").trim();
				const assignees =
					row.assignees && row.assignees.length > 0
						? row.assignees
						: parseAssigneesRaw(row.owner);
				if (prioText || assignees.length > 0 || isCritical || isOverdue) {
					const badges = card.createDiv({ cls: "bf-quick-badges" });
					if (prioText) {
						const detectedPrio = detectCanonicalPriority(prioText);
						const prioTone =
							detectedPrio === "high" || detectedPrio === "medium" || detectedPrio === "low"
								? detectedPrio
								: "custom";
						const glyph =
							prioTone === "high"
								? "▲"
								: prioTone === "medium"
									? "▬"
									: prioTone === "low"
										? "▼"
										: "◆";
						badges.createSpan({ cls: `bf-priority-badge is-${prioTone}`, text: `${glyph} ${prioText}` });
					}
					for (const person of assignees) {
						badges.createSpan({ cls: "bf-owner-badge", text: person });
					}
					if (isCritical) {
						badges.createSpan({ cls: "bf-mini-pill is-critical", text: "CP" });
					}
					if (isOverdue) {
						badges.createSpan({ cls: "bf-mini-pill is-slip", text: t(locale, "statusOverdue") });
					}
				}

				const datesText = [formatIsoDate(row.startDate), formatIsoDate(row.endDate)]
					.filter(Boolean)
					.join(" → ");
				const meta = card.createDiv({ cls: "bf-board-card-meta" });
				meta.createSpan({ text: datesText || "—" });
				meta.createSpan({ text: `${pct}%` });

				const track = card.createDiv({ cls: "bf-board-progress-track" });
				const fill = track.createDiv({ cls: `bf-board-progress-fill is-${col.key}` });
				fill.setCssProps({ "--bf-pct": `${pct}%` });

				const moveSel = card.createEl("select", {
					cls: "bf-board-move-select",
					attr: { "aria-label": t(locale, "boardMoveToAria", { name: row.fileName }) },
				});
				for (const target of columns) {
					const opt = moveSel.createEl("option", { value: target.key, text: target.label });
					if (target.key === col.key) opt.selected = true;
				}
				moveSel.addEventListener("change", () => {
					const nextKey = moveSel.value as CanonicalStatusKey;
					if (nextKey !== col.key) {
						void this.handleMoveBoardTask(row, nextKey);
					}
				});
			}
		}
	}

	private renderWorkloadTab(
		body: HTMLElement,
		dataset: NormalizedDataset,
		fullDataset: NormalizedDataset,
		locale: ResolvedLocale,
		isPro: boolean,
	): void {
		const summary = computeWorkloadSummary(dataset, {
			capacityThreshold: this.host.getWorkloadCapacity(),
			locale,
		});

		if (!isPro) {
			const maxPeak = summary.owners.reduce((m, o) => Math.max(m, o.peakLoad), 0);
			const totalOver = summary.owners.reduce((s, o) => s + o.overloadedBuckets, 0);
			body.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "previewLiveBannerWorkload"),
			});
			const strip = body.createDiv({ cls: "bf-preview-metrics" });
			const addMetric = (label: string, value: number, alert = false) => {
				const m = strip.createDiv({ cls: `bf-preview-metric${alert && value > 0 ? " is-alert" : ""}` });
				m.createDiv({ cls: "bf-kpi-label", text: label });
				m.createDiv({ cls: "bf-preview-metric-val", text: String(value) });
			};
			addMetric(t(locale, "createOwnerLabel"), summary.owners.length);
			addMetric(t(locale, "workloadPeak"), maxPeak);
			addMetric(t(locale, "workloadOverloadPeriods"), totalOver, true);
			this.renderProLockedCard(
				body,
				t(locale, "proLockedWorkloadTitle"),
				t(locale, "proLockedWorkloadBody"),
				locale,
			);
			return;
		}

		const isUnlimited = summary.capacityThreshold === 0;
		body.createDiv({
			cls: "bf-hint-banner",
			text: isUnlimited
				? t(locale, "workloadCapacityUnlimitedHint")
				: t(locale, "workloadCapacityHint", { limit: summary.capacityThreshold }),
		});

		const controlsBar = body.createDiv({ cls: "bf-workload-controls" });
		const wlLegend = controlsBar.createDiv({ cls: "bf-workload-legend" });
		const legendDefs = isUnlimited
			? [{ cls: "is-light", label: t(locale, "workloadActive") }]
			: [
					{ cls: "is-light", label: t(locale, "workloadLegendLight") },
					{ cls: "is-full", label: t(locale, "workloadLegendAtLimit") },
					{ cls: "is-over", label: t(locale, "workloadLegendOver") },
				];
		for (const item of legendDefs) {
			const span = wlLegend.createSpan({ cls: "bf-legend-item" });
			span.createSpan({ cls: `bf-workload-swatch ${item.cls}` });
			span.createSpan({ text: item.label });
		}

		const limitWrap = controlsBar.createDiv({ cls: "bf-workload-limit-wrap" });
		limitWrap.createSpan({ text: `${t(locale, "workloadLimitLabel")}:` });
		const limitSel = limitWrap.createEl("select", {
			cls: "bf-filter-select",
			attr: { "aria-label": t(locale, "settingWorkloadCapName") },
		});
		const limitChoices = [1, 2, 3, 4, 5, 6, 8, 10, 0];
		const currentLimit = this.host.getWorkloadCapacity();
		if (!limitChoices.includes(currentLimit)) {
			limitChoices.unshift(currentLimit);
		}
		for (const n of limitChoices) {
			const label = n === 0 ? t(locale, "workloadCapUnlimited") : String(n);
			const opt = limitSel.createEl("option", { value: String(n), text: label });
			if (currentLimit === n) opt.selected = true;
		}
		limitSel.addEventListener("change", () => {
			void this.host.setWorkloadCapacity(Number(limitSel.value));
		});
		const wlStudioBtn = limitWrap.createEl("button", {
			cls: "bf-export-btn",
			text: t(locale, "toolbarStudio"),
			attr: { type: "button", title: t(locale, "tipStudio") },
		});
		wlStudioBtn.addEventListener("click", () => this.openExportModal("pdf", "full-roadmap"));

		if (summary.owners.length === 0 || summary.buckets.length === 0) {
			body.createDiv({ cls: "bf-empty-state", text: t(locale, "workloadEmpty") });
			return;
		}

		const wrap = body.createDiv({ cls: "bf-workload-wrap" });
		const table = wrap.createEl("table", { cls: "bf-workload-table" });
		const thead = table.createEl("thead");
		const hr = thead.createEl("tr");
		hr.createEl("th", { cls: "bf-workload-owner-col", text: t(locale, "createOwnerLabel") });
		hr.createEl("th", {
			text: t(locale, "workloadColActiveTotal"),
			attr: { title: t(locale, "workloadColOpenTotalTip") },
		});
		hr.createEl("th", { text: t(locale, "workloadPeak") });
		hr.createEl("th", { text: t(locale, "reportColStatus") });
		for (const bucket of summary.buckets) {
			const th = hr.createEl("th");
			th.createDiv({ text: bucket.label });
			th.createDiv({ cls: "bf-kpi-label", text: bucket.subLabel });
		}

		const tbody = table.createEl("tbody");
		for (const owner of summary.owners) {
			const tr = tbody.createEl("tr");
			tr.createEl("td", {
				cls: "bf-workload-owner-col",
				text: owner.owner,
			});
			tr.createEl("td", {
				text: `${owner.active} / ${owner.total}`,
				attr: {
					title: t(locale, "workloadRowBreakdownTip", {
						open: owner.active,
						done: owner.completed,
						total: owner.total,
					}),
				},
			});
			tr.createEl("td", {
				text: `${owner.peakLoad}`,
			});
			const statusTd = tr.createEl("td");
			const isOver = owner.overloadedBuckets > 0;
			statusTd.createSpan({
				cls: `bf-status-pill ${isOver ? "is-overloaded" : "is-balanced"}`,
				text: isOver ? t(locale, "workloadOverloaded") : t(locale, "workloadBalanced"),
			});
			owner.cells.forEach((cell, idx) => {
				const td = tr.createEl("td");
				const levelCls =
					cell.peakConcurrent === 0
						? "is-empty"
						: isUnlimited
							? "is-light"
							: cell.isOverloaded
								? "is-over"
								: cell.peakConcurrent >= summary.capacityThreshold
									? "is-full"
									: "is-light";
				const btn = td.createEl("button", {
					cls: `bf-workload-cell-btn ${levelCls}`,
					text: cell.peakConcurrent > 0 ? String(cell.peakConcurrent) : "—",
					attr: { type: "button" },
				});
				if (cell.tasks.length > 0) {
					const bucket = summary.buckets[idx];
					if (bucket) {
						btn.addEventListener("click", () => {
							this.selectedWorkloadKey = {
								owner: owner.owner,
								bucketStartIso: bucket.startIso,
							};
							this.renderBody();
						});
					}
				}
			});
		}

		if (this.selectedWorkloadKey) {
			const liveOwner = summary.owners.find((o) => o.owner === this.selectedWorkloadKey?.owner);
			const liveBucketIdx = summary.buckets.findIndex(
				(b) => b.startIso === this.selectedWorkloadKey?.bucketStartIso,
			);
			const liveBucket = liveBucketIdx >= 0 ? summary.buckets[liveBucketIdx] : undefined;
			const liveCell =
				liveOwner && liveBucketIdx >= 0 ? liveOwner.cells[liveBucketIdx] : undefined;

			if (!liveOwner || !liveBucket || !liveCell || liveCell.tasks.length === 0) {
				this.selectedWorkloadKey = null;
			} else {
				const periodLabel = `${liveBucket.label} (${liveBucket.startIso} → ${liveBucket.endIso})`;
				const drawer = body.createDiv({ cls: "bf-workload-drawer" });
				drawer.createEl("strong", {
					text: t(locale, "workloadCellHeading", {
						owner: liveOwner.owner,
						period: periodLabel,
						peak: liveCell.peakConcurrent,
						count: liveCell.tasks.length,
					}),
				});
				const ul = drawer.createEl("ul", { cls: "bf-insight-list" });
				for (const task of liveCell.tasks) {
					const li = ul.createEl("li", { cls: "bf-workload-drawer-row" });
					const main = li.createDiv({ cls: "bf-insight-main" });
					const link = main.createEl("a", {
						cls: "bf-insight-link",
						text: task.fileName,
						href: "#",
						attr: { title: task.fileName },
					});
					link.addEventListener("click", (evt) => {
						evt.preventDefault();
						void this.app.workspace.openLinkText(task.filePath, "", Keymap.isModEvent(evt));
					});
					main.createSpan({ cls: "bf-quick-meta", text: `${task.startIso} → ${task.endIso}` });
					const right = li.createDiv({ cls: "bf-insight-right" });
					const rowObj = fullDataset.rows.find((r) => r.filePath === task.filePath);
					if (rowObj) {
						const editBtn = right.createEl("button", {
							cls: "bf-quick-edit-btn",
							text: t(locale, "editScheduleButton"),
							attr: { type: "button" },
						});
						editBtn.addEventListener("click", () => this.openEditScheduleModal(rowObj, fullDataset));
					}
				}
			}
		}
	}

	private renderInsightsTab(
		body: HTMLElement,
		dataset: NormalizedDataset,
		fullDataset: NormalizedDataset,
		locale: ResolvedLocale,
		isPro: boolean,
	): void {
		const insights = computeScheduleInsights(dataset, {
			capacityThreshold: this.host.getWorkloadCapacity(),
			locale,
		});
		const gradeLabel =
			insights.healthGrade === "good"
				? t(locale, "insightsGradeGood")
				: insights.healthGrade === "warn"
					? t(locale, "insightsGradeWarn")
					: t(locale, "insightsGradeRisk");

		if (!isPro) {
			body.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "previewLiveBannerInsights"),
			});
			const hero = body.createDiv({ cls: "bf-insights-hero" });
			const scoreWrap = hero.createDiv({ cls: "bf-health-score-wrap" });
			scoreWrap.createDiv({
				cls: `bf-health-ring is-${insights.healthGrade}`,
				text: String(insights.healthScore),
			});
			const scoreText = scoreWrap.createDiv();
			scoreText.createEl("strong", { text: `${t(locale, "insightsHealthScore")}: ${gradeLabel}` });
			scoreText.createDiv({
				cls: "bf-quick-meta",
				text: `${t(locale, "insightsDurationLabel")}: ${insights.totalDurationDays}${t(locale, "daysSuffix")} · ${t(locale, "insightsCriticalTitle")}: ${insights.criticalChain.length}`,
			});

			const strip = body.createDiv({ cls: "bf-preview-metrics" });
			const addMetric = (label: string, value: number, alert = false) => {
				const m = strip.createDiv({ cls: `bf-preview-metric${alert && value > 0 ? " is-alert" : ""}` });
				m.createDiv({ cls: "bf-kpi-label", text: label });
				m.createDiv({ cls: "bf-preview-metric-val", text: String(value) });
			};
			addMetric(t(locale, "kpiOverdue"), insights.overdueItems.length, true);
			addMetric(t(locale, "legendConflict"), insights.conflictEdges.length, true);
			addMetric(t(locale, "insightsSlippageTitle"), insights.slippedItems.length, true);
			addMetric(t(locale, "insightsOverloadTitle"), insights.overloadedOwners.length, true);
			addMetric(t(locale, "toolbarCriticalPath"), insights.criticalChain.length, false);

			this.renderProLockedCard(
				body,
				t(locale, "proLockedInsightsTitle"),
				t(locale, "proLockedInsightsBody"),
				locale,
			);
			return;
		}

		const hero = body.createDiv({ cls: "bf-insights-hero" });
		const scoreWrap = hero.createDiv({ cls: "bf-health-score-wrap" });
		scoreWrap.createDiv({
			cls: `bf-health-ring is-${insights.healthGrade}`,
			text: String(insights.healthScore),
		});
		const scoreText = scoreWrap.createDiv();
		scoreText.createEl("strong", { text: `${t(locale, "insightsHealthScore")}: ${gradeLabel}` });
		scoreText.createDiv({
			cls: "bf-quick-meta",
			text: `${t(locale, "insightsDurationLabel")}: ${insights.totalDurationDays}${t(locale, "daysSuffix")} · ${t(locale, "insightsCriticalTitle")}: ${insights.criticalChain.length}`,
		});

		const breakdownEl = scoreText.createDiv({ cls: "bf-health-breakdown" });
		breakdownEl.createSpan({ cls: "bf-score-chip is-base", text: t(locale, "insightsScoreBase") });
		if (insights.scoreBreakdown.length === 0) {
			breakdownEl.createSpan({ cls: "bf-score-chip is-perfect", text: t(locale, "insightsScorePerfect") });
		} else {
			for (const d of insights.scoreBreakdown) {
				const key =
					d.kind === "overdue"
						? "insightsDeductOverdue"
						: d.kind === "conflicts"
							? "insightsDeductConflicts"
							: d.kind === "cycles"
								? "insightsDeductCycles"
								: d.kind === "overload"
									? "insightsDeductOverload"
									: d.kind === "slippage"
										? "insightsDeductSlippage"
										: "insightsDeductUnscheduled";
				breakdownEl.createSpan({
					cls: "bf-score-chip is-deduct",
					text: t(locale, key, { penalty: d.penalty, count: d.count }),
				});
			}
		}

		const heroActions = hero.createDiv({ cls: "bf-hero-actions" });
		if (insights.cascadeCount > 0) {
			const fixBtn = heroActions.createEl("button", {
				cls: "mod-cta",
				text: `${t(locale, "insightsFixCascade")} (${insights.cascadeCount})`,
				attr: { type: "button" },
			});
			fixBtn.addEventListener("click", () => this.handleCascade(dataset));
		}
		const insStudioBtn = heroActions.createEl("button", {
			cls: "bf-export-btn",
			text: t(locale, "toolbarStudio"),
			attr: { type: "button", title: t(locale, "tipStudio") },
		});
		insStudioBtn.addEventListener("click", () => this.openExportModal("pdf", "risk-audit"));

		const grid = body.createDiv({ cls: "bf-insights-grid" });

		const makeCard = (
			title: string,
			desc: string,
			count: number,
			isAlert: boolean,
			renderItems: (ul: HTMLUListElement) => void,
		) => {
			const card = grid.createDiv({ cls: `bf-insight-card${isAlert && count > 0 ? " is-alert" : ""}` });
			const head = card.createDiv({ cls: "bf-insight-head" });
			head.createSpan({ text: title });
			head.createSpan({ text: String(count) });
			card.createDiv({ cls: "bf-insight-desc", text: desc });
			if (count === 0) {
				card.createDiv({ cls: "bf-quick-meta", text: t(locale, "insightsAllClear") });
				return;
			}
			const ul = card.createEl("ul", { cls: "bf-insight-list" });
			renderItems(ul);
		};

		const addTaskLink = (li: HTMLLIElement, filePath: string, fileName: string, meta: string) => {
			const main = li.createDiv({ cls: "bf-insight-main" });
			const a = main.createEl("a", {
				cls: "bf-insight-link",
				text: fileName,
				href: "#",
				attr: { title: fileName },
			});
			a.addEventListener("click", (evt) => {
				evt.preventDefault();
				void this.app.workspace.openLinkText(filePath, "", Keymap.isModEvent(evt));
			});
			if (meta) {
				main.createSpan({ cls: "bf-quick-meta", text: meta });
			}
			const right = li.createDiv({ cls: "bf-insight-right" });
			const rowObj = fullDataset.rows.find((r) => r.filePath === filePath);
			if (rowObj) {
				const editBtn = right.createEl("button", {
					cls: "bf-quick-edit-btn",
					text: t(locale, "editScheduleButton"),
					attr: { type: "button" },
				});
				editBtn.addEventListener("click", () => this.openEditScheduleModal(rowObj, fullDataset));
			}
		};

		makeCard(
			t(locale, "insightsOverdueTitle"),
			t(locale, "insightsOverdueDesc"),
			insights.overdueItems.length,
			true,
			(ul) => {
				for (const item of insights.overdueItems) {
					addTaskLink(ul.createEl("li", { cls: "bf-insight-row" }), item.filePath, item.fileName, item.detail);
				}
			},
		);

		makeCard(
			t(locale, "insightsConflictsTitle"),
			t(locale, "insightsConflictsDesc"),
			insights.conflictEdges.length,
			true,
			(ul) => {
				for (const edge of insights.conflictEdges) {
					const li = ul.createEl("li", { cls: "bf-insight-row" });
					const main = li.createDiv({ cls: "bf-insight-main" });
					main.createSpan({
						cls: "bf-insight-link",
						text: `${edge.fromName} → ${edge.toName}`,
						attr: { title: `${edge.fromName} → ${edge.toName}` },
					});
					const right = li.createDiv({ cls: "bf-insight-right" });
					right.createSpan({ cls: "bf-mini-pill is-slip", text: `${edge.overlapDays}${t(locale, "daysSuffix")}` });
				}
			},
		);

		makeCard(
			t(locale, "insightsCyclesTitle"),
			t(locale, "insightsCyclesDesc"),
			insights.cycles.length,
			true,
			(ul) => {
				for (const cyc of insights.cycles) {
					ul.createEl("li", { text: cyc.join(" → ") });
				}
			},
		);

		makeCard(
			t(locale, "insightsSlippageTitle"),
			t(locale, "insightsSlippageDesc"),
			insights.slippedItems.length,
			true,
			(ul) => {
				for (const item of insights.slippedItems) {
					addTaskLink(
						ul.createEl("li", { cls: "bf-insight-row" }),
						item.filePath,
						item.fileName,
						`+${item.varianceDays}${t(locale, "daysSuffix")}`,
					);
				}
			},
		);

		makeCard(
			t(locale, "insightsCriticalTitle"),
			t(locale, "insightsCriticalDesc"),
			insights.criticalChain.length,
			false,
			(ul) => {
				for (const item of insights.criticalChain) {
					addTaskLink(ul.createEl("li", { cls: "bf-insight-row" }), item.filePath, item.fileName, item.detail);
				}
			},
		);

		makeCard(
			t(locale, "insightsOverloadTitle"),
			t(locale, "insightsOverloadDesc"),
			insights.overloadedOwners.length,
			true,
			(ul) => {
				for (const name of insights.overloadedOwners) {
					const li = ul.createEl("li", { cls: "bf-insight-row" });
					const main = li.createDiv({ cls: "bf-insight-main" });
					main.createSpan({ cls: "bf-insight-link", text: name });
					const right = li.createDiv({ cls: "bf-insight-right" });
					right.createSpan({ cls: "bf-mini-pill is-slip", text: t(locale, "workloadOverloaded") });
				}
			},
		);

		if (insights.unresolvedDeps.length > 0) {
			makeCard(
				t(locale, "insightsUnresolvedTitle"),
				t(locale, "insightsUnresolvedDesc"),
				insights.unresolvedDeps.length,
				false,
				(ul) => {
					for (const item of insights.unresolvedDeps) {
						ul.createEl("li", { text: `${item.fileName}: [[${item.ref}]]` });
					}
				},
			);
		}

		if (insights.unscheduledItems.length > 0) {
			makeCard(
				t(locale, "insightsUnscheduledTitle"),
				t(locale, "insightsUnscheduledDesc"),
				insights.unscheduledItems.length,
				false,
				(ul) => {
					for (const item of insights.unscheduledItems) {
						addTaskLink(ul.createEl("li", { cls: "bf-insight-row" }), item.filePath, item.fileName, item.detail || "—");
					}
				},
			);
		}
	}

	private renderTimelineTab(
		body: HTMLElement,
		dataset: NormalizedDataset,
		fullDataset: NormalizedDataset,
		locale: ResolvedLocale,
		isPro: boolean,
	): void {
		const zoomScale = this.resolveZoomScale();
		const highlightOverdue = this.resolveHighlightOverdue();
		const showWeekends = this.host.getShowWeekends();

		const layout = buildGanttLayout(dataset, {
			scale: zoomScale,
			locale,
			highlightOverdue,
			showWeekends,
		});
		const graph = resolveDependencyGraph(dataset.rows);
		const cascadePlan = computeCascadePlan(dataset.rows, graph.edges, graph.cyclicPaths);

		// Primary toolbar: Zoom + Today + Undo/Redo + Pro Planning controls
		const toolbar = body.createDiv({ cls: "bf-toolbar" });
		const zoomGroup = toolbar.createDiv({ cls: "bf-zoom-group" });
		zoomGroup.createSpan({ cls: "bf-toolbar-label", text: t(locale, "toolbarZoomLabel") });

		const scales: Array<{ id: ZoomScale; label: string }> = [
			{ id: "day", label: t(locale, "zoomDay") },
			{ id: "week", label: t(locale, "zoomWeek") },
			{ id: "month", label: t(locale, "zoomMonth") },
			{ id: "quarter", label: t(locale, "zoomQuarter") },
			{ id: "year", label: t(locale, "zoomYear") },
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
				this.renderBody();
			});
		}

		const planningGroup = toolbar.createDiv({ cls: "bf-planning-group" });
		const todayBtn = planningGroup.createEl("button", {
			cls: "bf-tool-btn",
			text: t(locale, "toolbarToday"),
			attr: { type: "button", title: t(locale, "tipToday") },
		});
		todayBtn.addEventListener("click", () => this.activeGanttHandle?.scrollToToday());

		const undoBtn = planningGroup.createEl("button", {
			cls: "bf-tool-btn",
			text: t(locale, "toolbarUndo"),
			attr: { type: "button", title: this.undoStack.peekUndoLabel() ?? "" },
		});
		undoBtn.disabled = !this.undoStack.canUndo();
		undoBtn.addEventListener("click", () => void this.handleUndo());

		const redoBtn = planningGroup.createEl("button", {
			cls: "bf-tool-btn",
			text: t(locale, "toolbarRedo"),
			attr: { type: "button", title: this.undoStack.peekRedoLabel() ?? "" },
		});
		redoBtn.disabled = !this.undoStack.canRedo();
		redoBtn.addEventListener("click", () => void this.handleRedo());

		const cpBtn = planningGroup.createEl("button", {
			cls: `bf-tool-btn${isPro && this.showCriticalPath ? " is-active" : ""}${!isPro ? " is-locked" : ""}`,
			text: isPro ? t(locale, "toolbarCriticalPath") : `${t(locale, "toolbarCriticalPath")} (${t(locale, "proBadge")})`,
			attr: { type: "button", title: t(locale, "tipCriticalPath") },
		});
		cpBtn.addEventListener("click", () => {
			if (!isPro) {
				this.host.openProModal();
				return;
			}
			this.showCriticalPath = !this.showCriticalPath;
			this.renderBody();
		});

		const baseBtn = planningGroup.createEl("button", {
			cls: `bf-tool-btn${isPro && this.showBaseline ? " is-active" : ""}${!isPro ? " is-locked" : ""}`,
			text: isPro ? t(locale, "toolbarBaseline") : `${t(locale, "toolbarBaseline")} (${t(locale, "proBadge")})`,
			attr: { type: "button", title: t(locale, "tipBaseline") },
		});
		baseBtn.addEventListener("click", () => {
			if (!isPro) {
				this.host.openProModal();
				return;
			}
			this.showBaseline = !this.showBaseline;
			this.renderBody();
		});

		const saveBaseBtn = planningGroup.createEl("button", {
			cls: `bf-tool-btn${!isPro ? " is-locked" : ""}`,
			text: isPro ? t(locale, "toolbarSaveBaseline") : `${t(locale, "toolbarSaveBaseline")} (${t(locale, "proBadge")})`,
			attr: { type: "button", title: t(locale, "tipSaveBaseline") },
		});
		saveBaseBtn.addEventListener("click", () => this.handleSaveBaseline(dataset));

		const shiftBtn = planningGroup.createEl("button", {
			cls: `bf-tool-btn${!isPro ? " is-locked" : ""}`,
			text: isPro ? t(locale, "toolbarBulkShift") : `${t(locale, "toolbarBulkShift")} (${t(locale, "proBadge")})`,
			attr: { type: "button", title: t(locale, "tipBulkShift") },
		});
		shiftBtn.addEventListener("click", () => this.handleBulkShift(dataset));

		if (cascadePlan.length > 0 || layout.conflictCount > 0) {
			const casBtn = planningGroup.createEl("button", {
				cls: `bf-tool-btn is-conflict${!isPro ? " is-locked" : ""}`,
				text: isPro
					? `${t(locale, "toolbarCascade")} (${cascadePlan.length})`
					: `${t(locale, "toolbarCascade")} (${t(locale, "proBadge")})`,
				attr: { type: "button", title: t(locale, "tipCascade") },
			});
			casBtn.addEventListener("click", () => this.handleCascade(dataset));
		}

		// Secondary toolbar: + New task & Exports / Report Studio
		const exportBar = body.createDiv({ cls: "bf-toolbar" });
		const createGroup = exportBar.createDiv({ cls: "bf-zoom-group" });
		const newTaskBtn = createGroup.createEl("button", {
			cls: "bf-new-task-btn mod-cta",
			text: `+ ${t(locale, "toolbarNewTask")}`,
			attr: { type: "button" },
		});
		newTaskBtn.addEventListener("click", () => this.openCreateTaskModal());

		const exportGroup = exportBar.createDiv({ cls: "bf-export-group" });
		const quickFormats: Array<{ fmt: ExportFormat; label: string }> = [
			{ fmt: "csv", label: "CSV" },
			{ fmt: "markdown", label: "MD" },
			{ fmt: "pdf", label: "PDF" },
			{ fmt: "xlsx", label: "Excel" },
			{ fmt: "html", label: "HTML" },
			{ fmt: "svg", label: "SVG" },
			{ fmt: "png", label: "PNG" },
			{ fmt: "ics", label: "ICS" },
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

		const studioBtn = exportGroup.createEl("button", {
			cls: "bf-export-btn",
			text: t(locale, "toolbarStudio"),
			attr: { type: "button", title: t(locale, "tipStudio") },
		});
		studioBtn.addEventListener("click", () => this.openExportModal());

		// KPI strip
		const kpiStrip = body.createDiv({ cls: "bf-kpi-strip" });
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

		// Gantt chart
		if (layout.bars.length === 0) {
			const nodates = body.createDiv({ cls: "bf-empty-state" });
			nodates.createEl("h3", { text: t(locale, "noDatesTitle") });
			nodates.createEl("p", { text: t(locale, "noDatesBody") });
		} else {
			const chartWrap = body.createDiv();
			this.activeGanttHandle = renderInteractiveGantt(
				chartWrap,
				layout,
				locale,
				{
					showWeekends,
					showDependencies: true,
					showCriticalPath: isPro && this.showCriticalPath,
					showBaseline: isPro && this.showBaseline,
				},
				{
					onOpenFile: (bar, evt) => {
						evt.preventDefault();
						void this.app.workspace.openLinkText(bar.filePath, "", Keymap.isModEvent(evt));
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
					onEditBar: (bar) => {
						const rowObj = fullDataset.rows.find((r) => r.filePath === bar.filePath);
						if (rowObj) this.openEditScheduleModal(rowObj, fullDataset);
					},
					onRescheduleBar: (bar, nextStartIso, nextEndIso) => {
						void this.handleRescheduleBar(bar, nextStartIso, nextEndIso);
					},
				},
			);
			if (this.savedScrollLeft > 0) {
				this.activeGanttHandle.scrollToLeft(this.savedScrollLeft);
			}

			// Legend with distinct non-colliding shapes
			const legend = body.createDiv({ cls: "bf-legend" });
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
				legend.createSpan({ cls: "bf-legend-sep", text: "|", attr: { "aria-hidden": "true" } });
				legend.createSpan({ cls: "bf-legend-group-label", text: `${t(locale, "legendPriorityLabel")}:` });
				for (const pi of [
					{ cls: "high", glyph: "▲", label: t(locale, "priorityHigh") },
					{ cls: "medium", glyph: "▬", label: t(locale, "priorityMedium") },
					{ cls: "low", glyph: "▼", label: t(locale, "priorityLow") },
				]) {
					const itemEl = legend.createSpan({ cls: "bf-legend-item" });
					itemEl.createSpan({ cls: `bf-legend-prio-icon is-${pi.cls}`, text: pi.glyph });
					itemEl.createSpan({ text: pi.label });
				}
			}
			if (isPro && this.showCriticalPath) {
				const itemEl = legend.createSpan({ cls: "bf-legend-item" });
				itemEl.createSpan({ cls: "bf-legend-outline is-critical" });
				itemEl.createSpan({ text: t(locale, "legendCritical") });
			}
			if (isPro && this.showBaseline && layout.hasAnyBaseline) {
				const itemEl = legend.createSpan({ cls: "bf-legend-item" });
				itemEl.createSpan({ cls: "bf-legend-bar is-baseline" });
				itemEl.createSpan({ text: t(locale, "legendBaseline") });
			}
			if (layout.conflictCount > 0) {
				const itemEl = legend.createSpan({ cls: "bf-legend-item" });
				itemEl.createSpan({ cls: "bf-legend-dash is-conflict" });
				itemEl.createSpan({ text: `${t(locale, "legendConflict")} (${layout.conflictCount})` });
			}
		}

		if (layout.cycles.length > 0) {
			body.createDiv({
				cls: "bf-hint-banner is-warn",
				text: `${t(locale, "insightsCyclesTitle")}: ${layout.cycles.length}`,
			});
		}

		if (layout.truncatedCount > 0) {
			body.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "truncatedBanner", { shown: layout.bars.length }),
			});
		}

		if (layout.kpis.unscheduledItems > 0) {
			body.createDiv({
				cls: "bf-hint-banner",
				text: t(locale, "undatedBanner", { count: layout.kpis.unscheduledItems }),
			});
		}

		// Quick-edit item strip
		const barByPath = new Map(layout.bars.map((b) => [b.filePath, b]));
		const listWrap = body.createDiv({ cls: "bf-quick-list" });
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

			const barMeta = barByPath.get(row.filePath);
			const priorityText = (row.priority ?? "").trim();
			const rowAssignees =
				row.assignees && row.assignees.length > 0
					? row.assignees
					: parseAssigneesRaw(row.owner);
			const showCpPill = isPro && this.showCriticalPath && Boolean(barMeta?.isCritical);
			const showVarPill = isPro && this.showBaseline && typeof barMeta?.varianceDays === "number" && barMeta.varianceDays !== 0;

			if (priorityText || rowAssignees.length > 0 || showCpPill || showVarPill) {
				const badgesWrap = rowEl.createDiv({ cls: "bf-quick-badges" });
				if (priorityText) {
					const detected = detectCanonicalPriority(priorityText);
					const tone =
						detected === "high" || detected === "medium" || detected === "low" ? detected : "custom";
					const glyph =
						tone === "high"
							? "▲"
							: tone === "medium"
								? "▬"
								: tone === "low"
									? "▼"
									: "◆";
					badgesWrap.createSpan({
						cls: `bf-priority-badge is-${tone}`,
						text: `${glyph} ${priorityText}`,
					});
				}
				for (const person of rowAssignees) {
					badgesWrap.createSpan({ cls: "bf-owner-badge", text: person });
				}
				if (showCpPill) {
					badgesWrap.createSpan({ cls: "bf-mini-pill is-critical", text: "CP" });
				}
				if (showVarPill && barMeta && typeof barMeta.varianceDays === "number") {
					badgesWrap.createSpan({
						cls: `bf-mini-pill ${barMeta.varianceDays > 0 ? "is-slip" : "is-ahead"}`,
						text: formatVarianceBadge(barMeta.varianceDays),
					});
				}
			}

			const datesText = [formatIsoDate(row.startDate), formatIsoDate(row.endDate)]
				.filter(Boolean)
				.join(" → ");
			rowEl.createSpan({ cls: "bf-quick-meta", text: datesText || "—" });

			const actionsWrap = rowEl.createDiv({ cls: "bf-quick-actions" });
			const editBtn = actionsWrap.createEl("button", {
				cls: "bf-quick-edit-btn",
				text: t(locale, "editScheduleButton"),
				attr: { type: "button", "aria-label": t(locale, "editItemAria", { name: row.fileName }) },
			});
			editBtn.addEventListener("click", () => this.openEditScheduleModal(row, fullDataset));

			const deleteBtn = actionsWrap.createEl("button", {
				cls: "bf-quick-delete-btn",
				text: t(locale, "deleteButton"),
				attr: { type: "button", "aria-label": t(locale, "deleteItemAria", { name: row.fileName }) },
			});
			deleteBtn.addEventListener("click", () => this.openDeleteTaskModal(row));
		}
	}
}
