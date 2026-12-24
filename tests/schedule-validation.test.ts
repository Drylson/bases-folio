import { describe, expect, it } from "vitest";
import {
	canonicalStatusLabel,
	clampProgress,
	detectCanonicalStatus,
	normalizeScheduleForSave,
	resolveInitialStatusAndProgress,
	syncProgressForStatusChange,
	syncStatusForProgressChange,
	validateDateRange,
} from "../src/gantt/schedule-validation";

describe("schedule validation and status/progress sync", () => {
	it("validates date ranges and rejects end dates earlier than start dates", () => {
		expect(validateDateRange("", "")).toEqual({ ok: true });
		expect(validateDateRange("2026-12-10", "")).toEqual({ ok: true });
		expect(validateDateRange("", "2026-12-10")).toEqual({ ok: true });
		expect(validateDateRange("2026-12-10", "2026-12-10")).toEqual({ ok: true });
		expect(validateDateRange("2026-12-10", "2026-12-20")).toEqual({ ok: true });

		expect(validateDateRange("2026-12-20", "2026-12-10")).toEqual({
			ok: false,
			errorCode: "end_before_start",
		});
		expect(validateDateRange("2026-02-30", "2026-03-01")).toEqual({
			ok: false,
			errorCode: "invalid_date",
		});
		expect(validateDateRange("2026-12-01", "not-a-date")).toEqual({
			ok: false,
			errorCode: "invalid_date",
		});
	});

	it("detects English and Spanish canonical statuses and preserves custom values", () => {
		expect(detectCanonicalStatus("Done")).toBe("done");
		expect(detectCanonicalStatus("Completado")).toBe("done");
		expect(detectCanonicalStatus("Hecho")).toBe("done");
		expect(detectCanonicalStatus("In progress")).toBe("in-progress");
		expect(detectCanonicalStatus("En curso")).toBe("in-progress");
		expect(detectCanonicalStatus("Blocked")).toBe("blocked");
		expect(detectCanonicalStatus("Bloqueado")).toBe("blocked");
		expect(detectCanonicalStatus("Planned")).toBe("planned");
		expect(detectCanonicalStatus("Planificado")).toBe("planned");
		expect(detectCanonicalStatus("Pendiente")).toBe("planned");
		expect(detectCanonicalStatus("Awaiting client")).toBeNull();
		expect(detectCanonicalStatus("")).toBeNull();

		expect(canonicalStatusLabel("in-progress", "es")).toBe("En curso");
		expect(canonicalStatusLabel("done", "en")).toBe("Done");
	});

	it("synchronizes progress when status changes", () => {
		expect(syncProgressForStatusChange("done", 0)).toBe(100);
		expect(syncProgressForStatusChange("done", 45)).toBe(100);
		expect(syncProgressForStatusChange("planned", 100)).toBe(0);
		expect(syncProgressForStatusChange("planned", 35)).toBe(0);
		expect(syncProgressForStatusChange("in-progress", 0)).toBe(50);
		expect(syncProgressForStatusChange("in-progress", 100)).toBe(90);
		expect(syncProgressForStatusChange("in-progress", 65)).toBe(65);
		expect(syncProgressForStatusChange("blocked", 100)).toBe(90);
		expect(syncProgressForStatusChange("blocked", 0)).toBe(0);
		expect(syncProgressForStatusChange("blocked", 40)).toBe(40);
		expect(syncProgressForStatusChange("custom", 75)).toBe(75);
		expect(clampProgress(140)).toBe(100);
		expect(clampProgress(-15)).toBe(0);
	});

	it("synchronizes status when progress changes", () => {
		expect(syncStatusForProgressChange(100, "in-progress")).toBe("done");
		expect(syncStatusForProgressChange(100, "blocked")).toBe("done");
		expect(syncStatusForProgressChange(100, "custom")).toBe("done");
		expect(syncStatusForProgressChange(0, "in-progress")).toBe("planned");
		expect(syncStatusForProgressChange(0, "done")).toBe("planned");
		expect(syncStatusForProgressChange(0, "blocked")).toBe("blocked");
		expect(syncStatusForProgressChange(0, "custom")).toBe("custom");
		expect(syncStatusForProgressChange(50, "planned")).toBe("in-progress");
		expect(syncStatusForProgressChange(50, "done")).toBe("in-progress");
		expect(syncStatusForProgressChange(50, "blocked")).toBe("blocked");
		expect(syncStatusForProgressChange(50, "custom")).toBe("custom");
	});

	it("resolves initial status/progress and enforces invariants on save", () => {
		expect(resolveInitialStatusAndProgress("Done", 0)).toEqual({
			statusKey: "done",
			customStatus: "",
			progress: 100,
		});
		expect(resolveInitialStatusAndProgress("In progress", 100)).toEqual({
			statusKey: "in-progress",
			customStatus: "",
			progress: 90,
		});
		expect(resolveInitialStatusAndProgress("Planificado", 10)).toEqual({
			statusKey: "planned",
			customStatus: "",
			progress: 0,
		});
		expect(resolveInitialStatusAndProgress("Custom stage", 25)).toEqual({
			statusKey: "custom",
			customStatus: "Custom stage",
			progress: 25,
		});
		expect(resolveInitialStatusAndProgress("", 100)).toEqual({
			statusKey: "done",
			customStatus: "",
			progress: 100,
		});

		expect(
			normalizeScheduleForSave({
				startDate: "2026-12-20",
				endDate: "2026-12-10",
				statusKey: "in-progress",
				customStatus: "",
				progress: 50,
				locale: "en",
			}),
		).toEqual({
			ok: false,
			errorCode: "end_before_start",
		});

		expect(
			normalizeScheduleForSave({
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				statusKey: "in-progress",
				customStatus: "",
				progress: 100,
				locale: "es",
			}),
		).toEqual({
			ok: true,
			value: {
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				status: "En curso",
				progress: 90,
			},
		});

		expect(
			normalizeScheduleForSave({
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				statusKey: "done",
				customStatus: "",
				progress: 0,
				locale: "en",
			}),
		).toEqual({
			ok: true,
			value: {
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				status: "Done",
				progress: 100,
			},
		});

		expect(
			normalizeScheduleForSave({
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				statusKey: "custom",
				customStatus: "Legal review",
				progress: 35,
				locale: "en",
			}),
		).toEqual({
			ok: true,
			value: {
				startDate: "2026-12-10",
				endDate: "2026-12-20",
				status: "Legal review",
				progress: 35,
			},
		});
	});
});
