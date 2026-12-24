import type { StatusTone } from "../types";

const MS_PER_DAY = 86_400_000;

/**
 * Creates a normalized UTC-midnight Date to avoid DST off-by-one shifts across locales.
 */
export function toUtcDate(year: number, monthIndex: number, day: number): Date | null {
	if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || !Number.isInteger(day)) {
		return null;
	}
	if (year < 1900 || year > 2200 || monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) {
		return null;
	}
	const d = new Date(Date.UTC(year, monthIndex, day));
	if (
		d.getUTCFullYear() !== year ||
		d.getUTCMonth() !== monthIndex ||
		d.getUTCDate() !== day
	) {
		return null;
	}
	return d;
}

export function normalizeToUtcDay(date: Date): Date {
	return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addUtcDays(date: Date, days: number): Date {
	return new Date(date.getTime() + days * MS_PER_DAY);
}

export function diffUtcDays(start: Date, end: Date): number {
	const s = normalizeToUtcDay(start).getTime();
	const e = normalizeToUtcDay(end).getTime();
	return Math.round((e - s) / MS_PER_DAY);
}

export function formatIsoDate(date: Date | null): string {
	if (!date) {
		return "";
	}
	const y = String(date.getUTCFullYear()).padStart(4, "0");
	const m = String(date.getUTCMonth() + 1).padStart(2, "0");
	const d = String(date.getUTCDate()).padStart(2, "0");
	return `${y}-${m}-${d}`;
}

export function isIsoDateString(input: string): boolean {
	const trimmed = input.trim();
	if (!trimmed) {
		return true;
	}
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
	if (!match) {
		return false;
	}
	const y = Number.parseInt(match[1] ?? "", 10);
	const m = Number.parseInt(match[2] ?? "", 10);
	const d = Number.parseInt(match[3] ?? "", 10);
	return toUtcDate(y, m - 1, d) !== null;
}

/**
 * Parses common date inputs without regex lookbehinds (iOS < 16.4 safe).
 * Supports Date, Unix timestamps (s or ms), moment-like objects, YYYY-MM-DD,
 * YYYY/MM/DD, YYYY.MM.DD, YYYYMMDD, ISO 8601, and DD/MM/YYYY (when day > 12 or explicit).
 */
export function parseFlexibleDate(input: unknown): Date | null {
	if (input === null || input === undefined) {
		return null;
	}

	if (input instanceof Date) {
		if (Number.isNaN(input.getTime())) {
			return null;
		}
		return toUtcDate(input.getFullYear(), input.getMonth(), input.getDate());
	}

	if (typeof input === "number") {
		if (!Number.isFinite(input) || input <= 0) {
			return null;
		}
		// Heuristic: 10-digit numbers represent seconds; larger represent milliseconds.
		const ms = input < 10_000_000_000 ? input * 1000 : input;
		const d = new Date(ms);
		if (Number.isNaN(d.getTime())) {
			return null;
		}
		return toUtcDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
	}

	if (typeof input === "object") {
		const candidate = input as {
			date?: unknown;
			toDate?: () => unknown;
			toISOString?: () => unknown;
			toString?: () => string;
		};
		if (candidate.date instanceof Date) {
			return parseFlexibleDate(candidate.date);
		}
		if (typeof candidate.toDate === "function") {
			const converted = candidate.toDate();
			if (converted instanceof Date) {
				return parseFlexibleDate(converted);
			}
		}
		if (typeof candidate.toString === "function") {
			const text = candidate.toString();
			if (text && text !== "[object Object]") {
				return parseFlexibleDate(text);
			}
		}
		return null;
	}

	if (typeof input !== "string") {
		return null;
	}

	const raw = input.trim();
	if (!raw || raw.toLowerCase() === "null" || raw.toLowerCase() === "undefined") {
		return null;
	}

	// ISO or slash/dot year-first: YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD, optionally with time
	const ymdMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(raw);
	if (ymdMatch) {
		const y = Number.parseInt(ymdMatch[1] ?? "", 10);
		const m = Number.parseInt(ymdMatch[2] ?? "", 10);
		const d = Number.parseInt(ymdMatch[3] ?? "", 10);
		return toUtcDate(y, m - 1, d);
	}

	// Compact YYYYMMDD
	const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);
	if (compactMatch) {
		const y = Number.parseInt(compactMatch[1] ?? "", 10);
		const m = Number.parseInt(compactMatch[2] ?? "", 10);
		const d = Number.parseInt(compactMatch[3] ?? "", 10);
		return toUtcDate(y, m - 1, d);
	}

	// Day-first or month-first: DD/MM/YYYY or DD-MM-YYYY
	const dmyMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(raw);
	if (dmyMatch) {
		const first = Number.parseInt(dmyMatch[1] ?? "", 10);
		const second = Number.parseInt(dmyMatch[2] ?? "", 10);
		const year = Number.parseInt(dmyMatch[3] ?? "", 10);
		if (first > 12 && second <= 12) {
			return toUtcDate(year, second - 1, first);
		}
		if (second > 12 && first <= 12) {
			return toUtcDate(year, first - 1, second);
		}
		// Default ambiguous numeric dates (e.g. 05/06/2026) to EU/ES DD/MM/YYYY.
		return toUtcDate(year, second - 1, first);
	}

	// Numeric timestamp stored as string
	if (/^\d{10,13}$/.test(raw)) {
		return parseFlexibleDate(Number(raw));
	}

	// Fallback to native Date.parse for RFC strings like "Dec 23, 2026"
	const parsed = Date.parse(raw);
	if (!Number.isNaN(parsed)) {
		const d = new Date(parsed);
		return toUtcDate(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
	}

	return null;
}

/**
 * Normalizes progress values from frontmatter:
 * - "75%" -> 75
 * - 75 -> 75
 * - 0.75 -> 75 (fractional 0 < n < 1 treated as ratio)
 * - clamps to [0, 100]
 */
export function parseProgress(input: unknown): number | null {
	if (input === null || input === undefined) {
		return null;
	}
	if (typeof input === "boolean") {
		return input ? 100 : 0;
	}
	let rawNum: number;
	let hadPercent = false;

	if (typeof input === "number") {
		rawNum = input;
	} else if (typeof input === "string") {
		const trimmed = input.trim();
		if (!trimmed) {
			return null;
		}
		hadPercent = trimmed.endsWith("%");
		const cleaned = (hadPercent ? trimmed.slice(0, -1) : trimmed).replace(",", ".");
		if (!/^[-+]?\d*(?:\.\d+)?$/.test(cleaned) || cleaned === "" || cleaned === "." || cleaned === "-" || cleaned === "+") {
			return null;
		}
		rawNum = Number(cleaned);
	} else {
		return null;
	}

	if (!Number.isFinite(rawNum)) {
		return null;
	}

	if (!hadPercent && rawNum > 0 && rawNum < 1) {
		rawNum = rawNum * 100;
	}

	return Math.max(0, Math.min(100, Math.round(rawNum)));
}

const DONE_KEYWORDS = [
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
	"true",
];

const BLOCKED_KEYWORDS = [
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

const IN_PROGRESS_KEYWORDS = [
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

export function classifyStatusTone(
	status: string,
	progress: number | null,
	endDate: Date | null,
	today: Date,
	highlightOverdue: boolean,
): StatusTone {
	const normalized = status.trim().toLowerCase();

	if (
		(progress !== null && progress >= 100) ||
		DONE_KEYWORDS.some((kw) => normalized === kw || (kw.length > 3 && normalized.includes(kw)))
	) {
		return "done";
	}

	if (BLOCKED_KEYWORDS.some((kw) => normalized === kw || normalized.includes(kw))) {
		return "blocked";
	}

	if (highlightOverdue && endDate && diffUtcDays(today, endDate) < 0) {
		return "overdue";
	}

	if (
		(progress !== null && progress > 0) ||
		IN_PROGRESS_KEYWORDS.some((kw) => normalized === kw || normalized.includes(kw))
	) {
		return "in-progress";
	}

	return "planned";
}
