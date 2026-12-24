import type { ResolvedLocale } from "../types";
import { t } from "../i18n";
import { isIsoDateString, parseFlexibleDate } from "./date-parser";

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
