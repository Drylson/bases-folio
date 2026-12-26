import { Notice, Plugin, TFile, type BasesAllOptions } from "obsidian";
import {
	BASES_FOLIO_VIEW_TYPE,
	DEFAULT_SETTINGS,
	normalizeHexColor,
	type BasesFolioSettings,
	type ReportExportOptions,
	type ResolvedLocale,
	type ZoomScale,
} from "./types";
import { resolveLocale, t } from "./i18n";
import {
	normalizeLicenseInput,
	verifyLicenseKey,
	type LicensePayload,
	type LicenseVerificationResult,
} from "./license/verifier";
import { formatIsoDate, parseFlexibleDate, parseProgress } from "./gantt/date-parser";
import {
	computeFrontmatterSyncPatch,
	isRawProgressOutOfRange,
	type NoteScheduleSnapshot,
} from "./gantt/frontmatter-sync";
import { BasesFolioSettingTab } from "./settings/settings-tab";
import { createStarterProjectBase } from "./templates/base-templates";
import { BasesFolioView, type TrackedFieldSchema } from "./views/folio-bases-view";
import { ProUpgradeModal, QuickGuideModal, QuickStartModal } from "./views/modals";

interface RegisteredViewController {
	refresh: () => void;
	openExport: () => void;
	openCreateTask: () => void;
	isConnected: () => boolean;
}

interface TrackedNoteEntry {
	schema: TrackedFieldSchema;
	snapshot: NoteScheduleSnapshot;
}

export default class BasesFolioPlugin extends Plugin {
	public settings: BasesFolioSettings = { ...DEFAULT_SETTINGS };
	private verifiedLicense: LicensePayload | null = null;
	private viewControllers = new Map<symbol, RegisteredViewController>();
	private lastActiveControllerId: symbol | null = null;
	private trackedNotes = new Map<string, TrackedNoteEntry>();
	private trackedFolders = new Map<string, TrackedFieldSchema>();
	private reconcilingPaths = new Set<string>();

