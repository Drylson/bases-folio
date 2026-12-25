import {
	App,
	Notice,
	PluginSettingTab,
	requireApiVersion,
	Setting,
	type SettingDefinitionItem,
} from "obsidian";
import type BasesFolioPlugin from "../main";
import { t, type MessageKey } from "../i18n";
import {
	normalizeHexColor,
	type PdfOrientation,
	type PdfPageSize,
	type PluginLanguage,
	type ReportTheme,
} from "../types";
import type { LicenseErrorCode } from "../license/verifier";

function mapLicenseErrorKey(code?: LicenseErrorCode): MessageKey {
	switch (code) {
		case "empty":
			return "licenseErrEmpty";
		case "invalid_format":
			return "licenseErrInvalidFormat";
		case "invalid_payload":
			return "licenseErrInvalidPayload";
		case "wrong_product":
			return "licenseErrWrongProduct";
		case "crypto_unavailable":
			return "licenseErrCryptoUnavailable";
		default:
			return "licenseErrInvalidSignature";
	}
}

export class BasesFolioSettingTab extends PluginSettingTab {
	private plugin: BasesFolioPlugin;

	constructor(app: App, plugin: BasesFolioPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	override getControlValue(key: string): unknown {
		const settings = this.plugin.settings;
		switch (key) {
			case "language":
				return settings.language;
			case "exportFolder":
				return settings.exportFolder;
			case "autoSyncScheduleFields":
				return settings.autoSyncScheduleFields;
			case "showWeekends":
				return settings.showWeekends;
			case "workloadCapacityThreshold":
				return String(settings.workloadCapacityThreshold);
			case "defaultReportTheme":
				return settings.defaultReportTheme;
			case "defaultPdfPageSize":
				return settings.defaultPdfPageSize;
			case "defaultPdfOrientation":
				return settings.defaultPdfOrientation;
			case "brandTitle":
				return settings.brandTitle;
			case "brandSubtitle":
				return settings.brandSubtitle;
			case "brandFooter":
				return settings.brandFooter;
			case "brandLogoPath":
				return settings.brandLogoPath;
			case "brandAccentColor":
				return settings.brandAccentColor;
			case "csvIncludeBom":
				return settings.csvIncludeBom;
			case "csvSanitizeFormulas":
				return settings.csvSanitizeFormulas;
			default:
				return undefined;
		}
	}

	private refreshSettingsTab(): void {
		if (requireApiVersion("1.13.0")) {
			this.update();
		} else {
			this.renderLegacySettings();
		}
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		const settings = this.plugin.settings;
		switch (key) {
			case "language":
				settings.language = (typeof value === "string" ? value : "auto") as PluginLanguage;
				await this.plugin.saveSettings();
				this.plugin.refreshActiveViews();
				this.refreshSettingsTab();
				return;
			case "exportFolder":
				settings.exportFolder = (typeof value === "string" ? value.trim() : "") || "Exports/Bases Folio";
				await this.plugin.saveSettings();
				return;
			case "autoSyncScheduleFields":
				settings.autoSyncScheduleFields = Boolean(value);
				await this.plugin.saveSettings();
				return;
			case "showWeekends":
				settings.showWeekends = Boolean(value);
				await this.plugin.saveSettings();
				this.plugin.refreshActiveViews();
				return;
			case "workloadCapacityThreshold": {
				const parsed = Number(value);
				settings.workloadCapacityThreshold = Number.isFinite(parsed)
					? Math.max(0, Math.min(20, Math.round(parsed)))
					: 2;
				await this.plugin.saveSettings();
				this.plugin.refreshActiveViews();
				return;
			}
			case "defaultReportTheme":
				settings.defaultReportTheme = (typeof value === "string" ? value : "slate") as ReportTheme;
				await this.plugin.saveSettings();
				return;
			case "defaultPdfPageSize":
				settings.defaultPdfPageSize = (typeof value === "string" ? value : "a4") as PdfPageSize;
				await this.plugin.saveSettings();
				return;
			case "defaultPdfOrientation":
				settings.defaultPdfOrientation = (typeof value === "string" ? value : "landscape") as PdfOrientation;
				await this.plugin.saveSettings();
				return;
			case "brandTitle":
				settings.brandTitle = typeof value === "string" ? value : "";
				await this.plugin.saveSettings();
				return;
			case "brandSubtitle":
				settings.brandSubtitle = typeof value === "string" ? value : "";
				await this.plugin.saveSettings();
				return;
			case "brandFooter":
				settings.brandFooter = typeof value === "string" ? value : "";
				await this.plugin.saveSettings();
				return;
			case "brandLogoPath":
				settings.brandLogoPath = typeof value === "string" ? value.trim() : "";
				await this.plugin.saveSettings();
				return;
			case "brandAccentColor":
				settings.brandAccentColor = normalizeHexColor(
					typeof value === "string" ? value : "#4f46e5",
					"#4f46e5",
				);
				await this.plugin.saveSettings();
				return;
			case "csvIncludeBom":
				settings.csvIncludeBom = Boolean(value);
				await this.plugin.saveSettings();
				return;
			case "csvSanitizeFormulas":
				settings.csvSanitizeFormulas = Boolean(value);
				await this.plugin.saveSettings();
				return;
			default:
				return;
		}
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		const locale = this.plugin.getLocale();
		const licenseStatus = this.plugin.getLicensePayload();

		return [
			{
				id: "createStarterBase",
				name: t(locale, "settingQuickStartName"),
				desc: t(locale, "settingQuickStartDesc"),
				render: (setting) => {
					setting.addButton((btn) => {
						btn.setCta()
							.setButtonText(t(locale, "settingQuickStartBtn"))
							.onClick(async () => {
								await this.plugin.runCreateStarterBase();
							});
					});
				},
			},
			{
				name: t(locale, "settingLanguageName"),
				desc: t(locale, "settingLanguageDesc"),
				control: {
					type: "dropdown",
					key: "language",
					options: {
						auto: t(locale, "settingLanguageAuto"),
						en: t(locale, "settingLanguageEn"),
						es: t(locale, "settingLanguageEs"),
					},
				},
			},
			{
				name: t(locale, "settingExportFolderName"),
				desc: t(locale, "settingExportFolderDesc"),
				control: {
					type: "text",
					key: "exportFolder",
					placeholder: "Exports/Bases Folio",
				},
			},
			{
				name: t(locale, "settingAutoSyncName"),
				desc: t(locale, "settingAutoSyncDesc"),
				control: {
					type: "toggle",
					key: "autoSyncScheduleFields",
				},
			},
			{
				name: t(locale, "settingShowWeekendsName"),
				desc: t(locale, "settingShowWeekendsDesc"),
				control: {
					type: "toggle",
					key: "showWeekends",
				},
			},
			{
				name: t(locale, "settingWorkloadCapName"),
				desc: t(locale, "settingWorkloadCapDesc"),
				control: {
					type: "dropdown",
					key: "workloadCapacityThreshold",
					options: {
						"1": "1",
						"2": "2",
						"3": "3",
						"4": "4",
						"5": "5",
						"6": "6",
						"8": "8",
						"10": "10",
						"0": t(locale, "workloadCapUnlimited"),
					},
				},
			},
			{
				type: "group",
				id: "license",
				heading: t(locale, "sectionLicense"),
				items: [
					{
						id: "licenseStatus",
						name: t(locale, "settingLicenseStatusName"),
						desc: licenseStatus
							? t(locale, "settingLicenseStatusPro", { id: licenseStatus.i })
							: t(locale, "settingLicenseStatusFree"),
						render: (setting) => {
							if (this.plugin.getLicensePayload()) {
								setting.addButton((btn) => {
									btn.setButtonText(t(locale, "settingLicenseRemove")).onClick(async () => {
										await this.plugin.clearLicenseKey();
										new Notice(t(locale, "licenseNoticeRemoved"));
										this.refreshSettingsTab();
									});
								});
							} else {
								setting.addButton((btn) => {
									btn.setCta()
										.setButtonText(t(locale, "settingLicenseGetButton"))
										.onClick(() => {
											this.plugin.openCheckoutPage();
										});
								});
							}
						},
					},
					{
						id: "licenseKey",
						name: t(locale, "settingLicenseKeyName"),
						desc: t(locale, "settingLicenseKeyDesc"),
						render: (setting) => {
							let keyInputValue = this.plugin.settings.licenseKey;
							setting
								.addText((text) => {
									text.setPlaceholder(t(locale, "settingLicenseKeyPlaceholder"))
										.setValue(this.plugin.settings.licenseKey)
										.onChange((val) => {
											keyInputValue = val;
										});
								})
								.addButton((btn) => {
									btn.setCta()
										.setButtonText(t(locale, "settingLicenseActivate"))
										.onClick(async () => {
											const result = await this.plugin.activateLicenseKey(keyInputValue);
											if (result.valid && result.payload) {
												new Notice(
													t(locale, "licenseNoticeActivated", { id: result.payload.i }),
												);
												this.refreshSettingsTab();
											} else {
												new Notice(t(locale, mapLicenseErrorKey(result.errorCode)));
											}
										});
								});
						},
					},
				],
			},
			{
				type: "group",
				id: "appearance",
				heading: t(locale, "sectionAppearance"),
				items: [
					{
						name: t(locale, "settingThemeName"),
						desc: t(locale, "settingThemeDesc"),
						control: {
							type: "dropdown",
							key: "defaultReportTheme",
							options: {
								slate: t(locale, "themeSlate"),
								minimal: t(locale, "themeMinimal"),
								editorial: t(locale, "themeEditorial"),
							},
						},
					},
					{
						name: t(locale, "settingPdfSizeName"),
						desc: t(locale, "settingPdfSizeDesc"),
						control: {
							type: "dropdown",
							key: "defaultPdfPageSize",
							options: {
								a4: t(locale, "pageA4"),
								letter: t(locale, "pageLetter"),
							},
						},
					},
					{
						name: t(locale, "settingPdfOrientName"),
						desc: t(locale, "settingPdfOrientDesc"),
						control: {
							type: "dropdown",
							key: "defaultPdfOrientation",
							options: {
								landscape: t(locale, "orientLandscape"),
								portrait: t(locale, "orientPortrait"),
							},
						},
					},
					{
						name: t(locale, "settingBrandTitleName"),
						desc: t(locale, "settingBrandTitleDesc"),
						control: {
							type: "text",
							key: "brandTitle",
						},
					},
					{
						name: t(locale, "settingBrandSubtitleName"),
						desc: t(locale, "settingBrandSubtitleDesc"),
						control: {
							type: "text",
							key: "brandSubtitle",
						},
					},
					{
						name: t(locale, "settingBrandFooterName"),
						desc: t(locale, "settingBrandFooterDesc"),
						control: {
							type: "text",
							key: "brandFooter",
						},
					},
					{
						name: t(locale, "settingBrandLogoName"),
						desc: t(locale, "settingBrandLogoDesc"),
						control: {
							type: "text",
							key: "brandLogoPath",
							placeholder: "Assets/logo.png",
						},
					},
					{
						name: t(locale, "settingBrandAccentName"),
						desc: t(locale, "settingBrandAccentDesc"),
						control: {
							type: "text",
							key: "brandAccentColor",
							placeholder: "#4f46e5",
						},
					},
				],
			},
			{
				type: "group",
				id: "csv",
				heading: t(locale, "sectionCsv"),
				items: [
					{
						name: t(locale, "settingCsvBomName"),
						desc: t(locale, "settingCsvBomDesc"),
						control: {
							type: "toggle",
							key: "csvIncludeBom",
						},
					},
					{
						name: t(locale, "settingCsvSanitizeName"),
						desc: t(locale, "settingCsvSanitizeDesc"),
						control: {
							type: "toggle",
							key: "csvSanitizeFormulas",
						},
					},
				],
			},
		];
	}

	/**
	 * Legacy fallback retained strictly for Obsidian 1.10–1.12 (before getSettingDefinitions).
	 * On Obsidian 1.13+, getSettingDefinitions() takes precedence automatically.
	 */
	display(): void {
		this.renderLegacySettings();
	}

	private renderLegacySettings(): void {
		const { containerEl } = this;
		const locale = this.plugin.getLocale();
		const settings = this.plugin.settings;

		containerEl.empty();

		new Setting(containerEl)
			.setName(t(locale, "settingQuickStartName"))
			.setDesc(t(locale, "settingQuickStartDesc"))
			.addButton((btn) => {
				btn.setCta()
					.setButtonText(t(locale, "settingQuickStartBtn"))
					.onClick(async () => {
						await this.plugin.runCreateStarterBase();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingLanguageName"))
			.setDesc(t(locale, "settingLanguageDesc"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("auto", t(locale, "settingLanguageAuto"))
					.addOption("en", t(locale, "settingLanguageEn"))
					.addOption("es", t(locale, "settingLanguageEs"))
					.setValue(settings.language)
					.onChange(async (val) => {
						settings.language = val as PluginLanguage;
						await this.plugin.saveSettings();
						this.plugin.refreshActiveViews();
						this.renderLegacySettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingExportFolderName"))
			.setDesc(t(locale, "settingExportFolderDesc"))
			.addText((text) => {
				text.setPlaceholder("Exports/Bases Folio")
					.setValue(settings.exportFolder)
					.onChange(async (val) => {
						settings.exportFolder = val.trim() || "Exports/Bases Folio";
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingAutoSyncName"))
			.setDesc(t(locale, "settingAutoSyncDesc"))
			.addToggle((toggle) => {
				toggle.setValue(settings.autoSyncScheduleFields).onChange(async (val) => {
					settings.autoSyncScheduleFields = val;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingShowWeekendsName"))
			.setDesc(t(locale, "settingShowWeekendsDesc"))
			.addToggle((toggle) => {
				toggle.setValue(settings.showWeekends).onChange(async (val) => {
					settings.showWeekends = val;
					await this.plugin.saveSettings();
					this.plugin.refreshActiveViews();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingWorkloadCapName"))
			.setDesc(t(locale, "settingWorkloadCapDesc"))
			.addDropdown((dropdown) => {
				for (const n of ["1", "2", "3", "4", "5", "6", "8", "10"]) {
					dropdown.addOption(n, n);
				}
				dropdown.addOption("0", t(locale, "workloadCapUnlimited"));
				dropdown.setValue(String(settings.workloadCapacityThreshold)).onChange(async (val) => {
					const parsed = Number(val);
					settings.workloadCapacityThreshold = Number.isFinite(parsed)
						? Math.max(0, Math.min(20, Math.round(parsed)))
						: 2;
					await this.plugin.saveSettings();
					this.plugin.refreshActiveViews();
				});
			});

		new Setting(containerEl).setName(t(locale, "sectionLicense")).setHeading();

		const licenseStatus = this.plugin.getLicensePayload();
		const statusSetting = new Setting(containerEl)
			.setName(t(locale, "settingLicenseStatusName"))
			.setDesc(
				licenseStatus
					? t(locale, "settingLicenseStatusPro", { id: licenseStatus.i })
					: t(locale, "settingLicenseStatusFree"),
			);

		if (licenseStatus) {
			statusSetting.addButton((btn) => {
				btn.setButtonText(t(locale, "settingLicenseRemove")).onClick(async () => {
					await this.plugin.clearLicenseKey();
					new Notice(t(locale, "licenseNoticeRemoved"));
					this.renderLegacySettings();
				});
			});
		} else {
			statusSetting.addButton((btn) => {
				btn.setCta()
					.setButtonText(t(locale, "settingLicenseGetButton"))
					.onClick(() => {
						this.plugin.openCheckoutPage();
					});
			});
		}

		let keyInputValue = settings.licenseKey;
		new Setting(containerEl)
			.setName(t(locale, "settingLicenseKeyName"))
			.setDesc(t(locale, "settingLicenseKeyDesc"))
			.addText((text) => {
				text.setPlaceholder(t(locale, "settingLicenseKeyPlaceholder"))
					.setValue(settings.licenseKey)
					.onChange((val) => {
						keyInputValue = val;
					});
			})
			.addButton((btn) => {
				btn.setCta()
					.setButtonText(t(locale, "settingLicenseActivate"))
					.onClick(async () => {
						const result = await this.plugin.activateLicenseKey(keyInputValue);
						if (result.valid && result.payload) {
							new Notice(
								t(locale, "licenseNoticeActivated", { id: result.payload.i }),
							);
							this.renderLegacySettings();
						} else {
							new Notice(t(locale, mapLicenseErrorKey(result.errorCode)));
						}
					});
			});

		new Setting(containerEl).setName(t(locale, "sectionAppearance")).setHeading();

		new Setting(containerEl)
			.setName(t(locale, "settingThemeName"))
			.setDesc(t(locale, "settingThemeDesc"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("slate", t(locale, "themeSlate"))
					.addOption("minimal", t(locale, "themeMinimal"))
					.addOption("editorial", t(locale, "themeEditorial"))
					.setValue(settings.defaultReportTheme)
					.onChange(async (val) => {
						settings.defaultReportTheme = val as ReportTheme;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingPdfSizeName"))
			.setDesc(t(locale, "settingPdfSizeDesc"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("a4", t(locale, "pageA4"))
					.addOption("letter", t(locale, "pageLetter"))
					.setValue(settings.defaultPdfPageSize)
					.onChange(async (val) => {
						settings.defaultPdfPageSize = val as PdfPageSize;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingPdfOrientName"))
			.setDesc(t(locale, "settingPdfOrientDesc"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("landscape", t(locale, "orientLandscape"))
					.addOption("portrait", t(locale, "orientPortrait"))
					.setValue(settings.defaultPdfOrientation)
					.onChange(async (val) => {
						settings.defaultPdfOrientation = val as PdfOrientation;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingBrandTitleName"))
			.setDesc(t(locale, "settingBrandTitleDesc"))
			.addText((text) => {
				text.setValue(settings.brandTitle).onChange(async (val) => {
					settings.brandTitle = val;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingBrandSubtitleName"))
			.setDesc(t(locale, "settingBrandSubtitleDesc"))
			.addText((text) => {
				text.setValue(settings.brandSubtitle).onChange(async (val) => {
					settings.brandSubtitle = val;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingBrandFooterName"))
			.setDesc(t(locale, "settingBrandFooterDesc"))
			.addText((text) => {
				text.setValue(settings.brandFooter).onChange(async (val) => {
					settings.brandFooter = val;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingBrandLogoName"))
			.setDesc(t(locale, "settingBrandLogoDesc"))
			.addText((text) => {
				text.setPlaceholder("Assets/logo.png")
					.setValue(settings.brandLogoPath)
					.onChange(async (val) => {
						settings.brandLogoPath = val.trim();
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingBrandAccentName"))
			.setDesc(t(locale, "settingBrandAccentDesc"))
			.addText((text) => {
				text.setPlaceholder("#4f46e5")
					.setValue(settings.brandAccentColor)
					.onChange(async (val) => {
						settings.brandAccentColor = normalizeHexColor(val, "#4f46e5");
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl).setName(t(locale, "sectionCsv")).setHeading();

		new Setting(containerEl)
			.setName(t(locale, "settingCsvBomName"))
			.setDesc(t(locale, "settingCsvBomDesc"))
			.addToggle((toggle) => {
				toggle.setValue(settings.csvIncludeBom).onChange(async (val) => {
					settings.csvIncludeBom = val;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl)
			.setName(t(locale, "settingCsvSanitizeName"))
			.setDesc(t(locale, "settingCsvSanitizeDesc"))
			.addToggle((toggle) => {
				toggle.setValue(settings.csvSanitizeFormulas).onChange(async (val) => {
					settings.csvSanitizeFormulas = val;
					await this.plugin.saveSettings();
				});
			});
	}
}
