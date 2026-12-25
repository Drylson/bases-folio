import type { NormalizedDataset, ResolvedLocale } from "../types";
import { t } from "../i18n";
import {
	addUtcDays,
	classifyStatusTone,
	diffUtcDays,
	formatIsoDate,
	normalizeToUtcDay,
	toUtcDate,
} from "./date-parser";
import { parseAssigneesRaw } from "./schedule-validation";

const SHORT_MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SHORT_MONTHS_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export interface WorkloadBucket {
	label: string;
	subLabel: string;
	start: Date;
	end: Date;
	startIso: string;
	endIso: string;
}

export interface WorkloadTaskRef {
	filePath: string;
	fileName: string;
	startIso: string;
	endIso: string;
}

export interface WorkloadCell {
	taskCount: number;
	peakConcurrent: number;
	isOverloaded: boolean;
	tasks: WorkloadTaskRef[];
}

export interface WorkloadOwnerRow {
	owner: string;
	total: number;
	active: number;
	completed: number;
	overdue: number;
	peakLoad: number;
	overloadedBuckets: number;
	cells: WorkloadCell[];
}

export interface WorkloadSummary {
	mode: "week" | "month";
	capacityThreshold: number;
	buckets: WorkloadBucket[];
	owners: WorkloadOwnerRow[];
	overloadedOwners: string[];
}