	async onload(): Promise<void> {
		await this.loadSettings();

		if (this.settings.licenseKey) {
			const res = await verifyLicenseKey(this.settings.licenseKey);
			this.verifiedLicense = res.valid && res.payload ? res.payload : null;
		}

		const registered = this.registerBasesView(BASES_FOLIO_VIEW_TYPE, {
			name: t(this.getLocale(), "viewName"),
			icon: "lucide-gantt-chart",
			factory: (controller, containerEl) => {
				const token = Symbol("bf-view");
				const view = new BasesFolioView(controller, containerEl, {
					getLocale: () => this.getLocale(),
					isProUnlocked: () => this.isProUnlocked(),
					getExportFolder: () => this.settings.exportFolder,
					getShowWeekends: () => this.settings.showWeekends,
					getWorkloadCapacity: () => this.settings.workloadCapacityThreshold,
					setWorkloadCapacity: (limit) => this.setWorkloadCapacity(limit),
					getAccentColor: () => this.settings.brandAccentColor,
					getDefaultExportOptions: (baseTitle, baseName, zoomScale, highlightOverdue) =>
						this.buildDefaultExportOptions(baseTitle, baseName, zoomScale, highlightOverdue),
					openProModal: () => this.openProModal(),
					openLicenseSettings: () => this.openLicenseSettings(),
					createStarterBase: () => this.runCreateStarterBase(),
					registerTrackedBaseNotes: (folderPaths, schema, snapshots) =>
						this.registerTrackedBaseNotes(folderPaths, schema, snapshots),
					runFrontmatterMutation: (file, mutate) => this.runFrontmatterMutation(file, mutate),
					onViewDatasetReady: () => {
						this.lastActiveControllerId = token;
					},
				});

				this.viewControllers.set(token, {
					refresh: () => view.refreshFromHost(),
					openExport: () => view.openExportModal(),
					openCreateTask: () => view.openCreateTaskModal(),
					isConnected: () => containerEl.isConnected,
				});
				this.lastActiveControllerId = token;

				view.register(() => {
					view.cleanup();
					this.viewControllers.delete(token);
					if (this.lastActiveControllerId === token) {
						this.lastActiveControllerId = null;
					}
				});

				return view;
			},
			options: (): BasesAllOptions[] => {
				const locale = this.getLocale();
				return [
					{
						type: "property",
						key: "startDateProp",
						displayName: t(locale, "viewOptStartDate"),
						default: "note.start",
					},
					{
						type: "property",
						key: "endDateProp",
						displayName: t(locale, "viewOptEndDate"),
						default: "note.due",
					},
					{
						type: "property",
						key: "statusProp",
						displayName: t(locale, "viewOptStatus"),
						default: "note.status",
					},
					{
						type: "property",
						key: "progressProp",
						displayName: t(locale, "viewOptProgress"),
						default: "note.progress",
					},
					{
						type: "property",
						key: "priorityProp",
						displayName: t(locale, "viewOptPriority"),
						default: "note.priority",
					},
					{
						type: "property",
						key: "ownerProp",
						displayName: t(locale, "viewOptOwner"),
						default: "note.owner",
					},
					{
						type: "property",
						key: "dependsOnProp",
						displayName: t(locale, "viewOptDependsOn"),
						default: "note.depends_on",
					},
					{
						type: "property",
						key: "baselineStartProp",
						displayName: t(locale, "viewOptBaselineStart"),
						default: "note.baseline_start",
					},
					{
						type: "property",
						key: "baselineEndProp",
						displayName: t(locale, "viewOptBaselineEnd"),
						default: "note.baseline_due",
					},
					{
						type: "dropdown",
						key: "zoomScale",
						displayName: t(locale, "viewOptZoom"),
						default: "week",
						options: {
							day: `${t(locale, "zoomDay")} (${t(locale, "proBadge")})`,
							week: t(locale, "zoomWeek"),
							month: t(locale, "zoomMonth"),
							quarter: `${t(locale, "zoomQuarter")} (${t(locale, "proBadge")})`,
							year: `${t(locale, "zoomYear")} (${t(locale, "proBadge")})`,
						},
					},
					{
						type: "toggle",
						key: "highlightOverdue",
						displayName: `${t(locale, "viewOptHighlightOverdue")} (${t(locale, "proBadge")})`,
						default: true,
					},
				];
			},
		});

		if (!registered) {
			console.debug("Bases Folio: core Bases plugin is disabled in this vault.");
		}

		this.registerHoverLinkSource(BASES_FOLIO_VIEW_TYPE, {
			display: t(this.getLocale(), "viewName"),
			defaultMod: true,
		});

		this.registerEvent(
			this.app.metadataCache.on("changed", (file, _data, cache) => {
				if (!this.settings.autoSyncScheduleFields) {
					return;
				}
				if (!(file instanceof TFile) || file.extension !== "md") {
					return;
				}
				void this.reconcileNoteFrontmatter(file, cache?.frontmatter);
			}),
		);

		this.registerEvent(
			this.app.vault.on("delete", (file) => {
				this.trackedNotes.delete(file.path);
				this.reconcilingPaths.delete(file.path);
			}),
		);

		this.registerEvent(
			this.app.vault.on("rename", (file, oldPath) => {
				const existing = this.trackedNotes.get(oldPath);
				if (existing) {
					this.trackedNotes.delete(oldPath);
					this.trackedNotes.set(file.path, existing);
				}
				if (this.reconcilingPaths.has(oldPath)) {
					this.reconcilingPaths.delete(oldPath);
				}
			}),
		);

		this.addCommand({
			id: "export-active-base",
			name: t(this.getLocale(), "cmdExportActiveBase"),
			callback: () => {
				const ctrl = this.findActiveViewController();
				if (!ctrl) {
					new Notice(t(this.getLocale(), "toolbarNoActiveBase"));
					return;
				}
				ctrl.openExport();
			},
		});

		this.addCommand({
			id: "create-new-task",
			name: t(this.getLocale(), "cmdCreateNewTask"),
			callback: () => {
				const ctrl = this.findActiveViewController();
				if (!ctrl) {
					new Notice(t(this.getLocale(), "toolbarNoActiveBase"));
					return;
				}
				ctrl.openCreateTask();
			},
		});

		this.addCommand({
			id: "create-starter-base",
			name: t(this.getLocale(), "cmdCreateStarterBase"),
			callback: () => {
				void this.runCreateStarterBase();
			},
		});

		this.addCommand({
			id: "manage-license",
			name: t(this.getLocale(), "cmdManageLicense"),
			callback: () => {
				this.openLicenseSettings();
			},
		});

		this.addRibbonIcon(
			"lucide-gantt-chart",
			t(this.getLocale(), "ribbonTooltip"),
			() => {
				this.openQuickStartModal();
			},
		);

		this.addSettingTab(new BasesFolioSettingTab(this.app, this));
	}

