import { describe, expect, it } from "vitest";
import {
	computeFrontmatterSyncPatch,
	isRawProgressOutOfRange,
	type NoteScheduleSnapshot,
} from "../src/gantt/frontmatter-sync";

function snap(partial: Partial<NoteScheduleSnapshot> = {}): NoteScheduleSnapshot {
	return {
		startDate: "2026-12-10",
		endDate: "2026-12-20",
		status: "In progress",
		progress: 65,
		...partial,
	};
}

describe("frontmatter auto-sync for Table view and note edits", () => {
	it("updates status to Done when progress reaches 100 (EN & ES)", () => {
		const prevEn = snap({ status: "In progress", progress: 65 });
		const curEn = snap({ status: "In progress", progress: 100 });
		const resEn = computeFrontmatterSyncPatch(prevEn, curEn, "en");
		expect(resEn.hasChanges).toBe(true);
		expect(resEn.patch).toEqual({ status: "Done" });
		expect(computeFrontmatterSyncPatch(resEn.nextSnapshot, resEn.nextSnapshot, "en").hasChanges).toBe(false);

		const prevEs = snap({ status: "En curso", progress: 65 });
		const curEs = snap({ status: "En curso", progress: 100 });
		const resEs = computeFrontmatterSyncPatch(prevEs, curEs, "en");
		expect(resEs.hasChanges).toBe(true);
		expect(resEs.patch).toEqual({ status: "Completado" });
	});

	it("updates progress to 100 when status changes to Done and 0 when changed to Planned", () => {
		const prev = snap({ status: "In progress", progress: 40 });
		const toDone = computeFrontmatterSyncPatch(prev, snap({ status: "Done", progress: 40 }), "en");
		expect(toDone.patch).toEqual({ progress: 100 });

		const toPlanned = computeFrontmatterSyncPatch(prev, snap({ status: "Planned", progress: 40 }), "en");
		expect(toPlanned.patch).toEqual({ progress: 0 });
	});

	it("sets status to Planned at 0% unless Blocked or custom", () => {
		const fromActive = computeFrontmatterSyncPatch(
			snap({ status: "In progress", progress: 50 }),
			snap({ status: "In progress", progress: 0 }),
			"en",
		);
		expect(fromActive.patch).toEqual({ status: "Planned" });

		const fromBlocked = computeFrontmatterSyncPatch(
			snap({ status: "Blocked", progress: 50 }),
			snap({ status: "Blocked", progress: 0 }),
			"en",
		);
		expect(fromBlocked.hasChanges).toBe(false);
	});

	it("clamps endDate to startDate when edited to an earlier date", () => {
		const prev = snap({ startDate: "2026-12-10", endDate: "2026-12-20" });
		const cur = snap({ startDate: "2026-12-10", endDate: "2026-12-05" });
		const res = computeFrontmatterSyncPatch(prev, cur, "en");
		expect(res.hasChanges).toBe(true);
		expect(res.dateAdjusted).toBe(true);
		expect(res.patch).toEqual({ endDate: "2026-12-10" });
		expect(computeFrontmatterSyncPatch(res.nextSnapshot, res.nextSnapshot, "en").hasChanges).toBe(false);
	});

	it("preserves custom statuses between 1% and 99% and transitions to Done at 100%", () => {
		const prev = snap({ status: "Awaiting review", progress: 30 });
		const mid = computeFrontmatterSyncPatch(prev, snap({ status: "Awaiting review", progress: 60 }), "en");
		expect(mid.hasChanges).toBe(false);

		const done = computeFrontmatterSyncPatch(prev, snap({ status: "Awaiting review", progress: 100 }), "en");
		expect(done.patch).toEqual({ status: "Done" });
	});

	it("resolves direct contradictions when seeing a note for the first time", () => {
		const res = computeFrontmatterSyncPatch(
			null,
			{ startDate: "2026-12-20", endDate: "2026-12-10", status: "Done", progress: 0 },
			"en",
		);
		expect(res.hasChanges).toBe(true);
		expect(res.dateAdjusted).toBe(true);
		expect(res.patch).toEqual({ endDate: "2026-12-20", progress: 100 });
	});

	it("detects out-of-range raw progress values and forces clamped YAML writeback", () => {
		expect(isRawProgressOutOfRange(150)).toBe(true);
		expect(isRawProgressOutOfRange(-10)).toBe(true);
		expect(isRawProgressOutOfRange("120%")).toBe(true);
		expect(isRawProgressOutOfRange(0)).toBe(false);
		expect(isRawProgressOutOfRange(50)).toBe(false);
		expect(isRawProgressOutOfRange(100)).toBe(false);
		expect(isRawProgressOutOfRange(0.5)).toBe(false);
		expect(isRawProgressOutOfRange("abc")).toBe(false);

		const activeHigh = computeFrontmatterSyncPatch(
			snap({ status: "In progress", progress: 50 }),
			snap({ status: "In progress", progress: 100 }),
			"en",
			{ rawProgressOutOfRange: true },
		);
		expect(activeHigh.hasChanges).toBe(true);
		expect(activeHigh.patch).toEqual({ progress: 100, status: "Done" });

		const alreadyDoneHigh = computeFrontmatterSyncPatch(
			snap({ status: "Done", progress: 100 }),
			snap({ status: "Done", progress: 100 }),
			"en",
			{ rawProgressOutOfRange: true },
		);
		expect(alreadyDoneHigh.hasChanges).toBe(true);
		expect(alreadyDoneHigh.patch).toEqual({ progress: 100 });

		const activeNeg = computeFrontmatterSyncPatch(
			snap({ status: "In progress", progress: 50 }),
			snap({ status: "In progress", progress: 0 }),
			"en",
			{ rawProgressOutOfRange: true },
		);
		expect(activeNeg.hasChanges).toBe(true);
		expect(activeNeg.patch).toEqual({ progress: 0, status: "Planned" });
	});
});
