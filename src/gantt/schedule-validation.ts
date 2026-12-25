import type { NormalizedRow, ResolvedLocale } from "../types";
import { t } from "../i18n";
import {
	addUtcDays,
	classifyStatusTone,
	formatIsoDate,
	isIsoDateString,
	normalizeToUtcDay,
	parseFlexibleDate,
} from "./date-parser";

export type CanonicalStatusKey = "planned" | "in-progress" | "blocked" | "done";
export type ScheduleStatusSelection = CanonicalStatusKey | "custom";

export interface DateRangeValidationResult {
	ok: boolean;
	errorCode?: "invalid_date" | "end_before_start";
}

export interface NormalizedScheduleValue {
	startDate: string;
	endDate: string;
	status: string;
	progress: number;
}

export type NormalizeScheduleResult =
	| { ok: true; value: NormalizedScheduleValue }
	| { ok: false; errorCode: "invalid_date" | "end_before_start" };

const DONE_SYNONYMS = [
	"done",
	"complete",
	"completed",
	"finished",
	"closed",
	"shipped",
	"released",
	"hecho",
	"completado",
	"completada",
	"finalizado",
	"finalizada",
	"terminado",
	"cerrado",
	"listo",
];

const BLOCKED_SYNONYMS = [
	"blocked",
	"block",
	"hold",
	"on hold",
	"paused",
	"cancelled",
	"canceled",
	"stuck",
	"bloqueado",
	"bloqueada",
	"pausado",
	"en pausa",
	"detenido",
	"cancelado",
];

const IN_PROGRESS_SYNONYMS = [
	"in progress",
	"in-progress",
	"doing",
	"active",
	"working",
	"wip",
	"review",
	"testing",
	"en progreso",
	"en curso",
	"activo",
	"activa",
	"revisión",
	"revision",
	"haciendo",
	"desarrollo",
];

const PLANNED_SYNONYMS = [
	"planned",
	"todo",
	"to do",
	"backlog",
	"not started",
	"open",
	"pending",
	"planificado",
	"planificada",
	"pendiente",
	"por hacer",
	"sin iniciar",
];

export function clampProgress(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.min(100, Math.round(value)));
}

export function validateDateRange(startDate: string, endDate: string): DateRangeValidationResult {
	const startTrimmed = startDate.trim();
	const endTrimmed = endDate.trim();

	if (!isIsoDateString(startTrimmed) || !isIsoDateString(endTrimmed)) {
		return { ok: false, errorCode: "invalid_date" };
	}

	if (startTrimmed && endTrimmed) {
		const start = parseFlexibleDate(startTrimmed);
		const end = parseFlexibleDate(endTrimmed);
		if (!start || !end) {
			return { ok: false, errorCode: "invalid_date" };
		}
		if (end.getTime() < start.getTime()) {
			return { ok: false, errorCode: "end_before_start" };
		}
	}

	return { ok: true };
}

export function detectCanonicalStatus(rawStatus: string): CanonicalStatusKey | null {
	const normalized = rawStatus.trim().toLowerCase();
	if (!normalized) {
		return null;
	}
	if (DONE_SYNONYMS.some((kw) => normalized === kw)) {
		return "done";
	}
	if (BLOCKED_SYNONYMS.some((kw) => normalized === kw)) {
		return "blocked";
	}
	if (IN_PROGRESS_SYNONYMS.some((kw) => normalized === kw)) {
		return "in-progress";
	}
	if (PLANNED_SYNONYMS.some((kw) => normalized === kw)) {
		return "planned";
	}
	return null;
}

export function canonicalStatusLabel(key: CanonicalStatusKey, locale: ResolvedLocale): string {
	switch (key) {
		case "done":
			return t(locale, "statusDone");
		case "in-progress":
			return t(locale, "statusInProgress");
		case "blocked":
			return t(locale, "statusBlocked");
		case "planned":
			return t(locale, "statusPlanned");
	}
}

export function syncProgressForStatusChange(
	statusKey: ScheduleStatusSelection,
	currentProgress: number,
): number {
	const clamped = clampProgress(currentProgress);
	switch (statusKey) {
		case "done":
			return 100;
		case "planned":
			return 0;
		case "in-progress":
			if (clamped <= 0) {
				return 50;
			}
			if (clamped >= 100) {
				return 90;
			}
			return clamped;
		case "blocked":
			if (clamped >= 100) {
				return 90;
			}
			return clamped;
		case "custom":
			return clamped;
	}
}

export function syncStatusForProgressChange(
	nextProgress: number,
	currentStatusKey: ScheduleStatusSelection,
): ScheduleStatusSelection {
	const p = clampProgress(nextProgress);
	if (p >= 100) {
		return "done";
	}
	if (p <= 0) {
		if (currentStatusKey === "blocked" || currentStatusKey === "custom") {
			return currentStatusKey;
		}
		return "planned";
	}
	if (currentStatusKey === "blocked" || currentStatusKey === "custom") {
		return currentStatusKey;
	}
	return "in-progress";
}