	onunload(): void {
		this.viewControllers.clear();
		this.trackedNotes.clear();
		this.trackedFolders.clear();
		this.reconcilingPaths.clear();
		this.lastActiveControllerId = null;
	}

	private async runFrontmatterMutation(
		file: TFile,
		mutate: (fm: Record<string, unknown>) => void,
	): Promise<void> {
		this.reconcilingPaths.add(file.path);
		try {
			await this.app.fileManager.processFrontMatter(file, mutate);
		} finally {
			this.reconcilingPaths.delete(file.path);
		}
	}

	private registerTrackedBaseNotes(
		folderPaths: string[],
		schema: TrackedFieldSchema,
		snapshots: Array<{ filePath: string; snapshot: NoteScheduleSnapshot }>,
	): void {
		for (const folder of folderPaths) {
			if (folder) {
				this.trackedFolders.set(folder, schema);
			}
		}
		for (const item of snapshots) {
			if (this.reconcilingPaths.has(item.filePath)) {
				continue;
			}
			this.trackedNotes.set(item.filePath, {
				schema,
				snapshot: item.snapshot,
			});
		}
	}

	private findTrackedSchemaForFile(file: TFile): TrackedFieldSchema | null {
		const exact = this.trackedNotes.get(file.path);
		if (exact) {
			return exact.schema;
		}
		const slashIdx = file.path.lastIndexOf("/");
		const folder = slashIdx >= 0 ? file.path.slice(0, slashIdx) : "";
		if (!folder) {
			return null;
		}
		return this.trackedFolders.get(folder) ?? null;
	}

	private async reconcileNoteFrontmatter(
		file: TFile,
		frontmatter: Record<string, unknown> | undefined,
	): Promise<void> {
		if (!frontmatter || this.reconcilingPaths.has(file.path)) {
			return;
		}
		const schema = this.findTrackedSchemaForFile(file);
		if (!schema) {
			return;
		}

		const hasAnyField =
			Object.prototype.hasOwnProperty.call(frontmatter, schema.startKey) ||
			Object.prototype.hasOwnProperty.call(frontmatter, schema.endKey) ||
			Object.prototype.hasOwnProperty.call(frontmatter, schema.statusKey) ||
			Object.prototype.hasOwnProperty.call(frontmatter, schema.progressKey);
		if (!hasAnyField) {
			return;
		}

		const current: NoteScheduleSnapshot = {
			startDate: formatIsoDate(parseFlexibleDate(frontmatter[schema.startKey])),
			endDate: formatIsoDate(parseFlexibleDate(frontmatter[schema.endKey])),
			status: typeof frontmatter[schema.statusKey] === "string"
				? (frontmatter[schema.statusKey] as string).trim()
				: "",
			progress: parseProgress(frontmatter[schema.progressKey]),
		};

		const prevEntry = this.trackedNotes.get(file.path) ?? null;
		const result = computeFrontmatterSyncPatch(
			prevEntry ? prevEntry.snapshot : null,
			current,
			this.getLocale(),
			{ rawProgressOutOfRange: isRawProgressOutOfRange(frontmatter[schema.progressKey]) },
		);

		this.trackedNotes.set(file.path, {
			schema,
			snapshot: result.nextSnapshot,
		});

		if (!result.hasChanges) {
			return;
		}

		await this.runFrontmatterMutation(file, (fm) => {
			if (result.patch.startDate !== undefined) {
				fm[schema.startKey] = result.patch.startDate;
			}
			if (result.patch.endDate !== undefined) {
				fm[schema.endKey] = result.patch.endDate;
			}
			if (result.patch.status !== undefined) {
				fm[schema.statusKey] = result.patch.status;
			}
			if (result.patch.progress !== undefined) {
				fm[schema.progressKey] = result.patch.progress;
			}
		});
		if (result.dateAdjusted) {
			new Notice(t(this.getLocale(), "editDateAdjustedNotice"));
		}
	}

	public getLocale(): ResolvedLocale {
		return resolveLocale(this.settings.language);
	}

	public isProUnlocked(): boolean {
		return this.verifiedLicense !== null;
	}

	public getLicensePayload(): LicensePayload | null {
		return this.verifiedLicense;
	}

