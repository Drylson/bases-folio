import { describe, expect, it } from "vitest";
import { toUtcDate } from "../src/gantt/date-parser";
import { computeScheduleInsights } from "../src/gantt/insights";
import { computeBulkShiftPlan, formatAssigneesInput, parseAssigneesRaw } from "../src/gantt/schedule-validation";
import { computeWorkloadSummary } from "../src/gantt/workload";
import { buildStarterBaseYaml } from "../src/templates/base-templates";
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
		const totalPenalty = insights.scoreBreakdown.reduce((acc, item) => acc + item.penalty, 0);
		expect(Math.max(0, 100 - totalPenalty)).toBe(insights.healthScore);
		expect(insights.scoreBreakdown.map((b) => b.kind)).toContain("overdue");
		expect(insights.scoreBreakdown.map((b) => b.kind)).toContain("conflicts");
		expect(insights.scoreBreakdown.map((b) => b.kind)).toContain("overload");
	});

	it("splits multi-assignee tasks and credits every assigned person", () => {
		const ds: NormalizedDataset = {
			title: "Shared Plan",
			baseName: "Shared Plan",
			generatedAt: toUtcDate(2026, 11, 24)!,
			columns: [{ id: "file.name", label: "Item" }],
			groups: [""],
			rows: [
				{
					filePath: "S1.md",
					fileName: "Shared task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 28),
					endDate: toUtcDate(2026, 11, 30),
					progress: 25,
					status: "In progress",
					owner: "Alex, Jordan",
					assignees: ["Alex", "Jordan"],
					isMilestone: false,
				},
				{
					filePath: "S2.md",
					fileName: "Follow-up task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2027, 0, 2),
					endDate: toUtcDate(2027, 0, 3),
					progress: 0,
					status: "Planned",
					owner: "Alex",
					assignees: ["Alex"],
					isMilestone: false,
				},
			],
		};

		const wl = computeWorkloadSummary(ds, {
			capacityThreshold: 2,
			locale: "en",
			today: toUtcDate(2026, 11, 28)!,
		});
		expect(wl.owners.map((o) => o.owner)).toEqual(["Alex", "Jordan"]);
		const alex = wl.owners.find((o) => o.owner === "Alex")!;
		const jordan = wl.owners.find((o) => o.owner === "Jordan")!;
		expect(alex.total).toBe(2);
		expect(jordan.total).toBe(1);
		// Week W53 (2026-12-28 to 2027-01-03): 2 tasks touch the week, peak concurrent on any single day is 1
		expect(wl.buckets[0]?.startIso).toBe("2026-12-28");
		expect(wl.buckets[0]?.endIso).toBe("2027-01-03");
		expect(alex.cells[0]?.taskCount).toBe(2);
		expect(alex.cells[0]?.peakConcurrent).toBe(1);
	});

	it("parses and formats single and multi-assignee inputs safely", () => {
		expect(parseAssigneesRaw("Alex, Jordan; alex, , \"Maya\"")).toEqual(["Alex", "Jordan", "Maya"]);
		expect(parseAssigneesRaw(["Lucía", "Mateo"])).toEqual(["Lucía", "Mateo"]);
		expect(parseAssigneesRaw({ data: ["Ana", "Luis"] })).toEqual(["Ana", "Luis"]);
		expect(parseAssigneesRaw(null)).toEqual([]);
		expect(formatAssigneesInput(["Alex", " ", "Jordan"])).toBe("Alex, Jordan");
	});

	it("generates focused starter .base YAML without a redundant native Table view", () => {
		const enYaml = buildStarterBaseYaml("Bases Folio Demo", "en");
		const esYaml = buildStarterBaseYaml("Bases Folio Demo", "es");
		expect(enYaml).toContain("type: bases-folio-timeline");
		expect(enYaml).not.toContain("type: table");
		expect(esYaml).toContain("type: bases-folio-timeline");
		expect(esYaml).not.toContain("type: table");
	});

	it("disables overload alerts and Health Score penalty when capacityThreshold is 0 (Unlimited)", () => {
		const ds = makeTeamDataset();
		const wl = computeWorkloadSummary(ds, {
			capacityThreshold: 0,
			locale: "en",
			today: toUtcDate(2026, 11, 5)!,
		});
		expect(wl.capacityThreshold).toBe(0);
		expect(wl.overloadedOwners).toEqual([]);
		const alex = wl.owners.find((o) => o.owner === "Alex");
		expect(alex?.overloadedBuckets).toBe(0);
		expect(alex?.peakLoad).toBe(3); // Still reports real peak concurrency!
		expect(alex?.cells.every((c) => !c.isOverloaded)).toBe(true);

		const insights = computeScheduleInsights(ds, {
			capacityThreshold: 0,
			locale: "en",
			today: toUtcDate(2026, 11, 15)!,
		});
		expect(insights.overloadedOwners).toEqual([]);
		expect(insights.scoreBreakdown.map((b) => b.kind)).not.toContain("overload");

		const insightsWithCap = computeScheduleInsights(ds, {
			capacityThreshold: 2,
			locale: "en",
			today: toUtcDate(2026, 11, 15)!,
		});
		expect(insights.healthScore).toBeGreaterThan(insightsWithCap.healthScore);
	});

	it("computes bulk shift plans across scopes while preserving milestones and skipping undated tasks", () => {
		const ds = makeTeamDataset();
		ds.rows.push({
			filePath: "M1.md",
			fileName: "Launch milestone",
			groupKey: "",
			values: {},
			rawValues: {},
			startDate: toUtcDate(2026, 11, 12),
			endDate: toUtcDate(2026, 11, 12),
			progress: 0,
			status: "Planned",
			owner: "Alex",
			isMilestone: true,
		});
		const today = toUtcDate(2026, 11, 5)!;

		expect(computeBulkShiftPlan(ds.rows, 0, "all", today)).toEqual([]);

		const allPlus7 = computeBulkShiftPlan(ds.rows, 7, "all", today);
		// T1..T4 + M1 = 5 scheduled tasks; T5 undated is skipped
		expect(allPlus7.map((s) => s.filePath)).toEqual(["T1.md", "T2.md", "T3.md", "T4.md", "M1.md"]);
		expect(allPlus7[0]).toMatchObject({
			oldStart: "2026-12-01",
			oldEnd: "2026-12-10",
			newStart: "2026-12-08",
			newEnd: "2026-12-17",
		});
		const milestoneStep = allPlus7.find((s) => s.filePath === "M1.md")!;
		expect(milestoneStep.newStart).toBe("2026-12-19");
		expect(milestoneStep.newEnd).toBe("2026-12-19");

		const unfinishedMinus3 = computeBulkShiftPlan(ds.rows, -3, "unfinished", today);
		expect(unfinishedMinus3.map((s) => s.filePath)).toEqual(["T1.md", "T2.md", "T3.md", "M1.md"]);
		expect(unfinishedMinus3[0]).toMatchObject({
			newStart: "2026-11-28",
			newEnd: "2026-12-07",
		});

		const plannedPlus7 = computeBulkShiftPlan(ds.rows, 7, "planned", today);
		expect(plannedPlus7.map((s) => s.filePath)).toEqual(["T3.md", "M1.md"]);
	});
});

