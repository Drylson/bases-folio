import { describe, expect, it } from "vitest";
import { toUtcDate } from "../src/gantt/date-parser";
import { computeScheduleInsights } from "../src/gantt/insights";
import { computeWorkloadSummary } from "../src/gantt/workload";
import type { NormalizedDataset } from "../src/types";

function makeTeamDataset(): NormalizedDataset {
	return {
		title: "Team Plan",
		baseName: "Team Plan",
		generatedAt: toUtcDate(2026, 11, 24)!,
		columns: [{ id: "file.name", label: "Item" }],
		groups: [""],
		rows: [
			{
				filePath: "T1.md",
				fileName: "Task 1",
				groupKey: "",
				values: {},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 1),
				endDate: toUtcDate(2026, 11, 10),
				baselineEnd: toUtcDate(2026, 11, 6), // +4d slip
				progress: 40,
				status: "In progress",
				owner: "Alex",
				isMilestone: false,
			},
			{
				filePath: "T2.md",
				fileName: "Task 2",
				groupKey: "",
				values: {},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 2),
				endDate: toUtcDate(2026, 11, 8),
				progress: 20,
				status: "In progress",
				owner: "Alex",
				dependsOn: ["Task 1"], // conflict
				isMilestone: false,
			},
			{
				filePath: "T3.md",
				fileName: "Task 3",
				groupKey: "",
				values: {},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 3),
				endDate: toUtcDate(2026, 11, 7),
				progress: 0,
				status: "Planned",
				owner: "Alex",
				isMilestone: false,
			},
			{
				filePath: "T4.md",
				fileName: "Done task",
				groupKey: "",
				values: {},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 1),
				endDate: toUtcDate(2026, 11, 5),
				progress: 100,
				status: "Done",
				owner: "Alex",
				isMilestone: false,
			},
			{
				filePath: "T5.md",
				fileName: "Unassigned note",
				groupKey: "",
				values: {},
				rawValues: {},
				startDate: null,
				endDate: null,
				progress: 0,
				status: "Planned",
				owner: "",
				isMilestone: false,
			},
		],
	};
}

describe("workload capacity and schedule insights", () => {
	it("detects overloaded owners while excluding completed tasks from active load", () => {
		const ds = makeTeamDataset();
		const wl = computeWorkloadSummary(ds, {
			capacityThreshold: 2,
			locale: "en",
			today: toUtcDate(2026, 11, 5)!,
		});
		expect(wl.mode).toBe("week");
		expect(wl.overloadedOwners).toEqual(["Alex"]);
		const alex = wl.owners.find((o) => o.owner === "Alex");
		expect(alex?.total).toBe(4);
		expect(alex?.active).toBe(3);
		expect(alex?.completed).toBe(1);
		expect(alex?.peakLoad).toBe(3); // T1 + T2 + T3 active simultaneously (T4 Done excluded!)
		expect(wl.owners[wl.owners.length - 1]?.owner).toBe("Unassigned");
	});

	it("computes health score, overdue items, conflicts, slippage, and cascade preview", () => {
		const ds = makeTeamDataset();
		const insights = computeScheduleInsights(ds, {
			capacityThreshold: 2,
			locale: "es",
			today: toUtcDate(2026, 11, 15)!,
		});
		expect(insights.healthScore).toBeGreaterThanOrEqual(0);
		expect(insights.healthScore).toBeLessThan(80);
		expect(insights.overdueItems.length).toBe(3);
		expect(insights.conflictEdges.length).toBe(1);
		expect(insights.cascadeCount).toBe(1);
		expect(insights.slippedItems[0]?.varianceDays).toBe(4);
		expect(insights.overloadedOwners).toEqual(["Alex"]);
		expect(insights.unscheduledItems.length).toBe(1);
	});
});
