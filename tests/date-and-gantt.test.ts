import { describe, expect, it } from "vitest";
import {
	classifyStatusTone,
	formatIsoDate,
	isIsoDateString,
	parseFlexibleDate,
	parseProgress,
	toUtcDate,
} from "../src/gantt/date-parser";
import { buildGanttLayout, resolveRowDates } from "../src/gantt/layout";
import { buildGanttSvgString } from "../src/gantt/svg-renderer";
import type { NormalizedDataset } from "../src/types";

function makeSampleDataset(): NormalizedDataset {
	return {
		title: "Q1 Roadmap & Launch",
		baseName: "Roadmap",
		generatedAt: new Date(Date.UTC(2026, 11, 23)),
		columns: [
			{ id: "file.name", label: "Item" },
			{ id: "note.status", label: "Status" },
			{ id: "note.start", label: "Start" },
			{ id: "note.due", label: "Due" },
		],
		groups: ["Core", "Marketing"],
		rows: [
			{
				filePath: "Core/Alpha.md",
				fileName: "Alpha <Spec>",
				groupKey: "Core",
				values: {
					"file.name": "Alpha <Spec>",
					"note.status": "Done",
					"note.start": "2026-12-01",
					"note.due": "2026-12-10",
				},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 1),
				endDate: toUtcDate(2026, 11, 10),
				progress: 100,
				status: "Done",
				isMilestone: false,
			},
			{
				filePath: "Core/Beta.md",
				fileName: "Beta overdue",
				groupKey: "Core",
				values: {
					"file.name": "Beta overdue",
					"note.status": "In progress",
					"note.start": "2026-12-05",
					"note.due": "2026-12-15",
				},
				rawValues: {},
				startDate: toUtcDate(2026, 11, 5),
				endDate: toUtcDate(2026, 11, 15),
				progress: 40,
				status: "In progress",
				isMilestone: false,
			},
			{
				filePath: "Marketing/Launch.md",
				fileName: "Launch milestone",
				groupKey: "Marketing",
				values: {
					"file.name": "Launch milestone",
					"note.status": "Planned",
					"note.start": "",
					"note.due": "2027-01-05",
				},
				rawValues: {},
				startDate: null,
				endDate: toUtcDate(2027, 0, 5),
				progress: 0,
				status: "Planned",
				isMilestone: true,
			},
			{
				filePath: "Marketing/Backlog.md",
				fileName: "Undated idea",
				groupKey: "Marketing",
				values: {
					"file.name": "Undated idea",
					"note.status": "Bloqueado",
					"note.start": "",
					"note.due": "",
				},
				rawValues: {},
				startDate: null,
				endDate: null,
				progress: null,
				status: "Bloqueado",
				isMilestone: false,
			},
		],
	};
}

describe("date parsing and progress normalization", () => {
	it("parses diverse date formats safely", () => {
		expect(formatIsoDate(parseFlexibleDate("2026-12-23"))).toBe("2026-12-23");
		expect(formatIsoDate(parseFlexibleDate("2026/01/05"))).toBe("2026-01-05");
		expect(formatIsoDate(parseFlexibleDate("2026.02.14"))).toBe("2026-02-14");
		expect(formatIsoDate(parseFlexibleDate("20260309"))).toBe("2026-03-09");
		expect(formatIsoDate(parseFlexibleDate("23/12/2026"))).toBe("2026-12-23");
		expect(formatIsoDate(parseFlexibleDate("2026-12-23T18:30:00Z"))).toBe("2026-12-23");
		expect(formatIsoDate(parseFlexibleDate(Date.UTC(2026, 11, 23)))).toBe("2026-12-23");
		expect(parseFlexibleDate("not-a-date")).toBeNull();
		expect(parseFlexibleDate("2026-02-30")).toBeNull();
		expect(isIsoDateString("2026-12-23")).toBe(true);
		expect(isIsoDateString("2026-02-30")).toBe(false);
		expect(isIsoDateString("")).toBe(true);
	});

	it("normalizes progress values and clamps out-of-range inputs", () => {
		expect(parseProgress(0.75)).toBe(75);
		expect(parseProgress(45)).toBe(45);
		expect(parseProgress("60%")).toBe(60);
		expect(parseProgress("0,5")).toBe(50);
		expect(parseProgress(150)).toBe(100);
		expect(parseProgress(-10)).toBe(0);
		expect(parseProgress(true)).toBe(100);
		expect(parseProgress("abc")).toBeNull();
	});

	it("classifies English and Spanish statuses and overdue flags", () => {
		const today = toUtcDate(2026, 11, 23)!;
		expect(classifyStatusTone("Completado", 0, toUtcDate(2026, 11, 1), today, true)).toBe("done");
		expect(classifyStatusTone("Bloqueado", 20, toUtcDate(2026, 11, 30), today, true)).toBe("blocked");
		expect(classifyStatusTone("En curso", 50, toUtcDate(2026, 11, 10), today, true)).toBe("overdue");
		expect(classifyStatusTone("En curso", 50, toUtcDate(2026, 11, 10), today, false)).toBe("in-progress");
		expect(classifyStatusTone("Planned", 0, toUtcDate(2027, 0, 10), today, true)).toBe("planned");
	});
});

