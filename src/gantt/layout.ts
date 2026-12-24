import type {
	GanttBar,
	GanttDependencyArrow,
	GanttLayout,
	GanttSummaryKpis,
	GanttTick,
	GanttWeekendBand,
	NormalizedDataset,
	NormalizedRow,
	PriorityTone,
	ResolvedLocale,
	ZoomScale,
} from "../types";
import { t } from "../i18n";
import {
	addUtcDays,
	classifyStatusTone,
	diffUtcDays,
	normalizeToUtcDay,
	toUtcDate,
} from "./date-parser";
import { computeCriticalPath, resolveDependencyGraph } from "./dependencies";
import { detectCanonicalPriority } from "./schedule-validation";

const MAX_TIMELINE_ROWS = 250;
const LABEL_COL_WIDTH = 240;
const HEADER_HEIGHT = 52;
const ROW_HEIGHT = 36;
const GROUP_HEADER_HEIGHT = 28;
const BAR_HEIGHT = 20;
const BOTTOM_PADDING = 24;

const SHORT_MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SHORT_MONTHS_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export interface LayoutOptions {
	scale: ZoomScale;
	locale: ResolvedLocale;
	highlightOverdue: boolean;
	showWeekends?: boolean;
	today?: Date;
	maxRows?: number;
}

function getShortMonth(date: Date, locale: ResolvedLocale): string {
	const arr = locale === "es" ? SHORT_MONTHS_ES : SHORT_MONTHS_EN;
	return arr[date.getUTCMonth()] ?? "";
}