	public async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<BasesFolioSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...(loaded ?? {}) };
		if (/^https:\/\/(?:www\.)?patreon\.com\/basesfolio(?:\/shop)?\/?$/i.test(this.settings.checkoutUrl.trim())) {
			this.settings.checkoutUrl = DEFAULT_SETTINGS.checkoutUrl;
			await this.saveSettings();
		}
	}

	public async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	public async activateLicenseKey(rawKey: string): Promise<LicenseVerificationResult> {
		const normalized = normalizeLicenseInput(rawKey);
		const result = await verifyLicenseKey(normalized);
		if (result.valid && result.payload) {
			this.settings.licenseKey = normalized;
			this.verifiedLicense = result.payload;
			await this.saveSettings();
			this.refreshActiveViews();
		}
		return result;
	}

	public async clearLicenseKey(): Promise<void> {
		this.settings.licenseKey = "";
		this.verifiedLicense = null;
		await this.saveSettings();
		this.refreshActiveViews();
	}

	public async setWorkloadCapacity(limit: number): Promise<void> {
		const next = Number.isFinite(limit) ? Math.max(0, Math.min(20, Math.round(limit))) : 2;
		this.settings.workloadCapacityThreshold = next;
		await this.saveSettings();
		this.refreshActiveViews();
	}

	public refreshActiveViews(): void {
		for (const ctrl of this.viewControllers.values()) {
			if (ctrl.isConnected()) {
				ctrl.refresh();
			}
		}
	}

	public openProModal(): void {
		new ProUpgradeModal(this.app, this.getLocale(), {
			onGetLicense: () => this.openCheckoutPage(),
			onEnterLicense: () => this.openLicenseSettings(),
		}).open();
	}

	public openCheckoutPage(): void {
		const url = this.settings.checkoutUrl.trim();
		if (url.startsWith("https://")) {
			activeWindow.open(url, "_blank", "noopener");
		}
	}

	public openLicenseSettings(): void {
		const settingManager = (
			this.app as unknown as {
				setting?: { open: () => void; openTabById: (id: string) => void };
			}
		).setting;
		if (settingManager) {
			settingManager.open();
			settingManager.openTabById(this.manifest.id);
		}
	}

	private findActiveViewController(): RegisteredViewController | null {
		if (this.lastActiveControllerId) {
			const preferred = this.viewControllers.get(this.lastActiveControllerId);
			if (preferred && preferred.isConnected()) {
				return preferred;
			}
		}
		for (const ctrl of this.viewControllers.values()) {
			if (ctrl.isConnected()) {
				return ctrl;
			}
		}
		return null;
	}

	private buildDefaultExportOptions(
		baseTitle: string,
		baseName: string,
		zoomScale: ZoomScale,
		highlightOverdue: boolean,
	): ReportExportOptions {
		const isPro = this.isProUnlocked();
		return {
			format: "csv",
			title: (isPro && this.settings.brandTitle.trim()) || baseTitle || baseName,
			subtitle: isPro ? this.settings.brandSubtitle : "",
			footer: isPro ? this.settings.brandFooter : "",
			theme: this.settings.defaultReportTheme,
			pageSize: this.settings.defaultPdfPageSize,
			orientation: this.settings.defaultPdfOrientation,
			zoomScale,
			highlightOverdue,
			csvIncludeBom: this.settings.csvIncludeBom,
			csvSanitizeFormulas: this.settings.csvSanitizeFormulas,
			locale: this.getLocale(),
			template: "executive",
			accentColor: isPro ? normalizeHexColor(this.settings.brandAccentColor, "#4f46e5") : undefined,
			brandLogoPath: isPro ? this.settings.brandLogoPath : "",
			showWeekends: this.settings.showWeekends,
			showDependencies: true,
			workloadCapacityThreshold: this.settings.workloadCapacityThreshold,
		};
	}

	public openQuickStartModal(): void {
		new QuickStartModal(this.app, this.getLocale(), {
			onCreateStarterBase: () => this.runCreateStarterBase(),
			onOpenGuide: () => this.openQuickGuideModal(),
			onOpenSettings: () => this.openLicenseSettings(),
		}).open();
	}

	public openQuickGuideModal(): void {
		new QuickGuideModal(this.app, this.getLocale()).open();
	}

	public async runCreateStarterBase(): Promise<void> {
		const locale = this.getLocale();
		const created = await createStarterProjectBase(this.app, locale);
		new Notice(t(locale, "starterNoticeCreated", { path: created.path }));
	}
}