describe("Gantt layout and SVG renderer", () => {
	it("auto-swaps inverted dates and treats single-date rows as milestones", () => {
		const swapped = resolveRowDates({
			filePath: "x.md",
			fileName: "x",
			groupKey: "",
			values: {},
			rawValues: {},
			startDate: toUtcDate(2026, 11, 20),
			endDate: toUtcDate(2026, 11, 10),
			progress: 0,
			status: "",
			isMilestone: false,
		});
		expect(formatIsoDate(swapped?.startDate ?? null)).toBe("2026-12-10");
		expect(formatIsoDate(swapped?.endDate ?? null)).toBe("2026-12-20");

		const milestone = resolveRowDates({
			filePath: "m.md",
			fileName: "m",
			groupKey: "",
			values: {},
			rawValues: {},
			startDate: null,
			endDate: toUtcDate(2026, 11, 25),
			progress: 0,
			status: "",
			isMilestone: false,
		});
		expect(milestone?.isMilestone).toBe(true);
	});

	it("builds valid layouts across day, week, month, and quarter zoom scales", () => {
		const dataset = makeSampleDataset();
		const today = toUtcDate(2026, 11, 23)!;

		for (const scale of ["day", "week", "month", "quarter"] as const) {
			const layout = buildGanttLayout(dataset, {
				scale,
				locale: "es",
				highlightOverdue: true,
				today,
			});
			expect(layout.bars.length).toBe(3);
			expect(layout.groupHeaders.length).toBe(2);
			expect(layout.ticks.length).toBeGreaterThan(0);
			expect(layout.kpis.totalItems).toBe(4);
			expect(layout.kpis.scheduledItems).toBe(3);
			expect(layout.kpis.unscheduledItems).toBe(1);
			expect(layout.kpis.completedItems).toBe(1);
			expect(layout.kpis.overdueItems).toBe(1);
			expect(layout.kpis.blockedItems).toBe(1);
			expect(layout.todayX).not.toBeNull();
		}
	});

	it("renders XML-safe standalone SVG escaping special characters", () => {
		const dataset = makeSampleDataset();
		const layout = buildGanttLayout(dataset, {
			scale: "week",
			locale: "en",
			highlightOverdue: true,
			today: toUtcDate(2026, 11, 23)!,
		});
		const svg = buildGanttSvgString(layout, "en", "slate", "Q1 <Roadmap> & Plan");
		expect(svg.startsWith("<svg ")).toBe(true);
		expect(svg.endsWith("</svg>")).toBe(true);
		expect(svg).toContain("Q1 &lt;Roadmap&gt; &amp; Plan");
		expect(svg).toContain("Alpha &lt;Spec&gt;");
		expect(svg).not.toContain("<Spec>");
		expect(svg).toContain("<polygon"); // milestone diamond
	});

	it("treats Done status with progress 0 as 100% in KPIs and bar fill", () => {
		const dataset: NormalizedDataset = {
			title: "Done check",
			baseName: "Done check",
			generatedAt: new Date(Date.UTC(2026, 11, 24)),
			columns: [{ id: "file.name", label: "Item" }],
			groups: [""],
			rows: [
				{
					filePath: "Task.md",
					fileName: "Finished task",
					groupKey: "",
					values: { "file.name": "Finished task" },
					rawValues: {},
					startDate: toUtcDate(2026, 11, 1),
					endDate: toUtcDate(2026, 11, 5),
					progress: 0,
					status: "Done",
					isMilestone: false,
				},
			],
		};

		const layout = buildGanttLayout(dataset, {
			scale: "week",
			locale: "en",
			highlightOverdue: true,
			today: toUtcDate(2026, 11, 24)!,
		});
		expect(layout.kpis.completedItems).toBe(1);
		expect(layout.kpis.averageProgress).toBe(100);
		expect(layout.bars[0]?.progress).toBe(100);
		expect(layout.bars[0]?.progressWidth).toBe(layout.bars[0]?.width);
	});

	it("computes priorityTone and owner on GanttBar and renders SVG priority dots and tooltips", () => {
		const dataset: NormalizedDataset = {
			title: "Priority test",
			baseName: "Priority test",
			generatedAt: new Date(Date.UTC(2026, 11, 24)),
			columns: [{ id: "file.name", label: "Item" }],
			groups: [""],
			rows: [
				{
					filePath: "High.md",
					fileName: "High task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 1),
					endDate: toUtcDate(2026, 11, 5),
					progress: 50,
					status: "In progress",
					priority: "Alta",
					owner: "Lucía & Co <Dev>",
					isMilestone: false,
				},
				{
					filePath: "Medium.md",
					fileName: "Medium task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 2),
					endDate: toUtcDate(2026, 11, 6),
					progress: 20,
					status: "In progress",
					priority: "Medium",
					owner: "Alex",
					isMilestone: false,
				},
				{
					filePath: "Low.md",
					fileName: "Low task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 3),
					endDate: toUtcDate(2026, 11, 7),
					progress: 0,
					status: "Planned",
					priority: "Baja",
					owner: "",
					isMilestone: false,
				},
				{
					filePath: "Custom.md",
					fileName: "Custom task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 4),
					endDate: toUtcDate(2026, 11, 8),
					progress: 10,
					status: "In progress",
					priority: "Blocker",
					owner: "Jordan",
					isMilestone: false,
				},
				{
					filePath: "None.md",
					fileName: "No priority task",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 5),
					endDate: toUtcDate(2026, 11, 9),
					progress: 0,
					status: "Planned",
					priority: "",
					owner: "",
					isMilestone: false,
				},
			],
		};

		const layout = buildGanttLayout(dataset, {
			scale: "week",
			locale: "es",
			highlightOverdue: false,
			today: toUtcDate(2026, 11, 10)!,
		});
		expect(layout.bars.map((b) => b.priorityTone)).toEqual(["high", "medium", "low", "custom", ""]);
		expect(layout.bars.map((b) => b.priority)).toEqual(["Alta", "Medium", "Baja", "Blocker", ""]);
		expect(layout.bars.map((b) => b.owner)).toEqual(["Lucía & Co <Dev>", "Alex", "", "Jordan", ""]);

		const svg = buildGanttSvgString(layout, "es", "slate", "Prioridades");
		expect(svg).not.toContain('<circle cx="14"');
		expect(svg).toContain('<polygon points="14,');
		expect(svg).toContain('<rect x="9.5"');
		expect(svg).toContain('fill="#be185d"');
		expect(svg).toContain('fill="#6366f1"');
		expect(svg).toContain('fill="#94a3b8"');
		expect(svg).toContain("Alta · Lucía &amp; Co &lt;Dev&gt;");
		expect(svg).not.toContain("<Dev>");
	});

	it("supports year zoom, weekend bands, dependency arrows, critical path, and baseline ghost bars", () => {
		const dataset: NormalizedDataset = {
			title: "V2 Gantt",
			baseName: "V2 Gantt",
			generatedAt: toUtcDate(2026, 11, 24)!,
			columns: [{ id: "file.name", label: "Item" }],
			groups: [""],
			rows: [
				{
					filePath: "A.md",
					fileName: "Phase A",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 1),
					endDate: toUtcDate(2026, 11, 10),
					baselineStart: toUtcDate(2026, 11, 1),
					baselineEnd: toUtcDate(2026, 11, 7),
					progress: 50,
					status: "In progress",
					isMilestone: false,
				},
				{
					filePath: "B.md",
					fileName: "Phase B",
					groupKey: "",
					values: {},
					rawValues: {},
					startDate: toUtcDate(2026, 11, 8),
					endDate: toUtcDate(2026, 11, 18),
					dependsOn: ["Phase A"],
					progress: 0,
					status: "Planned",
					isMilestone: false,
				},
			],
		};

		const weekLayout = buildGanttLayout(dataset, {
			scale: "week",
			locale: "en",
			highlightOverdue: false,
			showWeekends: true,
			today: toUtcDate(2026, 11, 5)!,
		});
		expect(weekLayout.weekendBands.length).toBeGreaterThan(0);
		expect(weekLayout.dependencies.length).toBe(1);
		expect(weekLayout.conflictCount).toBe(1);
		expect(weekLayout.hasAnyBaseline).toBe(true);
		expect(weekLayout.bars[0]?.varianceDays).toBe(3);

		const yearLayout = buildGanttLayout(dataset, {
			scale: "year",
			locale: "en",
			highlightOverdue: false,
			today: toUtcDate(2026, 11, 5)!,
		});
		expect(yearLayout.ticks.some((tk) => tk.label === "H1" || tk.label === "H2")).toBe(true);
		expect(yearLayout.weekendBands.length).toBe(0);

		const svg = buildGanttSvgString(weekLayout, "en", "slate", "V2 Chart", {
			showWeekends: true,
			showDependencies: true,
			showCriticalPath: true,
			showBaseline: true,
		});
		expect(svg).toContain('marker-end="url(#bf-arrow-conflict)"');
		expect(svg).toContain("+3d");
		expect(svg).toContain('stroke="#dc2626"');
		expect(svg).toContain("#0891b2");
	});
});