function getIsoWeekNumber(date: Date): number {
	const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
	const dayNum = target.getUTCDay() || 7;
	target.setUTCDate(target.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
	return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export function getPixelsPerDay(scale: ZoomScale): number {
	switch (scale) {
		case "day":
			return 34;
		case "week":
			return 18;
		case "month":
			return 7.5;
		case "quarter":
			return 3.2;
		case "year":
			return 1.25;
	}
}

function startOfScaleWindow(date: Date, scale: ZoomScale): Date {
	if (scale === "day") {
		return addUtcDays(date, -2);
	}
	if (scale === "week") {
		const day = date.getUTCDay() || 7;
		return addUtcDays(date, -(day - 1) - 7);
	}
	if (scale === "month") {
		return toUtcDate(date.getUTCFullYear(), date.getUTCMonth(), 1) ?? date;
	}
	if (scale === "quarter") {
		const qStartMonth = Math.floor(date.getUTCMonth() / 3) * 3;
		return toUtcDate(date.getUTCFullYear(), qStartMonth, 1) ?? date;
	}
	return toUtcDate(date.getUTCFullYear(), 0, 1) ?? date;
}

function endOfScaleWindow(date: Date, scale: ZoomScale): Date {
	if (scale === "day") {
		return addUtcDays(date, 4);
	}
	if (scale === "week") {
		const day = date.getUTCDay() || 7;
		return addUtcDays(date, 7 - day + 7);
	}
	if (scale === "month") {
		const nextMonth = date.getUTCMonth() + 1;
		const year = date.getUTCFullYear() + Math.floor(nextMonth / 12);
		const month = nextMonth % 12;
		const lastDay = addUtcDays(toUtcDate(year, month, 1) ?? date, -1);
		return addUtcDays(lastDay, 7);
	}
	if (scale === "quarter") {
		const qEndMonth = Math.floor(date.getUTCMonth() / 3) * 3 + 3;
		const year = date.getUTCFullYear() + Math.floor(qEndMonth / 12);
		const month = qEndMonth % 12;
		return toUtcDate(year, month, 1) ?? addUtcDays(date, 30);
	}
	return toUtcDate(date.getUTCFullYear() + 1, 0, 1) ?? addUtcDays(date, 180);
}

function buildWeekendBands(
	minDate: Date,
	maxDate: Date,
	scale: ZoomScale,
	pxPerDay: number,
): GanttWeekendBand[] {
	if (scale !== "day" && scale !== "week") {
		return [];
	}
	const bands: GanttWeekendBand[] = [];
	const totalDays = Math.max(0, diffUtcDays(minDate, maxDate));
	for (let i = 0; i <= totalDays; i += 1) {
		const cursor = addUtcDays(minDate, i);
		const dow = cursor.getUTCDay();
		if (dow === 6) {
			const span = i + 1 <= totalDays ? 2 : 1;
			bands.push({
				x: Math.round(i * pxPerDay),
				width: Math.max(1, Math.round(span * pxPerDay)),
			});
			i += 1;
		} else if (dow === 0) {
			bands.push({
				x: Math.round(i * pxPerDay),
				width: Math.max(1, Math.round(pxPerDay)),
			});
		}
	}
	return bands;
}

function buildTicks(
	minDate: Date,
	maxDate: Date,
	scale: ZoomScale,
	locale: ResolvedLocale,
	pxPerDay: number,
): GanttTick[] {
	const ticks: GanttTick[] = [];
	let cursor = new Date(minDate.getTime());

	if (scale === "day") {
		while (cursor.getTime() <= maxDate.getTime()) {
			const x = diffUtcDays(minDate, cursor) * pxPerDay;
			ticks.push({
				label: `${cursor.getUTCDate()}`,
				subLabel: `${getShortMonth(cursor, locale)}`,
				x,
				width: pxPerDay,
				date: new Date(cursor.getTime()),
				isMajor: cursor.getUTCDate() === 1 || cursor.getUTCDay() === 1,
			});
			cursor = addUtcDays(cursor, 1);
		}
		return ticks;
	}

	if (scale === "week") {
		while (cursor.getTime() <= maxDate.getTime()) {
			const x = diffUtcDays(minDate, cursor) * pxPerDay;
			const wk = getIsoWeekNumber(cursor);
			const nextCursor = addUtcDays(cursor, 7);
			ticks.push({
				label: `W${wk}`,
				subLabel: `${cursor.getUTCDate()} ${getShortMonth(cursor, locale)}`,
				x,
				width: 7 * pxPerDay,
				date: new Date(cursor.getTime()),
				isMajor: cursor.getUTCDate() <= 7,
			});
			cursor = nextCursor;
		}
		return ticks;
	}

	if (scale === "month") {
		while (cursor.getTime() <= maxDate.getTime()) {
			const y = cursor.getUTCFullYear();
			const m = cursor.getUTCMonth();
			const nextY = m === 11 ? y + 1 : y;
			const nextM = m === 11 ? 0 : m + 1;
			const nextCursor = toUtcDate(nextY, nextM, 1) ?? addUtcDays(cursor, 30);
			const days = Math.max(1, diffUtcDays(cursor, nextCursor));
			const x = diffUtcDays(minDate, cursor) * pxPerDay;
			ticks.push({
				label: getShortMonth(cursor, locale),
				subLabel: String(y),
				x,
				width: days * pxPerDay,
				date: new Date(cursor.getTime()),
				isMajor: m === 0,
			});
			cursor = nextCursor;
		}
		return ticks;
	}

	if (scale === "quarter") {
		while (cursor.getTime() <= maxDate.getTime()) {
			const y = cursor.getUTCFullYear();
			const q = Math.floor(cursor.getUTCMonth() / 3);
			const nextQStartMonth = (q + 1) * 3;
			const nextY = nextQStartMonth >= 12 ? y + 1 : y;
			const nextM = nextQStartMonth % 12;
			const nextCursor = toUtcDate(nextY, nextM, 1) ?? addUtcDays(cursor, 91);
			const days = Math.max(1, diffUtcDays(cursor, nextCursor));
			const x = diffUtcDays(minDate, cursor) * pxPerDay;
			ticks.push({
				label: `Q${q + 1}`,
				subLabel: String(y),
				x,
				width: days * pxPerDay,
				date: new Date(cursor.getTime()),
				isMajor: q === 0,
			});
			cursor = nextCursor;
		}
		return ticks;
	}

	// Year scale: semi-annual ticks labeled cleanly by year + H1/H2
	while (cursor.getTime() <= maxDate.getTime()) {
		const y = cursor.getUTCFullYear();
		const m = cursor.getUTCMonth();
		const isH1 = m < 6;
		const nextCursor = isH1
			? (toUtcDate(y, 6, 1) ?? addUtcDays(cursor, 182))
			: (toUtcDate(y + 1, 0, 1) ?? addUtcDays(cursor, 183));
		const days = Math.max(1, diffUtcDays(cursor, nextCursor));
		const x = diffUtcDays(minDate, cursor) * pxPerDay;
		ticks.push({
			label: isH1 ? "H1" : "H2",
			subLabel: String(y),
			x,
			width: days * pxPerDay,
			date: new Date(cursor.getTime()),
			isMajor: isH1,
		});
		cursor = nextCursor;
	}
	return ticks;
}

export function resolveRowDates(row: NormalizedRow): {
	startDate: Date;
	endDate: Date;
	isMilestone: boolean;
} | null {
	const s = row.startDate ? normalizeToUtcDay(row.startDate) : null;
	const e = row.endDate ? normalizeToUtcDay(row.endDate) : null;

	if (!s && !e) {
		return null;
	}
	if (s && !e) {
		return { startDate: s, endDate: s, isMilestone: true };
	}
	if (!s && e) {
		return { startDate: e, endDate: e, isMilestone: true };
	}
	if (s && e) {
		if (s.getTime() > e.getTime()) {
			return { startDate: e, endDate: s, isMilestone: false };
		}
		return { startDate: s, endDate: e, isMilestone: row.isMilestone || s.getTime() === e.getTime() };
	}
	return null;
}

export function computeSummaryKpis(
	dataset: NormalizedDataset,
	today: Date,
	highlightOverdue: boolean,
): GanttSummaryKpis {
	let scheduledItems = 0;
	let completedItems = 0;
	let inProgressItems = 0;
	let blockedItems = 0;
	let overdueItems = 0;
	let progressSum = 0;
	let progressCount = 0;
	let earliestDate: Date | null = null;
	let latestDate: Date | null = null;

	for (const row of dataset.rows) {
		const resolved = resolveRowDates(row);
		if (resolved) {
			scheduledItems += 1;
			if (!earliestDate || resolved.startDate.getTime() < earliestDate.getTime()) {
				earliestDate = resolved.startDate;
			}
			if (!latestDate || resolved.endDate.getTime() > latestDate.getTime()) {
				latestDate = resolved.endDate;
			}
		}

		const tone = classifyStatusTone(
			row.status,
			row.progress,
			resolved ? resolved.endDate : null,
			today,
			highlightOverdue,
		);
		if (tone === "done") {
			completedItems += 1;
		} else if (tone === "in-progress") {
			inProgressItems += 1;
		} else if (tone === "blocked") {
			blockedItems += 1;
		} else if (tone === "overdue") {
			overdueItems += 1;
		}

		if (tone === "done") {
			progressSum += 100;
			progressCount += 1;
		} else if (row.progress !== null) {
			progressSum += row.progress;
			progressCount += 1;
		}
	}

	return {
		totalItems: dataset.rows.length,
		scheduledItems,
		unscheduledItems: dataset.rows.length - scheduledItems,
		completedItems,
		inProgressItems,
		blockedItems,
		overdueItems,
		averageProgress: progressCount > 0 ? Math.round(progressSum / progressCount) : 0,
		earliestDate,
		latestDate,
	};
}

export function buildGanttLayout(
	dataset: NormalizedDataset,
	options: LayoutOptions,
): GanttLayout {
	const todayDate = normalizeToUtcDay(options.today ?? new Date());
	const kpis = computeSummaryKpis(dataset, todayDate, options.highlightOverdue);
	const maxRows = options.maxRows ?? MAX_TIMELINE_ROWS;
	const showWeekends = options.showWeekends !== false;

	const graph = resolveDependencyGraph(dataset.rows);
	const criticalMap = computeCriticalPath(dataset.rows, graph.edges, graph.cyclicPaths);

	const scheduled: Array<{
		rowIndex: number;
		row: NormalizedRow;
		startDate: Date;
		endDate: Date;
		isMilestone: boolean;
	}> = [];

	dataset.rows.forEach((row, rowIndex) => {
		const resolved = resolveRowDates(row);
		if (resolved) {
			scheduled.push({
				rowIndex,
				row,
				startDate: resolved.startDate,
				endDate: resolved.endDate,
				isMilestone: resolved.isMilestone,
			});
		}
	});

	const truncatedCount = Math.max(0, scheduled.length - maxRows);
	const visible = scheduled.slice(0, maxRows);

	let rawMin = visible[0]?.startDate ?? addUtcDays(todayDate, -7);
	let rawMax = visible[0]?.endDate ?? addUtcDays(todayDate, 21);

	for (const item of visible) {
		if (item.startDate.getTime() < rawMin.getTime()) {
			rawMin = item.startDate;
		}
		if (item.endDate.getTime() > rawMax.getTime()) {
			rawMax = item.endDate;
		}
		if (item.row.baselineStart) {
			const bs = normalizeToUtcDay(item.row.baselineStart);
			if (bs.getTime() < rawMin.getTime()) {
				rawMin = bs;
			}
		}
		if (item.row.baselineEnd) {
			const be = normalizeToUtcDay(item.row.baselineEnd);
			if (be.getTime() > rawMax.getTime()) {
				rawMax = be;
			}
		}
	}

	const minDate = startOfScaleWindow(rawMin, options.scale);
	let maxDate = endOfScaleWindow(rawMax, options.scale);

	const minRangeDays =
		options.scale === "day"
			? 14
			: options.scale === "week"
				? 28
				: options.scale === "month"
					? 60
					: options.scale === "quarter"
						? 120
						: 365;
	if (diffUtcDays(minDate, maxDate) < minRangeDays) {
		maxDate = addUtcDays(minDate, minRangeDays);
	}

	const pxPerDay = getPixelsPerDay(options.scale);
	const ticks = buildTicks(minDate, maxDate, options.scale, options.locale, pxPerDay);
	const weekendBands = showWeekends ? buildWeekendBands(minDate, maxDate, options.scale, pxPerDay) : [];
	const totalDays = Math.max(1, diffUtcDays(minDate, maxDate) + 1);
	const timelineWidth = Math.max(520, Math.round(totalDays * pxPerDay));

	const hasNamedGroups = dataset.groups.length > 1 || (dataset.groups.length === 1 && dataset.groups[0] !== "");
	const groupMap = new Map<string, typeof visible>();
	for (const item of visible) {
		const key = hasNamedGroups ? (item.row.groupKey || t(options.locale, "ungroupedLabel")) : "";
		const bucket = groupMap.get(key) ?? [];
		bucket.push(item);
		groupMap.set(key, bucket);
	}

	const bars: GanttBar[] = [];
	const barIndexByPath = new Map<string, number>();
	const groupHeaders: Array<{ label: string; y: number; count: number }> = [];
	let currentY = HEADER_HEIGHT;
	let hasAnyBaseline = false;
	let criticalCount = 0;

	for (const [groupLabel, items] of groupMap.entries()) {
		if (groupLabel) {
			groupHeaders.push({ label: groupLabel, y: currentY, count: items.length });
			currentY += GROUP_HEADER_HEIGHT;
		}
		for (const item of items) {
			const statusTone = classifyStatusTone(
				item.row.status,
				item.row.progress,
				item.endDate,
				todayDate,
				options.highlightOverdue,
			);
			const durationDays = Math.max(1, diffUtcDays(item.startDate, item.endDate) + 1);
			const offsetDays = diffUtcDays(minDate, item.startDate);
			const x = LABEL_COL_WIDTH + Math.round(offsetDays * pxPerDay);
			const barWidth = item.isMilestone
				? 16
				: Math.max(14, Math.round(durationDays * pxPerDay));
			const progress = statusTone === "done" ? 100 : (item.row.progress ?? 0);
			const progressWidth = item.isMilestone
				? 0
				: Math.round((barWidth * progress) / 100);
			const y = currentY + Math.round((ROW_HEIGHT - BAR_HEIGHT) / 2);

			const rawPriority = (item.row.priority ?? "").trim();
			let priorityTone: PriorityTone = "";
			if (rawPriority) {
				const detected = detectCanonicalPriority(rawPriority);
				priorityTone =
					detected === "high" || detected === "medium" || detected === "low"
						? detected
						: "custom";
			}
			const rawOwner = (item.row.owner ?? "").trim();

			const cp = criticalMap.get(item.row.filePath);
			const isCritical = Boolean(cp?.isCritical);
			if (isCritical) {
				criticalCount += 1;
			}

			// Baseline ghost bar calculation
			let baselineStart = item.row.baselineStart ? normalizeToUtcDay(item.row.baselineStart) : null;
			let baselineEnd = item.row.baselineEnd ? normalizeToUtcDay(item.row.baselineEnd) : null;
			if (baselineStart && !baselineEnd) {
				baselineEnd = baselineStart;
			} else if (!baselineStart && baselineEnd) {
				baselineStart = baselineEnd;
			} else if (baselineStart && baselineEnd && baselineStart.getTime() > baselineEnd.getTime()) {
				const tmp = baselineStart;
				baselineStart = baselineEnd;
				baselineEnd = tmp;
			}

			let baselineX: number | null = null;
			let baselineWidth: number | null = null;
			let varianceDays: number | null = null;
			if (baselineStart && baselineEnd) {
				hasAnyBaseline = true;
				const baseOffset = diffUtcDays(minDate, baselineStart);
				const baseDur = Math.max(1, diffUtcDays(baselineStart, baselineEnd) + 1);
				baselineX = LABEL_COL_WIDTH + Math.round(baseOffset * pxPerDay);
				baselineWidth = Math.max(8, Math.round(baseDur * pxPerDay));
				varianceDays = diffUtcDays(baselineEnd, item.endDate);
			}

			const barIdx = bars.length;
			barIndexByPath.set(item.row.filePath, barIdx);

			bars.push({
				rowIndex: item.rowIndex,
				filePath: item.row.filePath,
				label: item.row.fileName,
				groupKey: groupLabel,
				status: item.row.status,
				statusTone,
				priority: rawPriority,
				priorityTone,
				owner: rawOwner,
				dependsOn: graph.resolvedByTarget.get(item.row.filePath) ?? [],
				isCritical,
				slackDays: cp?.slackDays,
				baselineStart,
				baselineEnd,
				baselineX,
				baselineWidth,
				varianceDays,
				startDate: item.startDate,
				endDate: item.endDate,
				durationDays,
				progress,
				isMilestone: item.isMilestone,
				isOverdue: statusTone === "overdue",
				x,
				y,
				width: barWidth,
				height: BAR_HEIGHT,
				progressWidth,
			});

			currentY += ROW_HEIGHT;
		}
	}

	const dependencies: GanttDependencyArrow[] = [];
	let conflictCount = 0;
	for (const edge of graph.edges) {
		const fromIndex = barIndexByPath.get(edge.fromPath);
		const toIndex = barIndexByPath.get(edge.toPath);
		if (fromIndex === undefined || toIndex === undefined) {
			continue;
		}
		const fromCritical = criticalMap.get(edge.fromPath)?.isCritical ?? false;
		const toCritical = criticalMap.get(edge.toPath)?.isCritical ?? false;
		if (edge.isConflict) {
			conflictCount += 1;
		}
		dependencies.push({
			fromFilePath: edge.fromPath,
			toFilePath: edge.toPath,
			fromIndex,
			toIndex,
			isConflict: edge.isConflict,
			isCritical: fromCritical && toCritical,
		});
	}

	const todayOffset = diffUtcDays(minDate, todayDate);
	const todayX =
		todayOffset >= 0 && todayOffset <= totalDays
			? LABEL_COL_WIDTH + Math.round(todayOffset * pxPerDay)
			: null;

	return {
		scale: options.scale,
		pxPerDay,
		minDate,
		maxDate,
		todayDate,
		todayX,
		labelColumnWidth: LABEL_COL_WIDTH,
		headerHeight: HEADER_HEIGHT,
		rowHeight: ROW_HEIGHT,
		timelineWidth,
		totalWidth: LABEL_COL_WIDTH + timelineWidth,
		totalHeight: Math.max(HEADER_HEIGHT + 64, currentY + BOTTOM_PADDING),
		ticks,
		weekendBands,
		dependencies,
		bars,
		groupHeaders,
		kpis,
		truncatedCount,
		conflictCount,
		criticalCount,
		hasAnyBaseline,
		cycles: graph.cycles,
	};
}
