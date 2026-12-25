export type PluginLanguage = "auto" | "en" | "es";
export type ResolvedLocale = "en" | "es";
export type ZoomScale = "day" | "week" | "month" | "quarter" | "year";
export type ReportTheme = "slate" | "minimal" | "editorial";
export type PdfPageSize = "a4" | "letter";
export type PdfOrientation = "landscape" | "portrait";
export type ExportFormat = "csv" | "markdown" | "pdf" | "xlsx" | "html" | "svg" | "png" | "ics";
export type StatusTone = "done" | "in-progress" | "blocked" | "overdue" | "planned";
export type PriorityTone = "high" | "medium" | "low" | "custom" | "";
export type ViewSubTab = "timeline" | "board" | "workload" | "insights";
export type ReportTemplate = "executive" | "risk-audit" | "full-roadmap";

export interface ReportSectionsConfig {
	includeKpis: boolean;
	includeGantt: boolean;
	includeWorkload: boolean;
	includeRisks: boolean;
	includeTable: boolean;
}

export const DEFAULT_REPORT_SECTIONS: Record<ReportTemplate, ReportSectionsConfig> = {
	executive: {
		includeKpis: true,
		includeGantt: true,
		includeWorkload: false,
		includeRisks: true,
		includeTable: true,
	},
	"risk-audit": {
		includeKpis: true,
		includeGantt: true,
		includeWorkload: true,
		includeRisks: true,
		includeTable: false,
	},
	"full-roadmap": {
		includeKpis: true,
		includeGantt: true,
		includeWorkload: true,
		includeRisks: true,
		includeTable: true,
	},
};

export interface BasesFolioSettings {
	language: PluginLanguage;
	exportFolder: string;
	defaultReportTheme: ReportTheme;
	defaultPdfPageSize: PdfPageSize;
	defaultPdfOrientation: PdfOrientation;
	brandTitle: string;
	brandSubtitle: string;
	brandFooter: string;
	brandLogoPath: string;
	brandAccentColor: string;
	workloadCapacityThreshold: number;
	showWeekends: boolean;
	csvIncludeBom: boolean;
	csvSanitizeFormulas: boolean;
	autoSyncScheduleFields: boolean;
	checkoutUrl: string;
	licenseKey: string;
}

export const DEFAULT_SETTINGS: BasesFolioSettings = {
	language: "auto",
	exportFolder: "Exports/Bases Folio",
	defaultReportTheme: "slate",
	defaultPdfPageSize: "a4",
	defaultPdfOrientation: "landscape",
	brandTitle: "",
	brandSubtitle: "",
	brandFooter: "",
	brandLogoPath: "",
	brandAccentColor: "#4f46e5",
	workloadCapacityThreshold: 2,
	showWeekends: true,
	csvIncludeBom: true,
	csvSanitizeFormulas: true,
	autoSyncScheduleFields: true,
	checkoutUrl: "https://www.patreon.com/basesfolio/shop",
	licenseKey: "",
};

export interface ColumnDef {
	id: string;
	label: string;
}

export type CellScalar = string | number | boolean | null;

export interface NormalizedRow {
	filePath: string;
	fileName: string;
	groupKey: string;
	values: Record<string, string>;
	rawValues: Record<string, CellScalar>;
	startDate: Date | null;
	endDate: Date | null;
	progress: number | null;
	status: string;
	priority?: string;
	owner?: string;
	assignees?: string[];
	dependsOn?: string[];
	baselineStart?: Date | null;
	baselineEnd?: Date | null;
	isMilestone: boolean;
}

export interface NormalizedDataset {
	title: string;
	baseName: string;
	columns: ColumnDef[];
	rows: NormalizedRow[];
	groups: string[];
	generatedAt: Date;
	startDateProp?: string | null;
	endDateProp?: string | null;
	statusProp?: string | null;
	progressProp?: string | null;
	priorityProp?: string | null;
	ownerProp?: string | null;
	dependsOnProp?: string | null;
	baselineStartProp?: string | null;
	baselineEndProp?: string | null;
}

