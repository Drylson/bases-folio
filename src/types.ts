export type PluginLanguage = "auto" | "en" | "es";
export type ResolvedLocale = "en" | "es";
export type ZoomScale = "day" | "week" | "month" | "quarter";
export type ReportTheme = "slate" | "minimal" | "editorial";
export type PdfPageSize = "a4" | "letter";
export type PdfOrientation = "landscape" | "portrait";
export type ExportFormat = "csv" | "markdown" | "pdf" | "xlsx" | "html" | "svg";
export type StatusTone = "done" | "in-progress" | "blocked" | "overdue" | "planned";
export type PriorityTone = "high" | "medium" | "low" | "custom" | "";

export interface BasesFolioSettings {
	language: PluginLanguage;
	exportFolder: string;
	defaultReportTheme: ReportTheme;
	defaultPdfPageSize: PdfPageSize;
	defaultPdfOrientation: PdfOrientation;
	brandTitle: string;
	brandSubtitle: string;
	brandFooter: string;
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
}

export interface GanttTick {
	label: string;
	subLabel?: string;
	x: number;
	width: number;
	date: Date;
	isMajor?: boolean;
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
	bars: GanttBar[];
	groupHeaders: Array<{ label: string; y: number; count: number }>;
	kpis: GanttSummaryKpis;
	truncatedCount: number;
}

export const BASES_FOLIO_VIEW_TYPE = "bases-folio-timeline";

export function isProFormat(format: ExportFormat): boolean {
	return format === "pdf" || format === "xlsx" || format === "html" || format === "svg";
}

export function isProZoomScale(scale: ZoomScale): boolean {
	return scale === "day" || scale === "quarter";
}
