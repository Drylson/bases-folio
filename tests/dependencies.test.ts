import { describe, expect, it } from "vitest";
import { toUtcDate } from "../src/gantt/date-parser";
import {
	computeCascadePlan,
	computeCriticalPath,
	parseDependsOnRaw,
	resolveDependencyGraph,
} from "../src/gantt/dependencies";
import type { NormalizedRow } from "../src/types";

function makeRow(
	fileName: string,
	start: string | null,
	end: string | null,
	dependsOn: string[] = [],
	isMilestone = false,
): NormalizedRow {
	const toD = (iso: string | null) => {
		if (!iso) return null;
		const [y, m, d] = iso.split("-").map(Number);
		return toUtcDate(y ?? 2026, (m ?? 1) - 1, d ?? 1);
	};
	return {
		filePath: `Tasks/${fileName}.md`,
		fileName,
		groupKey: "",
		values: {},
		rawValues: {},
		startDate: toD(start),
		endDate: toD(end),
		progress: 0,
		status: "Planned",
		dependsOn,
		isMilestone,
	};
}

describe("dependency parser and graph engine", () => {
	it("parses arrays, wikilinks with aliases/headings, and comma strings", () => {
		expect(parseDependsOnRaw(["[[Tasks/Alpha|A]]", "[[Beta#Specs]]", "Gamma"])).toEqual([
			"Tasks/Alpha",
			"Beta",
			"Gamma",
		]);
		expect(parseDependsOnRaw("[[Alpha]], [[Beta]]; Gamma")).toEqual([
			"Alpha",
			"Beta",
			"Gamma",
		]);
		expect(parseDependsOnRaw(null)).toEqual([]);
	});

	it("resolves edges, flags overlaps, self-references, and unresolved links", () => {
		const rows = [
			makeRow("A", "2026-12-01", "2026-12-05"),
			makeRow("B", "2026-12-04", "2026-12-08", ["A"]), // overlaps A (Dec 4 < Dec 5)
			makeRow("C", "2026-12-08", "2026-12-10", ["B", "Missing", "C"]), // same-day handoff ok, plus missing + self
		];
		const graph = resolveDependencyGraph(rows);
		expect(graph.edges.length).toBe(2);
		expect(graph.edges[0]?.isConflict).toBe(true);
		expect(graph.edges[1]?.isConflict).toBe(false);
		expect(graph.selfReferences).toEqual(["Tasks/C.md"]);
		expect(graph.unresolvedRefs.map((u) => u.ref)).toEqual(["Missing"]);
		expect(graph.cycles).toEqual([]);
	});

	it("detects circular dependencies safely without infinite recursion", () => {
		const rows = [
			makeRow("A", "2026-12-01", "2026-12-05", ["C"]),
			makeRow("B", "2026-12-06", "2026-12-10", ["A"]),
			makeRow("C", "2026-12-11", "2026-12-15", ["B"]),
		];
		const graph = resolveDependencyGraph(rows);
		expect(graph.cycles.length).toBe(1);
		expect(graph.cyclicPaths.size).toBe(3);

		const cp = computeCriticalPath(rows, graph.edges, graph.cyclicPaths);
		expect(cp.size).toBe(0);
		const plan = computeCascadePlan(rows, graph.edges, graph.cyclicPaths);
		expect(plan).toEqual([]);
	});

	it("computes CPM critical path and slack accurately across parallel branches", () => {
		const rows = [
			makeRow("A", "2026-12-01", "2026-12-05"), // 5 days (ES=0, EF=5)
			makeRow("B", "2026-12-06", "2026-12-10", ["A"]), // 5 days (ES=5, EF=10) -> critical
			makeRow("C", "2026-12-01", "2026-12-03"), // 3 days (ES=0, EF=3, LF=10 -> slack=7)
		];
		const graph = resolveDependencyGraph(rows);
		const cp = computeCriticalPath(rows, graph.edges, graph.cyclicPaths);

		expect(cp.get("Tasks/A.md")?.isCritical).toBe(true);
		expect(cp.get("Tasks/A.md")?.slackDays).toBe(0);
		expect(cp.get("Tasks/B.md")?.isCritical).toBe(true);
		expect(cp.get("Tasks/C.md")?.isCritical).toBe(false);
		expect(cp.get("Tasks/C.md")?.slackDays).toBe(7);
	});

	it("computes topological cascade plan preserving durations", () => {
		const rows = [
			makeRow("A", "2026-12-01", "2026-12-05"), // 5d
			makeRow("B", "2026-12-03", "2026-12-06", ["A"]), // 4d -> shifts to Dec 6..Dec 9
			makeRow("C", "2026-12-07", "2026-12-08", ["B"]), // 2d -> shifts to Dec 10..Dec 11
		];
		const graph = resolveDependencyGraph(rows);
		const plan = computeCascadePlan(rows, graph.edges, graph.cyclicPaths);
		expect(plan.length).toBe(2);
		expect(plan[0]).toMatchObject({
			fileName: "B",
			oldStart: "2026-12-03",
			newStart: "2026-12-06",
			newEnd: "2026-12-09",
			shiftDays: 3,
		});
		expect(plan[1]).toMatchObject({
			fileName: "C",
			oldStart: "2026-12-07",
			newStart: "2026-12-10",
			newEnd: "2026-12-11",
			shiftDays: 3,
		});
	});
});
