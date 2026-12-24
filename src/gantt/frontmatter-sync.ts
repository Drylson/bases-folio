import type { ResolvedLocale } from "../types";
import { isIsoDateString, parseFlexibleDate } from "./date-parser";

export interface NoteScheduleSnapshot {
	startDate: string;
	endDate: string;
	status: string;
	progress: number | null;
}

export interface FrontmatterSyncPatch {
	startDate?: string;
	endDate?: string;
	status?: string;
	progress?: number;
}

export interface FrontmatterSyncResult {
	hasChanges: boolean;
	patch: FrontmatterSyncPatch;
	dateAdjusted: boolean;
	nextSnapshot: NoteScheduleSnapshot;
}

import {
	canonicalStatusLabel,
	clampProgress,
	detectCanonicalStatus,
	detectStatusLanguage,
	enforceDateRange,
	syncProgressForStatusChange,
	syncStatusForProgressChange,
} from "./schedule-validation";

export interface FrontmatterSyncOptions {
	rawProgressOutOfRange?: boolean;
}

/**
 * Checks whether a raw frontmatter progress value falls outside [0, 100]
 * before `parseProgress` clamps it, so out-of-range Table edits get rewritten.
 */
export function isRawProgressOutOfRange(raw: unknown): boolean {
	if (typeof raw === "number") {
		return Number.isFinite(raw) && (raw < 0 || raw > 100);
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (!trimmed) {
			return false;
		}
		const hadPercent = trimmed.endsWith("%");
		const cleaned = (hadPercent ? trimmed.slice(0, -1) : trimmed).replace(",", ".");
		if (!/^[-+]?\d*(?:\.\d+)?$/.test(cleaned) || cleaned === "" || cleaned === "." || cleaned === "-" || cleaned === "+") {
			return false;
		}
		const parsed = Number(cleaned);
		return Number.isFinite(parsed) && (parsed < 0 || parsed > 100);
	}
	return false;
}

export function snapshotsEqual(a: NoteScheduleSnapshot, b: NoteScheduleSnapshot): boolean {
	return (
		a.startDate === b.startDate &&
		a.endDate === b.endDate &&
		a.status === b.status &&
		a.progress === b.progress
	);
}

/**
 * Computes a minimal, loop-free frontmatter patch when a task is edited directly
 * in Obsidian's native Table view or inside the note's YAML properties.
 */
export function computeFrontmatterSyncPatch(
	prev: NoteScheduleSnapshot | null,
	current: NoteScheduleSnapshot,
	fallbackLocale: ResolvedLocale,
	options?: FrontmatterSyncOptions,
): FrontmatterSyncResult {
	const rawProgressOutOfRange = Boolean(options?.rawProgressOutOfRange);
	if (!rawProgressOutOfRange && prev && snapshotsEqual(prev, current)) {
		return {
			hasChanges: false,
			patch: {},
			dateAdjusted: false,
			nextSnapshot: { ...current },
		};
	}

	const patch: FrontmatterSyncPatch = {};
	let dateAdjusted = false;
	const statusLocale = detectStatusLanguage(current.status || prev?.status || "", fallbackLocale);

	// 1. Date range check (clamp endDate to startDate when endDate < startDate).
	const sTrimmed = current.startDate.trim();
	const eTrimmed = current.endDate.trim();
	if (sTrimmed && eTrimmed && isIsoDateString(sTrimmed) && isIsoDateString(eTrimmed)) {
		const startParsed = parseFlexibleDate(sTrimmed);
		const endParsed = parseFlexibleDate(eTrimmed);
		if (startParsed && endParsed && endParsed.getTime() < startParsed.getTime()) {
			const changedField = prev && prev.startDate !== current.startDate && prev.endDate === current.endDate ? "start" : "end";
			const enforced = enforceDateRange(sTrimmed, eTrimmed, changedField);
			if (enforced.adjusted) {
				patch.endDate = enforced.endDate;
				dateAdjusted = true;
			}
		}
	}

	// 2. Status <-> Progress reconciliation.
	const statusChanged = prev ? current.status !== prev.status : false;
	const progressChanged = prev ? current.progress !== prev.progress : false;

	if (statusChanged && !progressChanged) {
		const detected = detectCanonicalStatus(current.status);
		if (detected !== null) {
			const targetProgress = syncProgressForStatusChange(detected, current.progress ?? 0);
			if (targetProgress !== current.progress) {
				patch.progress = targetProgress;
			}
		}
	} else if (progressChanged && !statusChanged) {
		if (current.progress !== null) {
			const clamped = clampProgress(current.progress);
			if (clamped !== current.progress) {
				patch.progress = clamped;
			}
			const curKey = detectCanonicalStatus(current.status) ?? (current.status.trim() ? "custom" : "planned");
			const targetKey = syncStatusForProgressChange(clamped, curKey);
			if (targetKey !== "custom") {
				const targetLabel = canonicalStatusLabel(targetKey, statusLocale);
				if (detectCanonicalStatus(current.status) !== targetKey || !current.status.trim()) {
					patch.status = targetLabel;
				}
			}
		}
	} else {
		// Both changed simultaneously or first-seen note: resolve direct contradictions only.
		const detected = detectCanonicalStatus(current.status);
		if (detected === "done" && current.progress !== 100) {
			patch.progress = 100;
		} else if (detected === "planned" && current.progress !== null && current.progress > 0) {
			patch.progress = 0;
		} else if (detected === "in-progress" && current.progress === 100) {
			patch.status = canonicalStatusLabel("done", statusLocale);
		} else if (detected === "in-progress" && current.progress === 0) {
			patch.progress = 50;
		} else if (detected === "blocked" && current.progress === 100) {
			patch.status = canonicalStatusLabel("done", statusLocale);
		} else if (current.progress !== null && clampProgress(current.progress) !== current.progress) {
			patch.progress = clampProgress(current.progress);
		}
	}

	if (rawProgressOutOfRange && current.progress !== null) {
		patch.progress = clampProgress(current.progress);
	}

	const nextSnapshot: NoteScheduleSnapshot = {
		startDate: patch.startDate ?? current.startDate,
		endDate: patch.endDate ?? current.endDate,
		status: patch.status ?? current.status,
		progress: patch.progress !== undefined ? patch.progress : current.progress,
	};

	return {
		hasChanges: Object.keys(patch).length > 0,
		patch,
		dateAdjusted,
		nextSnapshot,
	};
}