function getIsoWeekNumber(date: Date): number {
	const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
	const dayNum = target.getUTCDay() || 7;
	target.setUTCDate(target.getUTCDate() + 4 - dayNum);
	const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
	return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

function shortMonth(date: Date, locale: ResolvedLocale): string {
	const arr = locale === "es" ? SHORT_MONTHS_ES : SHORT_MONTHS_EN;
	return arr[date.getUTCMonth()] ?? "";
}

function resolveRowRange(startDate: Date | null, endDate: Date | null): { start: Date; end: Date } | null {
	const s = startDate ? normalizeToUtcDay(startDate) : null;
	const e = endDate ? normalizeToUtcDay(endDate) : null;
	if (!s && !e) {
		return null;
	}
	if (s && !e) {
		return { start: s, end: s };
	}
	if (!s && e) {
		return { start: e, end: e };
	}
	if (s && e) {
		return s.getTime() <= e.getTime() ? { start: s, end: e } : { start: e, end: s };
	}
	return null;
}

function buildBuckets(
	minDate: Date,
	maxDate: Date,
	locale: ResolvedLocale,
): { mode: "week" | "month"; buckets: WorkloadBucket[] } {
	const totalDays = Math.max(1, diffUtcDays(minDate, maxDate) + 1);
	const approxWeeks = Math.ceil(totalDays / 7);

	if (approxWeeks <= 16) {
		const buckets: WorkloadBucket[] = [];
		const dayOfWeek = minDate.getUTCDay() || 7;
		let cursor = addUtcDays(minDate, -(dayOfWeek - 1));
		while (cursor.getTime() <= maxDate.getTime() && buckets.length < 24) {
			const end = addUtcDays(cursor, 6);
			buckets.push({
				label: `W${getIsoWeekNumber(cursor)}`,
				subLabel: `${cursor.getUTCDate()} ${shortMonth(cursor, locale)}`,
				start: cursor,
				end,
				startIso: formatIsoDate(cursor),
				endIso: formatIsoDate(end),
			});
			cursor = addUtcDays(cursor, 7);
		}
		return { mode: "week", buckets };
	}

	const buckets: WorkloadBucket[] = [];
	let cursor = toUtcDate(minDate.getUTCFullYear(), minDate.getUTCMonth(), 1) ?? minDate;
	while (cursor.getTime() <= maxDate.getTime() && buckets.length < 24) {
		const y = cursor.getUTCFullYear();
		const m = cursor.getUTCMonth();
		const nextY = m === 11 ? y + 1 : y;
		const nextM = m === 11 ? 0 : m + 1;
		const nextStart = toUtcDate(nextY, nextM, 1) ?? addUtcDays(cursor, 30);
		const end = addUtcDays(nextStart, -1);
		buckets.push({
			label: shortMonth(cursor, locale),
			subLabel: String(y),
			start: cursor,
			end,
			startIso: formatIsoDate(cursor),
			endIso: formatIsoDate(end),
		});
		cursor = nextStart;
	}
	return { mode: "month", buckets };
}

function computePeakConcurrentInBucket(
	tasks: Array<{ start: Date; end: Date }>,
	bucketStart: Date,
	bucketEnd: Date,
): number {
	const days = Math.max(0, diffUtcDays(bucketStart, bucketEnd));
	let peak = 0;
	for (let d = 0; d <= days; d += 1) {
		const dayMs = addUtcDays(bucketStart, d).getTime();
		let count = 0;
		for (const task of tasks) {
			if (task.start.getTime() <= dayMs && task.end.getTime() >= dayMs) {
				count += 1;
			}
		}
		if (count > peak) {
			peak = count;
		}
	}
	return peak;
}

/**
 * Computes per-assignee workload capacity across weekly or monthly buckets.
 * Multi-assignee tasks credit every assigned person. Completed tasks are
 * tracked in totals but excluded from active overload load.
 */
export function computeWorkloadSummary(
	dataset: NormalizedDataset,
	options: { capacityThreshold: number; locale: ResolvedLocale; today?: Date },
): WorkloadSummary {
	const rawThreshold = options.capacityThreshold;
	const threshold =
		rawThreshold === 0
			? 0
			: Math.max(1, Math.min(20, Math.round(Number.isFinite(rawThreshold) ? rawThreshold : 2)));
	const today = normalizeToUtcDay(options.today ?? new Date());
	const unassignedLabel = t(options.locale, "workloadUnassigned");

	interface OwnerTaskItem {
		filePath: string;
		fileName: string;
		start: Date | null;
		end: Date | null;
		isDone: boolean;
		isOverdue: boolean;
	}

	const ownerMap = new Map<string, OwnerTaskItem[]>();
	let minDate: Date | null = null;
	let maxDate: Date | null = null;

	for (const row of dataset.rows) {
		const parsedAssignees = parseAssigneesRaw(
			row.assignees && row.assignees.length > 0 ? row.assignees : row.owner,
		);
		const assigneeNames = parsedAssignees.length > 0 ? parsedAssignees : [unassignedLabel];
		const range = resolveRowRange(row.startDate, row.endDate);
		const tone = classifyStatusTone(
			row.status,
			row.progress,
			range ? range.end : null,
			today,
			true,
		);
		const isDone = tone === "done";
		const isOverdue = tone === "overdue";

		if (range) {
			if (!minDate || range.start.getTime() < minDate.getTime()) {
				minDate = range.start;
			}
			if (!maxDate || range.end.getTime() > maxDate.getTime()) {
				maxDate = range.end;
			}
		}

		const taskEntry: OwnerTaskItem = {
			filePath: row.filePath,
			fileName: row.fileName,
			start: range?.start ?? null,
			end: range?.end ?? null,
			isDone,
			isOverdue,
		};

		for (const personName of assigneeNames) {
			const bucket = ownerMap.get(personName) ?? [];
			bucket.push(taskEntry);
			ownerMap.set(personName, bucket);
		}
	}

	const rangeStart = minDate ?? today;
	const rangeEnd = maxDate ?? addUtcDays(today, 27);
	const { mode, buckets } = buildBuckets(rangeStart, rangeEnd, options.locale);

	const owners: WorkloadOwnerRow[] = [];
	const overloadedOwners: string[] = [];

	const sortedNames = Array.from(ownerMap.keys()).sort((a, b) => {
		if (a === unassignedLabel) return 1;
		if (b === unassignedLabel) return -1;
		return a.localeCompare(b);
	});

	for (const ownerName of sortedNames) {
		const items = ownerMap.get(ownerName) ?? [];
		let active = 0;
		let completed = 0;
		let overdue = 0;
		for (const item of items) {
			if (item.isDone) {
				completed += 1;
			} else {
				active += 1;
			}
			if (item.isOverdue) {
				overdue += 1;
			}
		}

		let peakLoad = 0;
		let overloadedBuckets = 0;
		const cells: WorkloadCell[] = buckets.map((bucket) => {
			const overlapping = items.filter(
				(item): item is OwnerTaskItem & { start: Date; end: Date } =>
					!item.isDone &&
					item.start !== null &&
					item.end !== null &&
					item.start.getTime() <= bucket.end.getTime() &&
					item.end.getTime() >= bucket.start.getTime(),
			);
			const peakConcurrent = overlapping.length > 0
				? computePeakConcurrentInBucket(overlapping, bucket.start, bucket.end)
				: 0;
			const isOverloaded = threshold > 0 && peakConcurrent > threshold;
			if (peakConcurrent > peakLoad) {
				peakLoad = peakConcurrent;
			}
			if (isOverloaded) {
				overloadedBuckets += 1;
			}
			return {
				taskCount: overlapping.length,
				peakConcurrent,
				isOverloaded,
				tasks: overlapping.map((item) => ({
					filePath: item.filePath,
					fileName: item.fileName,
					startIso: formatIsoDate(item.start),
					endIso: formatIsoDate(item.end),
				})),
			};
		});

		if (overloadedBuckets > 0) {
			overloadedOwners.push(ownerName);
		}

		owners.push({
			owner: ownerName,
			total: items.length,
			active,
			completed,
			overdue,
			peakLoad,
			overloadedBuckets,
			cells,
		});
	}

	return {
		mode,
		capacityThreshold: threshold,
		buckets,
		owners,
		overloadedOwners,
	};
}
