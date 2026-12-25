import { addUtcDays, classifyStatusTone, normalizeToUtcDay } from "../gantt/date-parser";
import { resolveRowDates } from "../gantt/layout";
import { parseAssigneesRaw } from "../gantt/schedule-validation";
import { t } from "../i18n";
import type { NormalizedDataset, ReportExportOptions } from "../types";

const textEncoder = new TextEncoder();

/**
 * Escapes RFC 5545 TEXT property values (`\`, `;`, `,`, and newlines).
 */
export function escapeIcsText(input: string): string {
	return input
		.replace(/\\/g, "\\\\")
		.replace(/\r\n|\r|\n/g, "\\n")
		.replace(/;/g, "\\;")
		.replace(/,/g, "\\,");
}

/**
 * Folds an RFC 5545 content line to <= 75 UTF-8 octets using CRLF + single space
 * without splitting multi-byte UTF-8 characters.
 */
export function foldIcsLine(line: string): string {
	if (textEncoder.encode(line).byteLength <= 75) {
		return line;
	}
	const chunks: string[] = [];
	let current = "";
	let currentBytes = 0;
	let maxBytes = 75;

	for (const ch of line) {
		const chBytes = textEncoder.encode(ch).byteLength;
		if (currentBytes + chBytes > maxBytes && current.length > 0) {
			chunks.push(current);
			current = ch;
			currentBytes = chBytes;
			maxBytes = 74; // Continuation line reserves 1 byte for leading space.
		} else {
			current += ch;
			currentBytes += chBytes;
		}
	}
	if (current.length > 0) {
		chunks.push(current);
	}
	return chunks.join("\r\n ");
}

/**
 * Deterministic 32-bit FNV-1a hash as 8-char lowercase hex for stable ICS UIDs.
 */
function fnv1aHex(input: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < input.length; i += 1) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}

function formatIcsDate(date: Date): string {
	const y = String(date.getUTCFullYear()).padStart(4, "0");
	const m = String(date.getUTCMonth() + 1).padStart(2, "0");
	const d = String(date.getUTCDate()).padStart(2, "0");
	return `${y}${m}${d}`;
}

function formatIcsTimestamp(date: Date): string {
	const y = String(date.getUTCFullYear()).padStart(4, "0");
	const m = String(date.getUTCMonth() + 1).padStart(2, "0");
	const d = String(date.getUTCDate()).padStart(2, "0");
	const hh = String(date.getUTCHours()).padStart(2, "0");
	const mm = String(date.getUTCMinutes()).padStart(2, "0");
	const ss = String(date.getUTCSeconds()).padStart(2, "0");
	return `${y}${m}${d}T${hh}${mm}${ss}Z`;
}

function buildSafeUidStem(fileName: string): string {
	const cleaned = fileName
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 24);
	return cleaned || "task";
}

/**
 * Generates an RFC 5545 compliant iCalendar (.ics) file compatible with
 * Apple Calendar, Google Calendar, Outlook, and Thunderbird (100% offline).
 */
export function buildIcsReport(
	dataset: NormalizedDataset,
	options: ReportExportOptions,
): string {
	const { locale } = options;
	const today = normalizeToUtcDay(options.today ?? new Date());
	const dtStamp = formatIcsTimestamp(dataset.generatedAt);
	const calName = options.title.trim() || dataset.title || dataset.baseName;

	const lines: string[] = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Bases Folio//Obsidian Bases//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		`X-WR-CALNAME:${escapeIcsText(calName)}`,
	];

	for (const row of dataset.rows) {
		const resolved = resolveRowDates(row);
		if (!resolved) {
			continue;
		}
		const tone = classifyStatusTone(row.status, row.progress, resolved.endDate, today, false);
		const isDone = tone === "done";
		const effectiveProgress = isDone ? 100 : (row.progress ?? 0);
		const uid = `bf-${fnv1aHex(row.filePath)}-${buildSafeUidStem(row.fileName)}@bases-folio.obsidian`;
		const summary = resolved.isMilestone ? `◆ ${row.fileName}` : row.fileName;

		const descParts: string[] = [];
		if (row.status.trim()) {
			descParts.push(`${t(locale, "reportColStatus")}: ${row.status.trim()}`);
		}
		descParts.push(`${t(locale, "reportColProgress")}: ${effectiveProgress}%`);
		const assignees =
			row.assignees && row.assignees.length > 0
				? row.assignees
				: parseAssigneesRaw(row.owner);
		if (assignees.length > 0) {
			descParts.push(`${t(locale, "createOwnerLabel")}: ${assignees.join(", ")}`);
		}
		if (row.priority && row.priority.trim()) {
			descParts.push(`${t(locale, "editPriorityLabel")}: ${row.priority.trim()}`);
		}
		descParts.push(row.filePath);

		lines.push("BEGIN:VEVENT");
		lines.push(`UID:${uid}`);
		lines.push(`DTSTAMP:${dtStamp}`);
		lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(resolved.startDate)}`);
		// RFC 5545 all-day DTEND is exclusive, so add 1 day to include the due date.
		lines.push(`DTEND;VALUE=DATE:${formatIcsDate(addUtcDays(resolved.endDate, 1))}`);
		lines.push(`SUMMARY:${escapeIcsText(summary)}`);
		lines.push(`STATUS:${isDone ? "COMPLETED" : "CONFIRMED"}`);
		lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`);
		if (row.groupKey.trim()) {
			lines.push(`CATEGORIES:${escapeIcsText(row.groupKey.trim())}`);
		}
		lines.push("END:VEVENT");
	}

	lines.push("END:VCALENDAR");
	return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
