import { App, Modal, Notice, Setting } from "obsidian";
import {
	isProFormat,
	type ExportFormat,
	type PdfOrientation,
	type PdfPageSize,
	type ReportExportOptions,
	type ReportTheme,
	type ResolvedLocale,
} from "../types";
import { t } from "../i18n";
import { isIsoDateString } from "../gantt/date-parser";

export interface ProUpgradeModalCallbacks {
	onGetLicense: () => void;
	onEnterLicense: () => void;
}

export class ProUpgradeModal extends Modal {
	private locale: ResolvedLocale;
	private callbacks: ProUpgradeModalCallbacks;

	constructor(app: App, locale: ResolvedLocale, callbacks: ProUpgradeModalCallbacks) {
		super(app);
		this.locale = locale;
		this.callbacks = callbacks;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(t(this.locale, "proModalTitle"));
		contentEl.createEl("p", {
			cls: "bf-modal-lead",
			text: t(this.locale, "proModalBody"),
		});

		const list = contentEl.createEl("ul", { cls: "bf-pro-list" });
		list.createEl("li", { text: t(this.locale, "proFeaturePdf") });
		list.createEl("li", { text: t(this.locale, "proFeatureXlsx") });
		list.createEl("li", { text: t(this.locale, "proFeatureHtml") });
		list.createEl("li", { text: t(this.locale, "proFeatureSvg") });
		list.createEl("li", { text: t(this.locale, "proFeatureZoom") });

		contentEl.createEl("p", {
			cls: "bf-modal-note",
			text: t(this.locale, "proModalPriceNote"),
		});

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const enterBtn = actions.createEl("button", {
			text: t(this.locale, "proEnterKeyButton"),
		});
		enterBtn.addEventListener("click", () => {
			this.close();
			this.callbacks.onEnterLicense();
		});

		const getBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "proGetKeyButton"),
		});
		getBtn.addEventListener("click", () => {
			this.close();
			this.callbacks.onGetLicense();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface EditScheduleValues {
	startDate: string;
	endDate: string;
	status: string;
	progress: string;
}

export class EditScheduleModal extends Modal {
	private locale: ResolvedLocale;
	private itemName: string;
	private values: EditScheduleValues;
	private onSave: (updated: {
		startDate: string;
		endDate: string;
		status: string;
		progress: number | null;
	}) => Promise<void>;

	constructor(
		app: App,
		locale: ResolvedLocale,
		itemName: string,
		initial: EditScheduleValues,
		onSave: (updated: {
			startDate: string;
			endDate: string;
			status: string;
			progress: number | null;
		}) => Promise<void>,
	) {
		super(app);
		this.locale = locale;
		this.itemName = itemName;
		this.values = { ...initial };
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(`${t(this.locale, "editModalTitle")} — ${this.itemName}`);

		new Setting(contentEl)
			.setName(t(this.locale, "editStartDateLabel"))
			.setDesc(t(this.locale, "editStartDateDesc"))
			.addText((text) => {
				text.setPlaceholder("2026-12-23")
					.setValue(this.values.startDate)
					.onChange((val) => {
						this.values.startDate = val.trim();
					});
			});

		new Setting(contentEl)
			.setName(t(this.locale, "editEndDateLabel"))
			.setDesc(t(this.locale, "editEndDateDesc"))
			.addText((text) => {
				text.setPlaceholder("2026-12-30")
					.setValue(this.values.endDate)
					.onChange((val) => {
						this.values.endDate = val.trim();
					});
			});

		new Setting(contentEl)
			.setName(t(this.locale, "editStatusLabel"))
			.addText((text) => {
				text.setPlaceholder(t(this.locale, "statusInProgress"))
					.setValue(this.values.status)
					.onChange((val) => {
						this.values.status = val.trim();
					});
			});

		new Setting(contentEl)
			.setName(t(this.locale, "editProgressLabel"))
			.addText((text) => {
				text.setPlaceholder("0–100")
					.setValue(this.values.progress)
					.onChange((val) => {
						this.values.progress = val.trim();
					});
			});

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(this.locale, "exportCancel"),
		});
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "editSave"),
		});
		saveBtn.addEventListener("click", () => {
			void this.handleSubmit();
		});
	}

	private async handleSubmit(): Promise<void> {
		if (!isIsoDateString(this.values.startDate) || !isIsoDateString(this.values.endDate)) {
			new Notice(t(this.locale, "editInvalidDate"));
			return;
		}
		let parsedProgress: number | null = null;
		if (this.values.progress !== "") {
			const num = Number(this.values.progress.replace("%", ""));
			if (!Number.isFinite(num) || num < 0 || num > 100) {
				new Notice(t(this.locale, "editInvalidProgress"));
				return;
			}
			parsedProgress = Math.round(num);
		}
		await this.onSave({
			startDate: this.values.startDate,
			endDate: this.values.endDate,
			status: this.values.status,
			progress: parsedProgress,
		});
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface ExportModalConfig {
	locale: ResolvedLocale;
	isPro: boolean;
	initial: ReportExportOptions;
	onExport: (options: ReportExportOptions) => Promise<void>;
	onRequirePro: () => void;
}

export class ExportReportModal extends Modal {
	private config: ExportModalConfig;
	private options: ReportExportOptions;

	constructor(app: App, config: ExportModalConfig) {
		super(app);
		this.config = config;
		this.options = { ...config.initial };
	}

	onOpen(): void {
		this.renderForm();
	}

	private renderForm(): void {
		const { contentEl } = this;
		const { locale, isPro } = this.config;
		contentEl.empty();
		contentEl.addClass("bf-modal");
		this.setTitle(t(locale, "exportModalTitle"));

		new Setting(contentEl)
			.setName(t(locale, "exportFormatLabel"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("csv", t(locale, "exportFormatCsv"))
					.addOption("markdown", t(locale, "exportFormatMarkdown"))
					.addOption("pdf", t(locale, "exportFormatPdf"))
					.addOption("xlsx", t(locale, "exportFormatXlsx"))
					.addOption("html", t(locale, "exportFormatHtml"))
					.addOption("svg", t(locale, "exportFormatSvg"))
					.setValue(this.options.format)
					.onChange((val) => {
						this.options.format = val as ExportFormat;
						this.renderForm();
					});
			});

		new Setting(contentEl)
			.setName(t(locale, "exportTitleLabel"))
			.addText((text) => {
				text.setValue(this.options.title).onChange((val) => {
					this.options.title = val;
				});
			});

		new Setting(contentEl)
			.setName(t(locale, "exportSubtitleLabel"))
			.addText((text) => {
				text.setValue(this.options.subtitle).onChange((val) => {
					this.options.subtitle = val;
				});
			});

		if (this.options.format === "html" || this.options.format === "svg" || this.options.format === "pdf") {
			new Setting(contentEl)
				.setName(t(locale, "exportThemeLabel"))
				.addDropdown((dropdown) => {
					dropdown
						.addOption("slate", t(locale, "themeSlate"))
						.addOption("minimal", t(locale, "themeMinimal"))
						.addOption("editorial", t(locale, "themeEditorial"))
						.setValue(this.options.theme)
						.onChange((val) => {
							this.options.theme = val as ReportTheme;
						});
				});
		}

		if (this.options.format === "pdf") {
			new Setting(contentEl)
				.setName(t(locale, "exportPageSizeLabel"))
				.addDropdown((dropdown) => {
					dropdown
						.addOption("a4", t(locale, "pageA4"))
						.addOption("letter", t(locale, "pageLetter"))
						.setValue(this.options.pageSize)
						.onChange((val) => {
							this.options.pageSize = val as PdfPageSize;
						});
				});

			new Setting(contentEl)
				.setName(t(locale, "exportOrientationLabel"))
				.addDropdown((dropdown) => {
					dropdown
						.addOption("landscape", t(locale, "orientLandscape"))
						.addOption("portrait", t(locale, "orientPortrait"))
						.setValue(this.options.orientation)
						.onChange((val) => {
							this.options.orientation = val as PdfOrientation;
						});
				});
		}

		new Setting(contentEl)
			.setName(t(locale, "exportFooterLabel"))
			.addText((text) => {
				text.setValue(this.options.footer).onChange((val) => {
					this.options.footer = val;
				});
			});

		if (!isPro && (this.options.subtitle.trim() || this.options.footer.trim())) {
			contentEl.createEl("p", {
				cls: "bf-modal-note",
				text: t(locale, "exportBrandingProNote"),
			});
		}

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(locale, "exportCancel"),
		});
		cancelBtn.addEventListener("click", () => this.close());

		const submitLabel =
			!isPro && isProFormat(this.options.format)
				? `${t(locale, "proGetKeyButton")} (${t(locale, "proBadge")})`
				: t(locale, "exportSubmit");

		const submitBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: submitLabel,
		});
		submitBtn.addEventListener("click", () => {
			if (!isPro && isProFormat(this.options.format)) {
				this.close();
				this.config.onRequirePro();
				return;
			}
			const safeOptions: ReportExportOptions = isPro
				? this.options
				: {
					...this.options,
					subtitle: "",
					footer: "",
				};
			this.close();
			void this.config.onExport(safeOptions);
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
