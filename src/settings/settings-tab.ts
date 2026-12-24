import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type BasesFolioPlugin from "../main";
import { t, type MessageKey } from "../i18n";
import type { PdfOrientation, PdfPageSize, PluginLanguage, ReportTheme } from "../types";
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

	display(): void {
		const { containerEl } = this;
		const locale = this.plugin.getLocale();
		const settings = this.plugin.settings;

		containerEl.empty();

		// General settings sit at top with NO top-level heading per Obsidian guidelines.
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
						this.display();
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

		// License section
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
					this.display();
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
							this.display();
						} else {
							new Notice(t(locale, mapLicenseErrorKey(result.errorCode)));
						}
					});
			});

		// Report appearance section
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

		// CSV export section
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
