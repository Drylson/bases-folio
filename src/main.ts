import { Notice, Plugin, type BasesAllOptions } from "obsidian";
import {
	BASES_FOLIO_VIEW_TYPE,
	DEFAULT_SETTINGS,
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
import { BasesFolioSettingTab } from "./settings/settings-tab";
import { createStarterProjectBase } from "./templates/base-templates";
import { BasesFolioView } from "./views/folio-bases-view";
import { ProUpgradeModal } from "./views/modals";

interface RegisteredViewController {
	refresh: () => void;
	openExport: () => void;
	isConnected: () => boolean;
}

export default class BasesFolioPlugin extends Plugin {
	public settings: BasesFolioSettings = { ...DEFAULT_SETTINGS };
	private verifiedLicense: LicensePayload | null = null;
	private viewControllers = new Map<symbol, RegisteredViewController>();
	private lastActiveControllerId: symbol | null = null;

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
					getDefaultExportOptions: (baseTitle, baseName, zoomScale, highlightOverdue) =>
						this.buildDefaultExportOptions(baseTitle, baseName, zoomScale, highlightOverdue),
					openProModal: () => this.openProModal(),
					createStarterBase: () => this.runCreateStarterBase(),
					onViewDatasetReady: () => {
						this.lastActiveControllerId = token;
					},
				});

				this.viewControllers.set(token, {
					refresh: () => view.refreshFromHost(),
					openExport: () => view.openExportModal(),
					isConnected: () => containerEl.isConnected,
				});
				this.lastActiveControllerId = token;

				view.register(() => {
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
						type: "dropdown",
						key: "zoomScale",
						displayName: t(locale, "viewOptZoom"),
						default: "week",
						options: {
							day: `${t(locale, "zoomDay")} (${t(locale, "proBadge")})`,
							week: t(locale, "zoomWeek"),
							month: t(locale, "zoomMonth"),
							quarter: `${t(locale, "zoomQuarter")} (${t(locale, "proBadge")})`,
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

		this.addSettingTab(new BasesFolioSettingTab(this.app, this));
	}

	onunload(): void {
		this.viewControllers.clear();
		this.lastActiveControllerId = null;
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
		};
	}

	private async runCreateStarterBase(): Promise<void> {
		const locale = this.getLocale();
		const created = await createStarterProjectBase(this.app, locale);
		new Notice(t(locale, "starterNoticeCreated", { path: created.path }));
	}
}
