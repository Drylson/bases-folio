import { App, Modal, Notice, Setting } from "obsidian";
import {
	DEFAULT_REPORT_SECTIONS,
	isProFormat,
	normalizeHexColor,
	type ColumnDef,
	type ExportFormat,
	type NormalizedDataset,
	type NormalizedRow,
	type PdfOrientation,
	type PdfPageSize,
	type ReportExportOptions,
	type ReportSectionsConfig,
	type ReportTemplate,
	type ReportTheme,
	type ResolvedLocale,
} from "../types";
import { t } from "../i18n";
import { addUtcDays, diffUtcDays, formatIsoDate, normalizeToUtcDay } from "../gantt/date-parser";
import { computeScheduleInsights } from "../gantt/insights";
import { buildGanttLayout, resolveRowDates } from "../gantt/layout";
import {
	canonicalPriorityLabel,
	canonicalStatusLabel,
	clampProgress,
	computeBulkShiftPlan,
	enforceDateRange,
	formatAssigneesInput,
	normalizeScheduleForSave,
	parseAssigneesRaw,
	resolveInitialPriority,
	resolveInitialStatusAndProgress,
	resolvePriorityForSave,
	syncProgressForStatusChange,
	syncStatusForProgressChange,
	type BulkShiftScope,
	type BulkShiftStep,
	type PrioritySelection,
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
		list.createEl("li", { text: t(this.locale, "proFeaturePlanning") });
		list.createEl("li", { text: t(this.locale, "guideItemBulkShift") });
		list.createEl("li", { text: t(this.locale, "proFeatureWorkload") });
		list.createEl("li", { text: t(this.locale, "proFeaturePdf") });
		list.createEl("li", { text: t(this.locale, "proFeatureXlsx") });
		list.createEl("li", { text: t(this.locale, "proFeatureHtml") });
		list.createEl("li", { text: t(this.locale, "guideItemIcs") });

		contentEl.createEl("p", {
			cls: "bf-modal-note",
			text: t(this.locale, "proModalPriceNote"),
		});

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const enterBtn = actions.createEl("button", {
			text: t(this.locale, "proEnterKeyButton"),
			attr: { type: "button" },
		});
		enterBtn.addEventListener("click", () => {
			this.close();
			this.callbacks.onEnterLicense();
		});

		const getBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "proGetKeyButton"),
			attr: { type: "button" },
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

export class ConfirmActionModal extends Modal {
	private titleText: string;
	private bodyText: string;
	private bulletLines: string[];
	private confirmLabel: string;
	private cancelLabel: string;
	private destructive: boolean;
	private onConfirm: () => Promise<void>;