export function resolveInitialStatusAndProgress(
	rawStatus: string,
	rawProgress: number | null,
): { statusKey: ScheduleStatusSelection; customStatus: string; progress: number } {
	const trimmed = rawStatus.trim();
	const safeProgress = rawProgress !== null ? clampProgress(rawProgress) : 0;

	if (!trimmed) {
		const derivedStatus: CanonicalStatusKey =
			safeProgress >= 100 ? "done" : safeProgress > 0 ? "in-progress" : "planned";
		return {
			statusKey: derivedStatus,
			customStatus: "",
			progress: safeProgress,
		};
	}

	const detected = detectCanonicalStatus(trimmed);
	if (detected !== null) {
		return {
			statusKey: detected,
			customStatus: "",
			progress: syncProgressForStatusChange(detected, safeProgress),
		};
	}

	return {
		statusKey: "custom",
		customStatus: trimmed,
		progress: safeProgress,
	};
}

export function normalizeScheduleForSave(input: {
	startDate: string;
	endDate: string;
	statusKey: ScheduleStatusSelection;
	customStatus: string;
	progress: number;
	locale: ResolvedLocale;
}): NormalizeScheduleResult {
	const startDate = input.startDate.trim();
	const endDate = input.endDate.trim();
	const rangeCheck = validateDateRange(startDate, endDate);
	if (!rangeCheck.ok) {
		return { ok: false, errorCode: rangeCheck.errorCode ?? "invalid_date" };
	}

	const normalizedProgress = syncProgressForStatusChange(input.statusKey, input.progress);
	const normalizedStatusKey = syncStatusForProgressChange(normalizedProgress, input.statusKey);
	const status =
		normalizedStatusKey === "custom"
			? input.customStatus.trim()
			: canonicalStatusLabel(normalizedStatusKey, input.locale);

	return {
		ok: true,
		value: {
			startDate,
			endDate,
			status,
			progress: normalizedProgress,
		},
	};
}

export type CanonicalPriorityKey = "" | "high" | "medium" | "low";
export type PrioritySelection = CanonicalPriorityKey | "custom";

export function enforceDateRange(
	startDate: string,
	endDate: string,
	_changedField: "start" | "end",
): { startDate: string; endDate: string; adjusted: boolean } {
	const s = startDate.trim();
	const e = endDate.trim();
	if (s && e && isIsoDateString(s) && isIsoDateString(e)) {
		const startParsed = parseFlexibleDate(s);
		const endParsed = parseFlexibleDate(e);
		if (startParsed && endParsed && endParsed.getTime() < startParsed.getTime()) {
			return { startDate: s, endDate: s, adjusted: true };
		}
	}
	return { startDate: s, endDate: e, adjusted: false };
}

const PRIORITY_HIGH_SYNONYMS = ["high", "alta", "urgent", "urgente", "critical", "crítica", "critica", "p1"];
const PRIORITY_MEDIUM_SYNONYMS = ["medium", "media", "normal", "moderate", "p2"];
const PRIORITY_LOW_SYNONYMS = ["low", "baja", "minor", "menor", "p3"];

export function detectCanonicalPriority(raw: string): CanonicalPriorityKey | null {
	const normalized = raw.trim().toLowerCase();
	if (!normalized) {
		return "";
	}
	if (PRIORITY_HIGH_SYNONYMS.some((kw) => normalized === kw)) {
		return "high";
	}
	if (PRIORITY_MEDIUM_SYNONYMS.some((kw) => normalized === kw)) {
		return "medium";
	}
	if (PRIORITY_LOW_SYNONYMS.some((kw) => normalized === kw)) {
		return "low";
	}
	return null;
}

export function canonicalPriorityLabel(key: CanonicalPriorityKey, locale: ResolvedLocale): string {
	switch (key) {
		case "high":
			return t(locale, "priorityHigh");
		case "medium":
			return t(locale, "priorityMedium");
		case "low":
			return t(locale, "priorityLow");
		default:
			return "";
	}
}

export function resolveInitialPriority(raw: string): { priorityKey: PrioritySelection; customPriority: string } {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { priorityKey: "", customPriority: "" };
	}
	const detected = detectCanonicalPriority(trimmed);
	if (detected !== null) {
		return { priorityKey: detected, customPriority: "" };
	}
	return { priorityKey: "custom", customPriority: trimmed };
}

export function resolvePriorityForSave(
	priorityKey: PrioritySelection,
	customPriority: string,
	locale: ResolvedLocale,
): string {
	if (priorityKey === "") {
		return "";
	}
	if (priorityKey === "custom") {
		return customPriority.trim();
	}
	return canonicalPriorityLabel(priorityKey, locale);
}

const ES_STATUS_KEYWORDS = [
	"hecho",
	"completado",
	"completada",
	"finalizado",
	"finalizada",
	"terminado",
	"cerrado",
	"listo",
	"bloqueado",
	"bloqueada",
	"pausado",
	"en pausa",
	"detenido",
	"cancelado",
	"en progreso",
	"en curso",
	"activo",
	"activa",
	"revisión",
	"revision",
	"haciendo",
	"desarrollo",
	"planificado",
	"planificada",
	"pendiente",
	"por hacer",
	"sin iniciar",
];

