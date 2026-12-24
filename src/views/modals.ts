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
import {
	canonicalStatusLabel,
	clampProgress,
	normalizeScheduleForSave,
	resolveInitialStatusAndProgress,
	syncProgressForStatusChange,
	syncStatusForProgressChange,
	validateDateRange,
	type ScheduleStatusSelection,
} from "../gantt/schedule-validation";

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
	progress: number | null;
}

export class EditScheduleModal extends Modal {
	private locale: ResolvedLocale;
	private itemName: string;
	private startDate: string;
	private endDate: string;
	private statusKey: ScheduleStatusSelection;
	private customStatus: string;
	private progressValue: number;
	private onSave: (updated: {
		startDate: string;
		endDate: string;
		status: string;
		progress: number;
	}) => Promise<void>;

	private endDateInput: HTMLInputElement | null = null;
	private dateErrorEl: HTMLElement | null = null;
	private saveBtn: HTMLButtonElement | null = null;
	private statusSelectEl: HTMLSelectElement | null = null;
	private progressSliderEl: HTMLInputElement | null = null;
	private progressNumberEl: HTMLInputElement | null = null;

	constructor(
		app: App,
		locale: ResolvedLocale,
		itemName: string,
		initial: EditScheduleValues,
		onSave: (updated: {
			startDate: string;
			endDate: string;
			status: string;
			progress: number;
		}) => Promise<void>,
	) {
		super(app);
		this.locale = locale;
		this.itemName = itemName;
		this.startDate = initial.startDate.trim();
		this.endDate = initial.endDate.trim();

		const resolved = resolveInitialStatusAndProgress(initial.status, initial.progress);
		this.statusKey = resolved.statusKey;
		this.customStatus = resolved.customStatus;
		this.progressValue = resolved.progress;
		this.onSave = onSave;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(`${t(this.locale, "editModalTitle")} — ${this.itemName}`);

		// Start date picker + clear button
		const startSetting = new Setting(contentEl)
			.setName(t(this.locale, "editStartDateLabel"))
			.setDesc(t(this.locale, "editStartDateDesc"));
		const startControl = startSetting.controlEl.createDiv({ cls: "bf-date-control" });
		const startInput = startControl.createEl("input", {
			cls: "bf-date-input",
			type: "date",
			value: this.startDate,
		});
		const startClearBtn = startControl.createEl("button", {
			cls: "bf-clear-btn",
			text: t(this.locale, "editClearDate"),
			attr: { type: "button" },
		});

		// End date picker + clear button
		const endSetting = new Setting(contentEl)
			.setName(t(this.locale, "editEndDateLabel"))
			.setDesc(t(this.locale, "editEndDateDesc"));
		const endControl = endSetting.controlEl.createDiv({ cls: "bf-date-control" });
		const endInput = endControl.createEl("input", {
			cls: "bf-date-input",
			type: "date",
			value: this.endDate,
		});
		this.endDateInput = endInput;
		const endClearBtn = endControl.createEl("button", {
			cls: "bf-clear-btn",
			text: t(this.locale, "editClearDate"),
			attr: { type: "button" },
		});

		// Inline validation error message for inverted/invalid dates
		this.dateErrorEl = contentEl.createDiv({
			cls: "bf-inline-error bf-hidden",
			attr: { role: "alert" },
		});

		const applyStartChange = (nextStart: string) => {
			this.startDate = nextStart.trim();
			startInput.value = this.startDate;
			this.syncDateValidation();
		};
		const applyEndChange = (nextEnd: string) => {
			this.endDate = nextEnd.trim();
			endInput.value = this.endDate;
			this.syncDateValidation();
		};

		startInput.addEventListener("input", () => applyStartChange(startInput.value));
		startInput.addEventListener("change", () => applyStartChange(startInput.value));
		startClearBtn.addEventListener("click", () => applyStartChange(""));

		endInput.addEventListener("input", () => applyEndChange(endInput.value));
		endInput.addEventListener("change", () => applyEndChange(endInput.value));
		endClearBtn.addEventListener("click", () => applyEndChange(""));

		// Status dropdown (synced with progress)
		new Setting(contentEl)
			.setName(t(this.locale, "editStatusLabel"))
			.setDesc(t(this.locale, "editStatusDesc"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("planned", canonicalStatusLabel("planned", this.locale))
					.addOption("in-progress", canonicalStatusLabel("in-progress", this.locale))
					.addOption("blocked", canonicalStatusLabel("blocked", this.locale))
					.addOption("done", canonicalStatusLabel("done", this.locale));

				if (this.statusKey === "custom" && this.customStatus) {
					dropdown.addOption("custom", this.customStatus);
				}

				dropdown.setValue(this.statusKey).onChange((val) => {
					this.statusKey = val as ScheduleStatusSelection;
					this.progressValue = syncProgressForStatusChange(this.statusKey, this.progressValue);
					this.syncProgressWidgets();
				});
				this.statusSelectEl = dropdown.selectEl;
			});

		// Progress slider + step buttons + exact numeric input (synced with status)
		const progressSetting = new Setting(contentEl)
			.setName(t(this.locale, "editProgressLabel"))
			.setDesc(t(this.locale, "editProgressDesc"));
		const progressControl = progressSetting.controlEl.createDiv({ cls: "bf-progress-control" });

		const decBtn = progressControl.createEl("button", {
			cls: "bf-progress-step-btn",
			text: "−",
			attr: {
				type: "button",
				"aria-label": t(this.locale, "editProgressDecreaseAria"),
			},
		});

		const slider = progressControl.createEl("input", {
			cls: "bf-progress-slider",
			type: "range",
			attr: {
				min: "0",
				max: "100",
				step: "5",
			},
		});
		slider.value = String(this.progressValue);
		this.progressSliderEl = slider;

		const incBtn = progressControl.createEl("button", {
			cls: "bf-progress-step-btn",
			text: "+",
			attr: {
				type: "button",
				"aria-label": t(this.locale, "editProgressIncreaseAria"),
			},
		});

		const numberInput = progressControl.createEl("input", {
			cls: "bf-progress-number",
			type: "number",
			attr: {
				min: "0",
				max: "100",
				step: "1",
				inputmode: "numeric",
			},
		});
		numberInput.value = String(this.progressValue);
		this.progressNumberEl = numberInput;

		progressControl.createSpan({ cls: "bf-progress-unit", text: "%" });

		const applyProgress = (nextRaw: number, updateNumberBox = true) => {
			const next = clampProgress(nextRaw);
			this.progressValue = next;
			this.statusKey = syncStatusForProgressChange(next, this.statusKey);
			if (this.statusSelectEl) {
				this.statusSelectEl.value = this.statusKey;
			}
			if (this.progressSliderEl) {
				this.progressSliderEl.value = String(next);
			}
			if (updateNumberBox && this.progressNumberEl) {
				this.progressNumberEl.value = String(next);
			}
		};

		decBtn.addEventListener("click", () => applyProgress(this.progressValue - 10));
		incBtn.addEventListener("click", () => applyProgress(this.progressValue + 10));
		slider.addEventListener("input", () => applyProgress(Number(slider.value)));

		numberInput.addEventListener("input", () => {
			const raw = numberInput.value.trim();
			if (raw === "") {
				return;
			}
			const parsed = Number(raw);
			if (!Number.isFinite(parsed)) {
				return;
			}
			applyProgress(parsed, false);
		});

		const finalizeNumberInput = () => {
			const raw = numberInput.value.trim();
			if (raw === "") {
				numberInput.value = String(this.progressValue);
				return;
			}
			const parsed = Number(raw);
			if (!Number.isFinite(parsed)) {
				numberInput.value = String(this.progressValue);
				return;
			}
			applyProgress(parsed, true);
		};
		numberInput.addEventListener("change", finalizeNumberInput);
		numberInput.addEventListener("blur", finalizeNumberInput);

		// Actions
		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(this.locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "editSave"),
			attr: { type: "button" },
		});
		this.saveBtn = saveBtn;
		saveBtn.addEventListener("click", () => {
			void this.handleSubmit();
		});

		this.syncDateValidation();
		this.syncProgressWidgets();
	}

	private syncDateValidation(): void {
		if (this.endDateInput) {
			if (this.startDate) {
				this.endDateInput.min = this.startDate;
			} else {
				this.endDateInput.removeAttribute("min");
			}
		}

		const result = validateDateRange(this.startDate, this.endDate);
		if (result.ok) {
			this.endDateInput?.removeClass("is-invalid");
			if (this.dateErrorEl) {
				this.dateErrorEl.addClass("bf-hidden");
				this.dateErrorEl.setText("");
			}
			if (this.saveBtn) {
				this.saveBtn.disabled = false;
			}
			return;
		}

		const msgKey = result.errorCode === "end_before_start" ? "editEndBeforeStart" : "editInvalidDate";
		this.endDateInput?.addClass("is-invalid");
		if (this.dateErrorEl) {
			this.dateErrorEl.removeClass("bf-hidden");
			this.dateErrorEl.setText(t(this.locale, msgKey));
		}
		if (this.saveBtn) {
			this.saveBtn.disabled = true;
		}
	}

	private syncProgressWidgets(): void {
		if (this.progressSliderEl) {
			this.progressSliderEl.value = String(this.progressValue);
		}
		if (this.progressNumberEl) {
			this.progressNumberEl.value = String(this.progressValue);
		}
		if (this.statusSelectEl) {
			this.statusSelectEl.value = this.statusKey;
		}
	}

	private async handleSubmit(): Promise<void> {
		const normalized = normalizeScheduleForSave({
			startDate: this.startDate,
			endDate: this.endDate,
			statusKey: this.statusKey,
			customStatus: this.customStatus,
			progress: this.progressValue,
			locale: this.locale,
		});
		if (!normalized.ok) {
			const msgKey = normalized.errorCode === "end_before_start" ? "editEndBeforeStart" : "editInvalidDate";
			new Notice(t(this.locale, msgKey));
			this.syncDateValidation();
			return;
		}
		await this.onSave(normalized.value);
		this.close();
	}

	onClose(): void {
		this.endDateInput = null;
		this.dateErrorEl = null;
		this.saveBtn = null;
		this.statusSelectEl = null;
		this.progressSliderEl = null;
		this.progressNumberEl = null;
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