	constructor(
		app: App,
		config: {
			title: string;
			body: string;
			bulletLines?: string[];
			confirmLabel: string;
			cancelLabel: string;
			destructive?: boolean;
			onConfirm: () => Promise<void>;
		},
	) {
		super(app);
		this.titleText = config.title;
		this.bodyText = config.body;
		this.bulletLines = config.bulletLines ?? [];
		this.confirmLabel = config.confirmLabel;
		this.cancelLabel = config.cancelLabel;
		this.destructive = Boolean(config.destructive);
		this.onConfirm = config.onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(this.titleText);
		contentEl.createEl("p", {
			cls: "bf-modal-lead",
			text: this.bodyText,
		});

		if (this.bulletLines.length > 0) {
			const list = contentEl.createEl("ul", { cls: "bf-preview-list" });
			for (const line of this.bulletLines.slice(0, 12)) {
				list.createEl("li", { text: line });
			}
		}

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: this.cancelLabel,
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = actions.createEl("button", {
			cls: this.destructive ? "mod-warning" : "mod-cta",
			text: this.confirmLabel,
			attr: { type: "button" },
		});
		confirmBtn.addEventListener("click", () => {
			this.close();
			void this.onConfirm();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface AvailableTaskOption {
	filePath: string;
	fileName: string;
}

interface ScheduleFieldsState {
	startDate: string;
	endDate: string;
	statusKey: ScheduleStatusSelection;
	customStatus: string;
	progressValue: number;
	priorityKey: PrioritySelection;
	customPriority: string;
}

function renderScheduleFields(
	contentEl: HTMLElement,
	locale: ResolvedLocale,
	state: ScheduleFieldsState,
): { refreshDateConstraints: () => void } {
	const startSetting = new Setting(contentEl)
		.setName(t(locale, "editStartDateLabel"))
		.setDesc(t(locale, "editStartDateDesc"));
	const startControl = startSetting.controlEl.createDiv({ cls: "bf-date-control" });
	const startInput = startControl.createEl("input", {
		cls: "bf-date-input",
		type: "date",
		value: state.startDate,
	});
	const startClearBtn = startControl.createEl("button", {
		cls: "bf-clear-btn",
		text: t(locale, "editClearDate"),
		attr: { type: "button" },
	});

	const endSetting = new Setting(contentEl)
		.setName(t(locale, "editEndDateLabel"))
		.setDesc(t(locale, "editEndDateDesc"));
	const endControl = endSetting.controlEl.createDiv({ cls: "bf-date-control" });
	const endInput = endControl.createEl("input", {
		cls: "bf-date-input",
		type: "date",
		value: state.endDate,
	});
	const endClearBtn = endControl.createEl("button", {
		cls: "bf-clear-btn",
		text: t(locale, "editClearDate"),
		attr: { type: "button" },
	});

	const dateInfoEl = contentEl.createDiv({
		cls: "bf-inline-info bf-hidden",
		attr: { role: "status" },
	});

	const refreshDateConstraints = (adjusted = false) => {
		if (state.startDate) {
			endInput.min = state.startDate;
		} else {
			endInput.removeAttribute("min");
		}
		if (adjusted) {
			dateInfoEl.removeClass("bf-hidden");
			dateInfoEl.setText(t(locale, "editDateAdjustedNotice"));
		} else {
			dateInfoEl.addClass("bf-hidden");
			dateInfoEl.setText("");
		}
	};

	const applyDateChange = (nextStart: string, nextEnd: string, changedField: "start" | "end") => {
		const enforced = enforceDateRange(nextStart, nextEnd, changedField);
		state.startDate = enforced.startDate;
		state.endDate = enforced.endDate;
		startInput.value = state.startDate;
		endInput.value = state.endDate;
		refreshDateConstraints(enforced.adjusted);
	};

	startInput.addEventListener("input", () => applyDateChange(startInput.value, state.endDate, "start"));
	startInput.addEventListener("change", () => applyDateChange(startInput.value, state.endDate, "start"));
	startClearBtn.addEventListener("click", () => applyDateChange("", state.endDate, "start"));

	endInput.addEventListener("input", () => applyDateChange(state.startDate, endInput.value, "end"));
	endInput.addEventListener("change", () => applyDateChange(state.startDate, endInput.value, "end"));
	endClearBtn.addEventListener("click", () => applyDateChange(state.startDate, "", "end"));

	let statusSelectEl: HTMLSelectElement | null = null;
	let sliderEl: HTMLInputElement | null = null;
	let numberInputEl: HTMLInputElement | null = null;

	const syncProgressWidgets = () => {
		if (sliderEl) sliderEl.value = String(state.progressValue);
		if (numberInputEl) numberInputEl.value = String(state.progressValue);
		if (statusSelectEl) statusSelectEl.value = state.statusKey;
	};

	new Setting(contentEl)
		.setName(t(locale, "editStatusLabel"))
		.setDesc(t(locale, "editStatusDesc"))
		.addDropdown((dropdown) => {
			dropdown
				.addOption("planned", canonicalStatusLabel("planned", locale))
				.addOption("in-progress", canonicalStatusLabel("in-progress", locale))
				.addOption("blocked", canonicalStatusLabel("blocked", locale))
				.addOption("done", canonicalStatusLabel("done", locale));

			if (state.statusKey === "custom" && state.customStatus) {
				dropdown.addOption("custom", state.customStatus);
			}

			dropdown.setValue(state.statusKey).onChange((val) => {
				state.statusKey = val as ScheduleStatusSelection;
				state.progressValue = syncProgressForStatusChange(state.statusKey, state.progressValue);
				syncProgressWidgets();
			});
			statusSelectEl = dropdown.selectEl;
		});

	const progressSetting = new Setting(contentEl)
		.setName(t(locale, "editProgressLabel"))
		.setDesc(t(locale, "editProgressDesc"));
	const progressControl = progressSetting.controlEl.createDiv({ cls: "bf-progress-control" });

	const decBtn = progressControl.createEl("button", {
		cls: "bf-progress-step-btn",
		text: "−",
		attr: { type: "button", "aria-label": t(locale, "editProgressDecreaseAria") },
	});

	const slider = progressControl.createEl("input", {
		cls: "bf-progress-slider",
		type: "range",
		attr: { min: "0", max: "100", step: "5" },
	});
	slider.value = String(state.progressValue);
	sliderEl = slider;

	const incBtn = progressControl.createEl("button", {
		cls: "bf-progress-step-btn",
		text: "+",
		attr: { type: "button", "aria-label": t(locale, "editProgressIncreaseAria") },
	});

	const numberInput = progressControl.createEl("input", {
		cls: "bf-progress-number",
		type: "number",
		attr: { min: "0", max: "100", step: "1", inputmode: "numeric" },
	});
	numberInput.value = String(state.progressValue);
	numberInputEl = numberInput;

	progressControl.createSpan({ cls: "bf-progress-unit", text: "%" });

	const applyProgress = (nextRaw: number, updateNumberBox = true) => {
		const next = clampProgress(nextRaw);
		state.progressValue = next;
		state.statusKey = syncStatusForProgressChange(next, state.statusKey);
		if (statusSelectEl) statusSelectEl.value = state.statusKey;
		if (sliderEl) sliderEl.value = String(next);
		if (updateNumberBox && numberInputEl) numberInputEl.value = String(next);
	};

	decBtn.addEventListener("click", () => applyProgress(state.progressValue - 10));
	incBtn.addEventListener("click", () => applyProgress(state.progressValue + 10));
	slider.addEventListener("input", () => applyProgress(Number(slider.value)));

	numberInput.addEventListener("input", () => {
		const raw = numberInput.value.trim();
		if (raw === "") return;
		const parsed = Number(raw);
		if (!Number.isFinite(parsed)) return;
		applyProgress(parsed, false);
	});

	const finalizeNumberInput = () => {
		const raw = numberInput.value.trim();
		if (raw === "") {
			numberInput.value = String(state.progressValue);
			return;
		}
		const parsed = Number(raw);
		if (!Number.isFinite(parsed)) {
			numberInput.value = String(state.progressValue);
			return;
		}
		applyProgress(parsed, true);
	};
	numberInput.addEventListener("change", finalizeNumberInput);
	numberInput.addEventListener("blur", finalizeNumberInput);

	new Setting(contentEl)
		.setName(t(locale, "editPriorityLabel"))
		.addDropdown((dropdown) => {
			dropdown
				.addOption("", t(locale, "priorityNone"))
				.addOption("high", canonicalPriorityLabel("high", locale))
				.addOption("medium", canonicalPriorityLabel("medium", locale))
				.addOption("low", canonicalPriorityLabel("low", locale));

			if (state.priorityKey === "custom" && state.customPriority) {
				dropdown.addOption("custom", state.customPriority);
			}

			dropdown.setValue(state.priorityKey).onChange((val) => {
				state.priorityKey = val as PrioritySelection;
			});
		});

	const initialEnforced = enforceDateRange(state.startDate, state.endDate, "end");
	if (initialEnforced.adjusted) {
		state.startDate = initialEnforced.startDate;
		state.endDate = initialEnforced.endDate;
		startInput.value = state.startDate;
		endInput.value = state.endDate;
	}
	refreshDateConstraints(initialEnforced.adjusted);
	syncProgressWidgets();

	return { refreshDateConstraints: () => refreshDateConstraints(false) };
}

function renderDependenciesPicker(
	contentEl: HTMLElement,
	locale: ResolvedLocale,
	availableTasks: AvailableTaskOption[],
	selectedNames: Set<string>,
): void {
	const setting = new Setting(contentEl)
		.setName(t(locale, "editDependsOnLabel"))
		.setDesc(t(locale, "editDependsOnDesc"));
	setting.settingEl.addClass("bf-dep-setting");

	const listWrap = contentEl.createDiv({ cls: "bf-dep-picker" });
	if (availableTasks.length === 0) {
		listWrap.createDiv({
			cls: "bf-dep-empty",
			text: t(locale, "editDependsOnEmpty"),
		});
		return;
	}

	for (const task of availableTasks) {
		const row = listWrap.createEl("label", { cls: "bf-dep-item" });
		const checkbox = row.createEl("input", { type: "checkbox" });
		const isChecked =
			selectedNames.has(task.fileName) ||
			selectedNames.has(task.filePath);
		checkbox.checked = isChecked;
		row.createSpan({ text: task.fileName });
		checkbox.addEventListener("change", () => {
			if (checkbox.checked) {
				selectedNames.add(task.fileName);
			} else {
				selectedNames.delete(task.fileName);
				selectedNames.delete(task.filePath);
			}
		});
	}
}

function renderAssigneeField(
	contentEl: HTMLElement,
	locale: ResolvedLocale,
	initialValue: string,
	knownAssignees: string[],
	onChange: (nextVal: string) => void,
): void {
	const hasChips = knownAssignees.length > 0;
	const setting = new Setting(contentEl)
		.setName(t(locale, "createOwnerLabel"))
		.setDesc(t(locale, "createOwnerDesc"));
	if (hasChips) {
		setting.settingEl.addClass("bf-dep-setting");
	}

	let currentValue = initialValue;
	let inputEl: HTMLInputElement | null = null;
	const chipButtons = new Map<string, HTMLButtonElement>();

	const syncChips = () => {
		const selected = new Set(parseAssigneesRaw(currentValue).map((name) => name.toLowerCase()));
		for (const [lower, btn] of chipButtons.entries()) {
			const isSelected = selected.has(lower);
			btn.toggleClass("is-selected", isSelected);
			btn.setAttr("aria-pressed", String(isSelected));
		}
	};

	setting.addText((text) => {
		text.setPlaceholder(t(locale, "createOwnerPlaceholder"))
			.setValue(initialValue)
			.onChange((val) => {
				currentValue = val;
				onChange(val);
				syncChips();
			});
		inputEl = text.inputEl;
	});

	if (!hasChips) {
		return;
	}

	const chipsWrap = contentEl.createDiv({ cls: "bf-assignee-chips" });
	for (const person of knownAssignees) {
		const lower = person.toLowerCase();
		const btn = chipsWrap.createEl("button", {
			cls: "bf-assignee-chip",
			text: person,
			attr: { type: "button", "aria-pressed": "false" },
		});
		chipButtons.set(lower, btn);
		btn.addEventListener("click", () => {
			const list = parseAssigneesRaw(currentValue);
			const idx = list.findIndex((item) => item.toLowerCase() === lower);
			if (idx >= 0) {
				list.splice(idx, 1);
			} else {
				list.push(person);
			}
			currentValue = formatAssigneesInput(list);
			onChange(currentValue);
			if (inputEl) {
				inputEl.value = currentValue;
			}
			syncChips();
		});
	}
	syncChips();
}

export interface EditScheduleValues {
	startDate: string;
	endDate: string;
	status: string;
	progress: number | null;
	priority?: string;
	owner?: string;
	assignees?: string[];
	dependsOn?: string[];
}

export interface EditScheduleUpdated {
	startDate: string;
	endDate: string;
	status: string;
	progress: number;
	priority: string;
	owner: string;
	assignees: string[];
	dependsOn: string[];
}

export class EditScheduleModal extends Modal {
	private locale: ResolvedLocale;
	private itemName: string;
	private ownerValue: string;
	private knownAssignees: string[];
	private selectedDeps: Set<string>;
	private availableTasks: AvailableTaskOption[];
	private state: ScheduleFieldsState;
	private onSave: (updated: EditScheduleUpdated) => Promise<void>;
	private onRequestDelete?: () => void;

	constructor(
		app: App,
		locale: ResolvedLocale,
		itemName: string,
		initial: EditScheduleValues,
		onSave: (updated: EditScheduleUpdated) => Promise<void>,
		onRequestDelete?: () => void,
		availableTasks: AvailableTaskOption[] = [],
		knownAssignees: string[] = [],
	) {
		super(app);
		this.locale = locale;
		this.itemName = itemName;
		const initialAssignees = parseAssigneesRaw(
			initial.assignees && initial.assignees.length > 0 ? initial.assignees : initial.owner,
		);
		this.ownerValue = formatAssigneesInput(initialAssignees);
		this.knownAssignees = knownAssignees;
		this.selectedDeps = new Set(initial.dependsOn ?? []);
		this.availableTasks = availableTasks;

		const resolvedStatus = resolveInitialStatusAndProgress(initial.status, initial.progress);
		const resolvedPriority = resolveInitialPriority(initial.priority ?? "");
		this.state = {
			startDate: initial.startDate.trim(),
			endDate: initial.endDate.trim(),
			statusKey: resolvedStatus.statusKey,
			customStatus: resolvedStatus.customStatus,
			progressValue: resolvedStatus.progress,
			priorityKey: resolvedPriority.priorityKey,
			customPriority: resolvedPriority.customPriority,
		};
		this.onSave = onSave;
		this.onRequestDelete = onRequestDelete;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(`${t(this.locale, "editModalTitle")} — ${this.itemName}`);
		renderScheduleFields(contentEl, this.locale, this.state);

		renderAssigneeField(
			contentEl,
			this.locale,
			this.ownerValue,
			this.knownAssignees,
			(val) => {
				this.ownerValue = val;
			},
		);

		renderDependenciesPicker(contentEl, this.locale, this.availableTasks, this.selectedDeps);

		const actions = contentEl.createDiv({
			cls: this.onRequestDelete ? "bf-modal-actions bf-modal-actions-split" : "bf-modal-actions",
		});

		if (this.onRequestDelete) {
			const deleteCallback = this.onRequestDelete;
			const deleteBtn = actions.createEl("button", {
				cls: "mod-warning",
				text: t(this.locale, "deleteButton"),
				attr: { type: "button" },
			});
			deleteBtn.addEventListener("click", () => {
				this.close();
				deleteCallback();
			});
		}

		const rightGroup = this.onRequestDelete ? actions.createDiv({ cls: "bf-modal-actions-right" }) : actions;

		const cancelBtn = rightGroup.createEl("button", {
			text: t(this.locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = rightGroup.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "editSave"),
			attr: { type: "button" },
		});
		saveBtn.addEventListener("click", () => {
			void this.handleSubmit();
		});
	}

	private async handleSubmit(): Promise<void> {
		const enforced = enforceDateRange(this.state.startDate, this.state.endDate, "end");
		const normalized = normalizeScheduleForSave({
			startDate: enforced.startDate,
			endDate: enforced.endDate,
			statusKey: this.state.statusKey,
			customStatus: this.state.customStatus,
			progress: this.state.progressValue,
			locale: this.locale,
		});
		if (!normalized.ok) {
			const msgKey = normalized.errorCode === "end_before_start" ? "editDateAdjustedNotice" : "editInvalidDate";
			new Notice(t(this.locale, msgKey));
			return;
		}
		const assignees = parseAssigneesRaw(this.ownerValue);
		await this.onSave({
			...normalized.value,
			priority: resolvePriorityForSave(this.state.priorityKey, this.state.customPriority, this.locale),
			owner: formatAssigneesInput(assignees),
			assignees,
			dependsOn: Array.from(this.selectedDeps),
		});
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface CreateTaskPayload {
	title: string;
	startDate: string;
	endDate: string;
	status: string;
	progress: number;
	priority: string;
	owner: string;
	assignees: string[];
	dependsOn: string[];
}

export class CreateTaskModal extends Modal {
	private locale: ResolvedLocale;
	private titleValue = "";
	private ownerValue = "";
	private knownAssignees: string[];
	private selectedDeps = new Set<string>();
	private availableTasks: AvailableTaskOption[];
	private state: ScheduleFieldsState;
	private onCreate: (payload: CreateTaskPayload) => Promise<void>;

	constructor(
		app: App,
		locale: ResolvedLocale,
		onCreate: (payload: CreateTaskPayload) => Promise<void>,
		availableTasks: AvailableTaskOption[] = [],
		knownAssignees: string[] = [],
	) {
		super(app);
		this.locale = locale;
		this.onCreate = onCreate;
		this.availableTasks = availableTasks;
		this.knownAssignees = knownAssignees;

		const today = normalizeToUtcDay(new Date());
		this.state = {
			startDate: formatIsoDate(today),
			endDate: formatIsoDate(addUtcDays(today, 7)),
			statusKey: "planned",
			customStatus: "",
			progressValue: 0,
			priorityKey: "medium",
			customPriority: "",
		};
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(t(this.locale, "createModalTitle"));

		let titleInputEl: HTMLInputElement | null = null;
		new Setting(contentEl)
			.setName(t(this.locale, "createTitleLabel"))
			.addText((text) => {
				text.setPlaceholder(t(this.locale, "createTitlePlaceholder"))
					.setValue(this.titleValue)
					.onChange((val) => {
						this.titleValue = val;
					});
				titleInputEl = text.inputEl;
			});

		renderScheduleFields(contentEl, this.locale, this.state);

		renderAssigneeField(
			contentEl,
			this.locale,
			this.ownerValue,
			this.knownAssignees,
			(val) => {
				this.ownerValue = val;
			},
		);

		renderDependenciesPicker(contentEl, this.locale, this.availableTasks, this.selectedDeps);

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(this.locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const createBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "createSubmit"),
			attr: { type: "button" },
		});
		createBtn.addEventListener("click", () => {
			void this.handleSubmit();
		});

		if (titleInputEl) {
			(titleInputEl as HTMLInputElement).focus();
		}
	}

	private async handleSubmit(): Promise<void> {
		const trimmedTitle = this.titleValue.trim();
		if (!trimmedTitle) {
			new Notice(t(this.locale, "createTitleRequired"));
			return;
		}
		const enforced = enforceDateRange(this.state.startDate, this.state.endDate, "end");
		const normalized = normalizeScheduleForSave({
			startDate: enforced.startDate,
			endDate: enforced.endDate,
			statusKey: this.state.statusKey,
			customStatus: this.state.customStatus,
			progress: this.state.progressValue,
			locale: this.locale,
		});
		if (!normalized.ok) {
			const msgKey = normalized.errorCode === "end_before_start" ? "editDateAdjustedNotice" : "editInvalidDate";
			new Notice(t(this.locale, msgKey));
			return;
		}

		const assignees = parseAssigneesRaw(this.ownerValue);
		await this.onCreate({
			title: trimmedTitle,
			...normalized.value,
			priority: resolvePriorityForSave(this.state.priorityKey, this.state.customPriority, this.locale),
			owner: formatAssigneesInput(assignees),
			assignees,
			dependsOn: Array.from(this.selectedDeps),
		});
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class ConfirmDeleteModal extends Modal {
	private locale: ResolvedLocale;
	private itemName: string;
	private onConfirm: () => Promise<void>;

	constructor(
		app: App,
		locale: ResolvedLocale,
		itemName: string,
		onConfirm: () => Promise<void>,
	) {
		super(app);
		this.locale = locale;
		this.itemName = itemName;
		this.onConfirm = onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(t(this.locale, "deleteConfirmTitle"));
		contentEl.createEl("p", {
			cls: "bf-modal-lead",
			text: t(this.locale, "deleteConfirmBody", { name: this.itemName }),
		});

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(this.locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const confirmBtn = actions.createEl("button", {
			cls: "mod-warning",
			text: t(this.locale, "deleteConfirmAction"),
			attr: { type: "button" },
		});
		confirmBtn.addEventListener("click", () => {
			void this.handleConfirm();
		});
	}

	private async handleConfirm(): Promise<void> {
		this.close();
		await this.onConfirm();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface ExportModalConfig {
	locale: ResolvedLocale;
	isPro: boolean;
	initial: ReportExportOptions;
	availableColumns: ColumnDef[];
	fullDataset: NormalizedDataset;
	filteredDataset: NormalizedDataset;
	onExport: (options: ReportExportOptions, dataset: NormalizedDataset) => Promise<void>;
	onRequirePro: () => void;
}

export class ExportReportModal extends Modal {
	private config: ExportModalConfig;
	private options: ReportExportOptions;
	private sections: ReportSectionsConfig;
	private selectedColumnIds: Set<string>;
	private useFilteredOnly: boolean;
	private previewCardEl: HTMLElement | null = null;
	private previewTitleEl: HTMLElement | null = null;
	private previewSubEl: HTMLElement | null = null;
	private previewLogoEl: HTMLElement | null = null;
	private previewBodyEl: HTMLElement | null = null;
	private previewMetaEl: HTMLElement | null = null;
	private previewSectionsEl: HTMLElement | null = null;

	constructor(app: App, config: ExportModalConfig) {
		super(app);
		this.config = config;
		const tpl: ReportTemplate = config.initial.template ?? "executive";
		this.sections = config.initial.sections
			? { ...config.initial.sections }
			: { ...DEFAULT_REPORT_SECTIONS[tpl] };
		this.selectedColumnIds = new Set(
			config.initial.selectedColumnIds && config.initial.selectedColumnIds.length > 0
				? config.initial.selectedColumnIds
				: config.availableColumns.map((c) => c.id),
		);
		this.useFilteredOnly = config.filteredDataset.rows.length < config.fullDataset.rows.length;
		this.options = { ...config.initial, template: tpl };
	}

	private getActiveDataset(): NormalizedDataset {
		return this.useFilteredOnly ? this.config.filteredDataset : this.config.fullDataset;
	}

	onOpen(): void {
		this.renderForm();
	}

	private refreshPreview(): void {
		if (!this.previewCardEl) {
			return;
		}
		const { locale } = this.config;
		const activeDs = this.getActiveDataset();
		const isDocFormat = this.options.format === "pdf" || this.options.format === "html";
		const isIcs = this.options.format === "ics";
		const accent = normalizeHexColor(this.options.accentColor, "#4f46e5");
		this.previewCardEl.removeClass("is-theme-slate", "is-theme-minimal", "is-theme-editorial");
		this.previewCardEl.addClass(`is-theme-${this.options.theme}`);
		this.previewCardEl.setCssProps({ "--bf-preview-accent": accent });

		if (this.previewTitleEl) {
			this.previewTitleEl.setText(
				this.options.title.trim() || activeDs.title || t(locale, "reportTimelineHeading"),
			);
		}
		if (this.previewSubEl) {
			const sub = isIcs ? "" : this.options.subtitle.trim();
			this.previewSubEl.setText(sub);
			this.previewSubEl.toggleClass("bf-hidden", !sub);
		}
		if (this.previewLogoEl) {
			const logoPath = isDocFormat ? (this.options.brandLogoPath ?? "").trim() : "";
			const logoName = logoPath
				? logoPath.split(/[/\\]/).pop() || t(locale, "studioPreviewLogoBadge")
				: t(locale, "studioPreviewLogoBadge");
			this.previewLogoEl.setText(logoName);
			this.previewLogoEl.toggleClass("bf-hidden", !logoPath);
		}
		if (this.previewBodyEl) {
			this.previewBodyEl.empty();
			if (isIcs) {
				const scheduled = activeDs.rows
					.map((row) => ({ row, dates: resolveRowDates(row) }))
					.filter((item): item is { row: NormalizedRow; dates: { startDate: Date; endDate: Date; isMilestone: boolean } } => item.dates !== null);
				const icsWrap = this.previewBodyEl.createDiv({ cls: "bf-studio-preview-ics" });
				icsWrap.createDiv({
					cls: "bf-studio-preview-ics-summary",
					text: t(locale, "studioPreviewIcsReady", { count: scheduled.length }),
				});
				if (scheduled.length > 0) {
					const list = icsWrap.createDiv({ cls: "bf-studio-preview-ics-list" });
					for (const item of scheduled.slice(0, 4)) {
						const prefix = item.dates.isMilestone ? "◆ " : "";
						list.createSpan({
							cls: "bf-studio-preview-ics-chip",
							text: `${formatIsoDate(item.dates.startDate)} · ${prefix}${item.row.fileName}`,
						});
					}
					if (scheduled.length > 4) {
						icsWrap.createDiv({
							cls: "bf-studio-preview-more",
							text: t(locale, "studioPreviewMoreTasks", { count: scheduled.length - 4 }),
						});
					}
				}
			} else {
				const layout = buildGanttLayout(activeDs, {
					scale: this.options.zoomScale,
					locale,
					highlightOverdue: this.options.highlightOverdue,
					showWeekends: this.options.showWeekends !== false,
					today: this.options.today,
				});
				const insights = computeScheduleInsights(activeDs, {
					capacityThreshold: this.options.workloadCapacityThreshold ?? 2,
					locale,
					today: this.options.today,
				});

				if (isDocFormat && this.sections.includeKpis) {
					const kpiRow = this.previewBodyEl.createDiv({ cls: "bf-studio-preview-kpis" });
					const kpis: Array<{ label: string; value: string; grade?: string }> = [
						{ label: t(locale, "kpiTotal"), value: String(layout.kpis.totalItems) },
						{ label: t(locale, "kpiCompleted"), value: String(layout.kpis.completedItems) },
						{ label: t(locale, "kpiAvgProgress"), value: `${layout.kpis.averageProgress}%` },
						{
							label: t(locale, "insightsHealthScore"),
							value: `${insights.healthScore}/100`,
							grade: insights.healthGrade,
						},
					];
					for (const k of kpis) {
						const card = kpiRow.createDiv({
							cls: `bf-studio-preview-kpi${k.grade ? ` is-${k.grade}` : ""}`,
						});
						card.createSpan({ cls: "bf-studio-preview-kpi-label", text: k.label });
						card.createSpan({ cls: "bf-studio-preview-kpi-val", text: k.value });
					}
				}

				if (!isDocFormat || this.sections.includeGantt) {
					if (layout.bars.length === 0) {
						this.previewBodyEl.createDiv({
							cls: "bf-studio-preview-more",
							text: t(locale, "studioPreviewNoDates"),
						});
					} else {
						const barsWrap = this.previewBodyEl.createDiv({ cls: "bf-studio-preview-bars" });
						const totalDays = Math.max(1, diffUtcDays(layout.minDate, layout.maxDate) + 1);
						for (const bar of layout.bars.slice(0, 5)) {
							const leftPct = Math.max(
								0,
								Math.min(92, (diffUtcDays(layout.minDate, bar.startDate) / totalDays) * 100),
							);
							const widthPct = Math.max(
								6,
								Math.min(100 - leftPct, ((diffUtcDays(bar.startDate, bar.endDate) + 1) / totalDays) * 100),
							);
							const row = barsWrap.createDiv({ cls: "bf-studio-preview-row" });
							row.createSpan({
								cls: "bf-studio-preview-row-label",
								text: bar.label,
								attr: { title: bar.label },
							});
							const track = row.createDiv({ cls: "bf-studio-preview-track" });
							const fill = track.createDiv({ cls: `bf-studio-preview-bar is-${bar.statusTone}` });
							fill.setCssProps({
								"--bf-bar-left": `${leftPct.toFixed(1)}%`,
								"--bf-bar-w": `${widthPct.toFixed(1)}%`,
							});
						}
						if (layout.bars.length > 5) {
							this.previewBodyEl.createDiv({
								cls: "bf-studio-preview-more",
								text: t(locale, "studioPreviewMoreTasks", { count: layout.bars.length - 5 }),
							});
						}
					}
				}
			}
		}
		if (this.previewMetaEl) {
			const footerText = isIcs
				? "RFC 5545 · .ics"
				: this.options.footer.trim() || t(locale, "reportFooterDefault");
			this.previewMetaEl.setText(footerText);
		}
		if (this.previewSectionsEl) {
			if (isIcs) {
				this.previewSectionsEl.setText(t(locale, "reportColItem"));
			} else {
				const activeLabels: string[] = [];
				if (this.sections.includeKpis) activeLabels.push("KPI");
				if (this.sections.includeGantt) activeLabels.push("Gantt");
				if (this.sections.includeRisks) activeLabels.push(t(locale, "tabInsights"));
				if (this.sections.includeWorkload) activeLabels.push(t(locale, "tabWorkload"));
				if (this.sections.includeTable) activeLabels.push(t(locale, "reportColItem"));
				this.previewSectionsEl.setText(activeLabels.join(" · "));
			}
		}
	}

	private renderForm(): void {
		const { contentEl } = this;
		const { locale, isPro } = this.config;
		contentEl.empty();
		contentEl.addClass("bf-modal");
		this.setTitle(t(locale, "exportModalTitle"));

		this.previewCardEl = null;
		this.previewTitleEl = null;
		this.previewSubEl = null;
		this.previewLogoEl = null;
		this.previewBodyEl = null;
		this.previewMetaEl = null;
		this.previewSectionsEl = null;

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
					.addOption("png", t(locale, "exportFormatPng"))
					.addOption("ics", t(locale, "exportFormatIcs"))
					.setValue(this.options.format)
					.onChange((val) => {
						this.options.format = val as ExportFormat;
						this.renderForm();
					});
			});

		const hasActiveFilter = this.config.filteredDataset.rows.length < this.config.fullDataset.rows.length;
		if (hasActiveFilter) {
			new Setting(contentEl)
				.setName(
					t(locale, "exportFilteredOnlyLabel", {
						filtered: this.config.filteredDataset.rows.length,
						total: this.config.fullDataset.rows.length,
					}),
				)
				.setDesc(t(locale, "exportFilteredOnlyDesc"))
				.addToggle((toggle) => {
					toggle.setValue(this.useFilteredOnly).onChange((val) => {
						this.useFilteredOnly = val;
						this.refreshPreview();
					});
				});
		}

		const isDocFormat = this.options.format === "pdf" || this.options.format === "html";
		const isVisualFormat = isDocFormat || this.options.format === "svg" || this.options.format === "png";
		const isTableFormat =
			this.options.format === "csv" ||
			this.options.format === "markdown" ||
			this.options.format === "xlsx" ||
			isDocFormat;

		if (isVisualFormat || this.options.format === "ics") {
			contentEl.createDiv({ cls: "bf-studio-label", text: t(locale, "studioPreviewLabel") });
			const preview = contentEl.createDiv({ cls: `bf-studio-preview is-theme-${this.options.theme}` });
			const head = preview.createDiv({ cls: "bf-studio-preview-head" });
			const headLeft = head.createDiv({ cls: "bf-studio-preview-head-text" });
			this.previewTitleEl = headLeft.createDiv({ cls: "bf-studio-preview-title" });
			this.previewSubEl = headLeft.createDiv({ cls: "bf-studio-preview-sub" });
			this.previewLogoEl = head.createSpan({
				cls: "bf-studio-preview-logo bf-hidden",
				text: t(locale, "studioPreviewLogoBadge"),
			});
			this.previewBodyEl = preview.createDiv({ cls: "bf-studio-preview-body" });
			const foot = preview.createDiv({ cls: "bf-studio-preview-foot" });
			this.previewSectionsEl = foot.createSpan({ cls: "bf-studio-preview-sections" });
			this.previewMetaEl = foot.createSpan({ cls: "bf-studio-preview-meta" });
			this.previewCardEl = preview;
			this.refreshPreview();
		}

		if (isDocFormat) {
			new Setting(contentEl)
				.setName(t(locale, "exportTemplateLabel"))
				.addDropdown((dropdown) => {
					dropdown
						.addOption("executive", t(locale, "templateExecutive"))
						.addOption("risk-audit", t(locale, "templateRiskAudit"))
						.addOption("full-roadmap", t(locale, "templateFullRoadmap"))
						.setValue(this.options.template ?? "executive")
						.onChange((val) => {
							const tpl = val as ReportTemplate;
							this.options.template = tpl;
							this.sections = { ...DEFAULT_REPORT_SECTIONS[tpl] };
							this.renderForm();
						});
				});

			const secLabel = contentEl.createDiv({ cls: "bf-studio-label", text: t(locale, "exportSectionsLabel") });
			secLabel.setAttr("role", "heading");
			const secGrid = contentEl.createDiv({ cls: "bf-studio-grid" });
			const sectionDefs: Array<{ key: keyof ReportSectionsConfig; label: string }> = [
				{ key: "includeKpis", label: t(locale, "sectionIncludeKpis") },
				{ key: "includeGantt", label: t(locale, "sectionIncludeGantt") },
				{ key: "includeRisks", label: t(locale, "sectionIncludeRisks") },
				{ key: "includeWorkload", label: t(locale, "sectionIncludeWorkload") },
				{ key: "includeTable", label: t(locale, "sectionIncludeTable") },
			];
			for (const def of sectionDefs) {
				const item = secGrid.createEl("label", { cls: "bf-dep-item" });
				const cb = item.createEl("input", { type: "checkbox" });
				cb.checked = this.sections[def.key];
				item.createSpan({ text: def.label });
				cb.addEventListener("change", () => {
					this.sections[def.key] = cb.checked;
					this.refreshPreview();
				});
			}
		}

		new Setting(contentEl)
			.setName(t(locale, "exportTitleLabel"))
			.addText((text) => {
				text.setValue(this.options.title).onChange((val) => {
					this.options.title = val;
					this.refreshPreview();
				});
			});

		if (this.options.format !== "ics") {
			new Setting(contentEl)
				.setName(t(locale, "exportSubtitleLabel"))
				.addText((text) => {
					text.setValue(this.options.subtitle).onChange((val) => {
						this.options.subtitle = val;
						this.refreshPreview();
					});
				});
		}

		if (isVisualFormat) {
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
							this.refreshPreview();
						});
				});

			if (isPro) {
				const accentSetting = new Setting(contentEl)
					.setName(t(locale, "exportAccentLabel"));
				const colorInput = accentSetting.controlEl.createEl("input", {
					type: "color",
					cls: "bf-color-input",
					value: normalizeHexColor(this.options.accentColor, "#4f46e5"),
				});
				colorInput.addEventListener("input", () => {
					this.options.accentColor = normalizeHexColor(colorInput.value, "#4f46e5");
					this.refreshPreview();
				});
			}
		}

		if (isDocFormat && isPro) {
			new Setting(contentEl)
				.setName(t(locale, "exportLogoLabel"))
				.setDesc(t(locale, "exportLogoDesc"))
				.addText((text) => {
					text.setPlaceholder("Assets/logo.png")
						.setValue(this.options.brandLogoPath ?? "")
						.onChange((val) => {
							this.options.brandLogoPath = val.trim();
							this.refreshPreview();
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

		if (isTableFormat && this.config.availableColumns.length > 1) {
			const colLabel = contentEl.createDiv({ cls: "bf-studio-label", text: t(locale, "exportColumnsLabel") });
			colLabel.setAttr("role", "heading");
			const colGrid = contentEl.createDiv({ cls: "bf-studio-grid" });
			for (const col of this.config.availableColumns) {
				const item = colGrid.createEl("label", { cls: "bf-dep-item" });
				const cb = item.createEl("input", { type: "checkbox" });
				cb.checked = this.selectedColumnIds.has(col.id);
				item.createSpan({ text: col.label });
				cb.addEventListener("change", () => {
					if (cb.checked) {
						this.selectedColumnIds.add(col.id);
					} else if (this.selectedColumnIds.size > 1) {
						this.selectedColumnIds.delete(col.id);
					} else {
						cb.checked = true;
					}
				});
			}
		}

		if (this.options.format !== "ics") {
			new Setting(contentEl)
				.setName(t(locale, "exportFooterLabel"))
				.addText((text) => {
					text.setValue(this.options.footer).onChange((val) => {
						this.options.footer = val;
						this.refreshPreview();
					});
				});
		}

		if (!isPro && this.options.format !== "ics" && (this.options.subtitle.trim() || this.options.footer.trim())) {
			contentEl.createEl("p", {
				cls: "bf-modal-note",
				text: t(locale, "exportBrandingProNote"),
			});
		}

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const submitLabel =
			!isPro && isProFormat(this.options.format)
				? `${t(locale, "proGetKeyButton")} (${t(locale, "proBadge")})`
				: t(locale, "exportSubmit");

		const submitBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: submitLabel,
			attr: { type: "button" },
		});
		submitBtn.addEventListener("click", () => {
			if (!isPro && isProFormat(this.options.format)) {
				this.close();
				this.config.onRequirePro();
				return;
			}
			const finalOptions: ReportExportOptions = isPro
				? {
					...this.options,
					sections: { ...this.sections },
					selectedColumnIds: Array.from(this.selectedColumnIds),
				}
				: {
					...this.options,
					subtitle: "",
					footer: "",
					brandLogoPath: "",
					accentColor: undefined,
					sections: { ...this.sections },
					selectedColumnIds: Array.from(this.selectedColumnIds),
				};
			const chosenDataset = this.getActiveDataset();
			this.close();
			void this.config.onExport(finalOptions, chosenDataset);
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class BulkShiftModal extends Modal {
	private locale: ResolvedLocale;
	private rows: NormalizedRow[];
	private deltaDays = 7;
	private shiftScope: BulkShiftScope = "unfinished";
	private onApply: (deltaDays: number, scope: BulkShiftScope, steps: BulkShiftStep[]) => Promise<void>;

	constructor(
		app: App,
		locale: ResolvedLocale,
		rows: NormalizedRow[],
		onApply: (deltaDays: number, scope: BulkShiftScope, steps: BulkShiftStep[]) => Promise<void>,
	) {
		super(app);
		this.locale = locale;
		this.rows = rows;
		this.onApply = onApply;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");
		this.setTitle(t(this.locale, "bulkShiftTitle"));

		const presets = contentEl.createDiv({ cls: "bf-shift-presets" });
		let numberInputEl: HTMLInputElement | null = null;
		let previewHeadingEl: HTMLElement | null = null;
		let previewListEl: HTMLUListElement | null = null;
		let applyBtnEl: HTMLButtonElement | null = null;
		let currentSteps: BulkShiftStep[] = [];

		const updatePreview = () => {
			currentSteps = computeBulkShiftPlan(this.rows, this.deltaDays, this.shiftScope);
			if (previewHeadingEl) {
				previewHeadingEl.setText(t(this.locale, "bulkShiftPreviewHeading", { count: currentSteps.length }));
			}
			if (previewListEl) {
				previewListEl.empty();
				if (currentSteps.length === 0) {
					previewListEl.createEl("li", { text: t(this.locale, "bulkShiftPreviewEmpty") });
				} else {
					for (const step of currentSteps.slice(0, 8)) {
						const beforeStr = [step.oldStart, step.oldEnd].filter(Boolean).join(" → ");
						const afterStr = [step.newStart, step.newEnd].filter(Boolean).join(" → ");
						previewListEl.createEl("li", { text: `${step.fileName}: ${beforeStr} ⇒ ${afterStr}` });
					}
					if (currentSteps.length > 8) {
						previewListEl.createEl("li", { text: `… +${currentSteps.length - 8}` });
					}
				}
			}
			if (applyBtnEl) {
				applyBtnEl.disabled = currentSteps.length === 0;
			}
		};

		for (const delta of [-14, -7, -1, 1, 7, 14]) {
			const label = delta > 0 ? `+${delta}d` : `${delta}d`;
			const btn = presets.createEl("button", {
				cls: "bf-shift-preset-btn",
				text: label,
				attr: { type: "button" },
			});
			btn.addEventListener("click", () => {
				this.deltaDays = delta;
				if (numberInputEl) {
					numberInputEl.value = String(delta);
				}
				updatePreview();
			});
		}

		const daysSetting = new Setting(contentEl)
			.setName(t(this.locale, "bulkShiftDaysLabel"))
			.setDesc(t(this.locale, "bulkShiftDaysDesc"));
		const daysInput = daysSetting.controlEl.createEl("input", {
			cls: "bf-progress-number",
			type: "number",
			attr: { min: "-365", max: "365", step: "1" },
		});
		daysInput.value = String(this.deltaDays);
		numberInputEl = daysInput;
		daysInput.addEventListener("input", () => {
			const parsed = Number(daysInput.value);
			this.deltaDays = Number.isFinite(parsed) ? Math.max(-365, Math.min(365, Math.round(parsed))) : 0;
			updatePreview();
		});

		new Setting(contentEl)
			.setName(t(this.locale, "bulkShiftScopeLabel"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("all", t(this.locale, "bulkShiftScopeAll"))
					.addOption("unfinished", t(this.locale, "bulkShiftScopeUnfinished"))
					.addOption("planned", t(this.locale, "bulkShiftScopePlanned"))
					.setValue(this.shiftScope)
					.onChange((val) => {
						this.shiftScope = val as BulkShiftScope;
						updatePreview();
					});
			});

		previewHeadingEl = contentEl.createDiv({ cls: "bf-studio-label" });
		previewListEl = contentEl.createEl("ul", { cls: "bf-preview-list" });

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			text: t(this.locale, "exportCancel"),
			attr: { type: "button" },
		});
		cancelBtn.addEventListener("click", () => this.close());

		const applyBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "bulkShiftApply"),
			attr: { type: "button" },
		});
		applyBtnEl = applyBtn;
		applyBtn.addEventListener("click", () => {
			if (currentSteps.length === 0) return;
			const appliedDelta = this.deltaDays;
			const appliedScope = this.shiftScope;
			const appliedSteps = currentSteps;
			this.close();
			void this.onApply(appliedDelta, appliedScope, appliedSteps);
		});

		updatePreview();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class QuickGuideModal extends Modal {
	private locale: ResolvedLocale;

	constructor(app: App, locale: ResolvedLocale) {
		super(app);
		this.locale = locale;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(t(this.locale, "quickGuideTitle"));

		contentEl.createEl("h4", {
			cls: "bf-studio-label",
			text: t(this.locale, "guideSectionTimeline"),
		});
		const tlList = contentEl.createEl("ul", { cls: "bf-pro-list" });
		tlList.createEl("li", { text: t(this.locale, "guideItemDrag") });
		tlList.createEl("li", { text: t(this.locale, "guideItemBoard") });
		tlList.createEl("li", { text: t(this.locale, "guideItemDeps") });
		tlList.createEl("li", { text: t(this.locale, "guideItemCritical") });
		tlList.createEl("li", { text: t(this.locale, "guideItemCascade") });
		tlList.createEl("li", { text: t(this.locale, "guideItemBulkShift") });
		tlList.createEl("li", { text: t(this.locale, "guideItemBaseline") });

		contentEl.createEl("h4", {
			cls: "bf-studio-label",
			text: t(this.locale, "guideSectionViews"),
		});
		const viewList = contentEl.createEl("ul", { cls: "bf-pro-list" });
		viewList.createEl("li", { text: t(this.locale, "guideItemWorkload") });
		viewList.createEl("li", { text: t(this.locale, "guideItemInsights") });
		viewList.createEl("li", { text: t(this.locale, "guideItemStudio") });
		viewList.createEl("li", { text: t(this.locale, "guideItemIcs") });

		const actions = contentEl.createDiv({ cls: "bf-modal-actions" });
		const closeBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "quickGuideClose"),
			attr: { type: "button" },
		});
		closeBtn.addEventListener("click", () => this.close());
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export interface QuickStartModalCallbacks {
	onCreateStarterBase: () => Promise<void>;
	onOpenGuide: () => void;
	onOpenSettings: () => void;
}

export class QuickStartModal extends Modal {
	private locale: ResolvedLocale;
	private callbacks: QuickStartModalCallbacks;

	constructor(app: App, locale: ResolvedLocale, callbacks: QuickStartModalCallbacks) {
		super(app);
		this.locale = locale;
		this.callbacks = callbacks;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("bf-modal");

		this.setTitle(t(this.locale, "quickStartTitle"));
		contentEl.createEl("p", {
			cls: "bf-modal-lead",
			text: t(this.locale, "quickStartLead"),
		});

		const actions = contentEl.createDiv({ cls: "bf-modal-actions bf-modal-actions-split" });
		const left = actions.createDiv({ cls: "bf-modal-actions-right" });
		const guideBtn = left.createEl("button", {
			text: t(this.locale, "quickStartOpenGuide"),
			attr: { type: "button" },
		});
		guideBtn.addEventListener("click", () => {
			this.close();
			this.callbacks.onOpenGuide();
		});

		const settingsBtn = left.createEl("button", {
			text: t(this.locale, "quickStartOpenSettings"),
			attr: { type: "button" },
		});
		settingsBtn.addEventListener("click", () => {
			this.close();
			this.callbacks.onOpenSettings();
		});

		const createBtn = actions.createEl("button", {
			cls: "mod-cta",
			text: t(this.locale, "settingQuickStartBtn"),
			attr: { type: "button" },
		});
		createBtn.addEventListener("click", () => {
			this.close();
			void this.callbacks.onCreateStarterBase();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