export interface PdfJpegImage {
	bytes: Uint8Array;
	width: number;
	height: number;
}

export interface ReportExportOptions {
	format: ExportFormat;
	title: string;
	subtitle: string;
	footer: string;
	theme: ReportTheme;
	pageSize: PdfPageSize;
	orientation: PdfOrientation;
	zoomScale: ZoomScale;
	highlightOverdue: boolean;
	csvIncludeBom: boolean;
	csvSanitizeFormulas: boolean;
	locale: ResolvedLocale;
	today?: Date;
	template?: ReportTemplate;
	sections?: ReportSectionsConfig;
	selectedColumnIds?: string[];
	accentColor?: string;
	brandLogoPath?: string;
	logoDataUrl?: string;
	logoJpeg?: PdfJpegImage | null;
	showDependencies?: boolean;
	showCriticalPath?: boolean;
	showBaseline?: boolean;
	showWeekends?: boolean;
	workloadCapacityThreshold?: number;
}

export interface GanttTick {
	label: string;
	subLabel?: string;
	x: number;
	width: number;
	date: Date;
	isMajor?: boolean;
}

export interface GanttWeekendBand {
	x: number;
	width: number;
}

export interface GanttDependencyArrow {
	fromFilePath: string;
	toFilePath: string;
	fromIndex: number;
	toIndex: number;
	isConflict: boolean;
	isCritical: boolean;
}

export interface GanttBar {
	rowIndex: number;
	filePath: string;
	label: string;
	groupKey: string;
	status: string;
	statusTone: StatusTone;
	priority?: string;
	priorityTone?: PriorityTone;
	owner?: string;
	dependsOn?: string[];
	isCritical?: boolean;
	slackDays?: number;
	baselineStart?: Date | null;
	baselineEnd?: Date | null;
	baselineX?: number | null;
	baselineWidth?: number | null;
	varianceDays?: number | null;
	startDate: Date;
	endDate: Date;
	durationDays: number;
	progress: number;
	isMilestone: boolean;
	isOverdue: boolean;
	x: number;
	y: number;
	width: number;
	height: number;
	progressWidth: number;
}

export interface GanttSummaryKpis {
	totalItems: number;
	scheduledItems: number;
	unscheduledItems: number;
	completedItems: number;
	inProgressItems: number;
	blockedItems: number;
	overdueItems: number;
	averageProgress: number;
	earliestDate: Date | null;
	latestDate: Date | null;
}

export interface GanttLayout {
	scale: ZoomScale;
	pxPerDay: number;
	minDate: Date;
	maxDate: Date;
	todayDate: Date;
	todayX: number | null;
	labelColumnWidth: number;
	headerHeight: number;
	rowHeight: number;
	timelineWidth: number;
	totalWidth: number;
	totalHeight: number;
	ticks: GanttTick[];
	weekendBands: GanttWeekendBand[];
	dependencies: GanttDependencyArrow[];
	bars: GanttBar[];
	groupHeaders: Array<{ label: string; y: number; count: number }>;
	kpis: GanttSummaryKpis;
	truncatedCount: number;
	conflictCount: number;
	criticalCount: number;
	hasAnyBaseline: boolean;
	cycles: string[][];
}

export const BASES_FOLIO_VIEW_TYPE = "bases-folio-timeline";

export function isProFormat(format: ExportFormat): boolean {
	return (
		format === "pdf" ||
		format === "xlsx" ||
		format === "html" ||
		format === "svg" ||
		format === "png" ||
		format === "ics"
	);
}

export function isProZoomScale(scale: ZoomScale): boolean {
	return scale === "day" || scale === "quarter" || scale === "year";
}

export function normalizeHexColor(input: string | undefined, fallback = "#4f46e5"): string {
	const raw = (input ?? "").trim();
	if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
		return raw.toLowerCase();
	}
	if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
		const r = raw[1] ?? "4";
		const g = raw[2] ?? "f";
		const b = raw[3] ?? "4";
		return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
	}
	return fallback;
}