const EN_STATUS_KEYWORDS = [
	"done",
	"complete",
	"completed",
	"finished",
	"closed",
	"shipped",
	"released",
	"blocked",
	"block",
	"hold",
	"on hold",
	"paused",
	"cancelled",
	"canceled",
	"stuck",
	"in progress",
	"in-progress",
	"doing",
	"active",
	"working",
	"wip",
	"review",
	"testing",
	"planned",
	"todo",
	"to do",
	"backlog",
	"not started",
	"open",
	"pending",
];

export function detectStatusLanguage(rawStatus: string, fallback: ResolvedLocale): ResolvedLocale {
	const normalized = rawStatus.trim().toLowerCase();
	if (!normalized) {
		return fallback;
	}
	if (ES_STATUS_KEYWORDS.some((kw) => normalized === kw)) {
		return "es";
	}
	if (EN_STATUS_KEYWORDS.some((kw) => normalized === kw)) {
		return "en";
	}
	return fallback;
}

export function sanitizeNoteFileName(rawTitle: string): string {
	const cleaned = rawTitle
		.replace(/[\\/:*?"<>|#[\]^]/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^[.\s]+|[.\s]+$/g, "");
	return cleaned || "Untitled task";
}

/**
 * Parses single or multi-assignee values from YAML lists, comma/semicolon strings,
 * or Bases ListValue objects into a trimmed, deduplicated array of names.
 */
export function parseAssigneesRaw(raw: unknown): string[] {
	if (raw === null || raw === undefined) {
		return [];
	}

	const out: string[] = [];
	const pushUnique = (val: string) => {
		let cleaned = val.trim();
		if (
			(cleaned.startsWith('"') && cleaned.endsWith('"')) ||
			(cleaned.startsWith("'") && cleaned.endsWith("'"))
		) {
			cleaned = cleaned.slice(1, -1).trim();
		}
		const lower = cleaned.toLowerCase();
		if (!cleaned || lower === "null" || lower === "undefined") {
			return;
		}
		if (!out.some((existing) => existing.toLowerCase() === lower)) {
			out.push(cleaned);
		}
	};

	const visit = (item: unknown) => {
		if (item === null || item === undefined) {
			return;
		}
		if (Array.isArray(item)) {
			for (const entry of item) {
				visit(entry);
			}
			return;
		}
		if (typeof item === "string") {
			for (const part of item.split(/[,;]/)) {
				pushUnique(part);
			}
			return;
		}
		if (typeof item === "object") {
			const candidate = item as { data?: unknown; toString?: () => string };
			if (Array.isArray(candidate.data)) {
				visit(candidate.data);
				return;
			}
			if (typeof candidate.toString === "function") {
				const str = candidate.toString();
				if (str && str !== "[object Object]") {
					visit(str);
				}
			}
		}
	};

	visit(raw);
	return out;
}

export function formatAssigneesInput(assignees: string[]): string {
	return assignees.map((a) => a.trim()).filter(Boolean).join(", ");
}

export type BulkShiftScope = "all" | "unfinished" | "planned";

export interface BulkShiftStep {
	filePath: string;
	fileName: string;
	oldStart?: string;
	oldEnd?: string;
	newStart?: string;
	newEnd?: string;
}

/**
 * Computes a bulk shift plan across scheduled rows while preserving exact durations
 * and keeping single-date milestones as single-date milestones.
 */
export function computeBulkShiftPlan(
	rows: NormalizedRow[],
	deltaDays: number,
	scope: BulkShiftScope,
	today?: Date,
): BulkShiftStep[] {
	if (!Number.isFinite(deltaDays)) {
		return [];
	}
	const rounded = Math.round(deltaDays);
	if (rounded === 0) {
		return [];
	}
	const delta = Math.max(-365, Math.min(365, rounded));
	const normToday = normalizeToUtcDay(today ?? new Date());
	const steps: BulkShiftStep[] = [];

	for (const row of rows) {
		if (!row.startDate && !row.endDate) {
			continue;
		}
		const refEnd = row.endDate ?? row.startDate;
		const tone = classifyStatusTone(row.status, row.progress, refEnd, normToday, false);
		if (scope === "unfinished" && tone === "done") {
			continue;
		}
		if (scope === "planned" && tone !== "planned") {
			continue;
		}
		const step: BulkShiftStep = {
			filePath: row.filePath,
			fileName: row.fileName,
		};
		if (row.startDate) {
			step.oldStart = formatIsoDate(row.startDate);
			step.newStart = formatIsoDate(addUtcDays(row.startDate, delta));
		}
		if (row.endDate) {
			step.oldEnd = formatIsoDate(row.endDate);
			step.newEnd = formatIsoDate(addUtcDays(row.endDate, delta));
		}
		steps.push(step);
	}

	return steps;
}
