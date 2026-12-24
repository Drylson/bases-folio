import type { NormalizedDataset, ResolvedLocale } from "../types";
import { classifyStatusTone, diffUtcDays, formatIsoDate, normalizeToUtcDay } from "./date-parser";
import {
	computeCascadePlan,
	computeCriticalPath,
	resolveDependencyGraph,
	type CascadeStep,
	type UnresolvedDependency,
} from "./dependencies";
import { computeWorkloadSummary, type WorkloadSummary } from "./workload";

export interface InsightTaskItem {
	filePath: string;
	fileName: string;
	detail: string;
}

export interface ScheduleConflictItem {
	fromPath: string;
	fromName: string;
	toPath: string;
	toName: string;
	overlapDays: number;
}

export interface SlippedBaselineItem {
	filePath: string;
	fileName: string;
	baselineEndIso: string;
	currentEndIso: string;
	varianceDays: number;
}

export interface HealthDeduction {
	kind: "overdue" | "conflicts" | "cycles" | "overload" | "slippage" | "unscheduled";
	count: number;
	penalty: number;
}

export interface ScheduleInsights {
	healthScore: number;
	healthGrade: "good" | "warn" | "risk";
	scoreBreakdown: HealthDeduction[];
	totalDurationDays: number;
	overdueItems: InsightTaskItem[];
	conflictEdges: ScheduleConflictItem[];
	cycles: string[][];
	unresolvedDeps: UnresolvedDependency[];
	selfRefs: InsightTaskItem[];
	cascadePlan: CascadeStep[];
	cascadeCount: number;
	criticalChain: InsightTaskItem[];
	slippedItems: SlippedBaselineItem[];
	overloadedOwners: string[];
	unscheduledItems: InsightTaskItem[];
	workload: WorkloadSummary;
}

function resolveEnd(start: Date | null, end: Date | null): Date | null {
	const s = start ? normalizeToUtcDay(start) : null;
	const e = end ? normalizeToUtcDay(end) : null;
	if (s && e) {
		return s.getTime() <= e.getTime() ? e : s;
	}
	return e ?? s;
}

function resolveStart(start: Date | null, end: Date | null): Date | null {
	const s = start ? normalizeToUtcDay(start) : null;
	const e = end ? normalizeToUtcDay(end) : null;
	if (s && e) {
		return s.getTime() <= e.getTime() ? s : e;
	}
	return s ?? e;
}

/**
 * Computes a comprehensive Schedule Health & Risk Audit combining dependencies,
 * CPM critical path, baseline slippage, cascade preview, and owner workload.
 */
export function computeScheduleInsights(
	dataset: NormalizedDataset,
	options: { capacityThreshold: number; locale: ResolvedLocale; today?: Date },
): ScheduleInsights {
	const today = normalizeToUtcDay(options.today ?? new Date());
	const rowByPath = new Map(dataset.rows.map((r) => [r.filePath, r]));
	const graph = resolveDependencyGraph(dataset.rows);
	const criticalMap = computeCriticalPath(dataset.rows, graph.edges, graph.cyclicPaths);
	const cascadePlan = computeCascadePlan(dataset.rows, graph.edges, graph.cyclicPaths);
	const workload = computeWorkloadSummary(dataset, {
		capacityThreshold: options.capacityThreshold,
		locale: options.locale,
		today,
	});

	const overdueItems: InsightTaskItem[] = [];
	const unscheduledItems: InsightTaskItem[] = [];
	const slippedItems: SlippedBaselineItem[] = [];
	const criticalChain: InsightTaskItem[] = [];

	let earliestStart: Date | null = null;
	let latestEnd: Date | null = null;

	for (const row of dataset.rows) {
		const start = resolveStart(row.startDate, row.endDate);
		const end = resolveEnd(row.startDate, row.endDate);

		if (!start || !end) {
			unscheduledItems.push({
				filePath: row.filePath,
				fileName: row.fileName,
				detail: row.status || "",
			});
			continue;
		}

		if (!earliestStart || start.getTime() < earliestStart.getTime()) {
			earliestStart = start;
		}
		if (!latestEnd || end.getTime() > latestEnd.getTime()) {
			latestEnd = end;
		}

		const tone = classifyStatusTone(row.status, row.progress, end, today, true);
		if (tone === "overdue") {
			const daysLate = Math.max(1, diffUtcDays(end, today));
			overdueItems.push({
				filePath: row.filePath,
				fileName: row.fileName,
				detail: `-${daysLate}d`,
			});
		}

		if (row.baselineEnd) {
			const baseEnd = normalizeToUtcDay(row.baselineEnd);
			const varianceDays = diffUtcDays(baseEnd, end);
			if (varianceDays > 0) {
				slippedItems.push({
					filePath: row.filePath,
					fileName: row.fileName,
					baselineEndIso: formatIsoDate(baseEnd),
					currentEndIso: formatIsoDate(end),
					varianceDays,
				});
			}
		}

		const cp = criticalMap.get(row.filePath);
		if (cp?.isCritical) {
			criticalChain.push({
				filePath: row.filePath,
				fileName: row.fileName,
				detail: `${formatIsoDate(start)} → ${formatIsoDate(end)}`,
			});
		}
	}

	const conflictEdges: ScheduleConflictItem[] = [];
	for (const edge of graph.edges) {
		if (!edge.isConflict) continue;
		const fromRow = rowByPath.get(edge.fromPath);
		const toRow = rowByPath.get(edge.toPath);
		const fromEnd = fromRow ? resolveEnd(fromRow.startDate, fromRow.endDate) : null;
		const toStart = toRow ? resolveStart(toRow.startDate, toRow.endDate) : null;
		const overlapDays = fromEnd && toStart ? Math.max(1, diffUtcDays(toStart, fromEnd)) : 1;
		conflictEdges.push({
			fromPath: edge.fromPath,
			fromName: fromRow?.fileName ?? edge.fromPath,
			toPath: edge.toPath,
			toName: toRow?.fileName ?? edge.toPath,
			overlapDays,
		});
	}

	const selfRefs: InsightTaskItem[] = graph.selfReferences.map((path) => ({
		filePath: path,
		fileName: rowByPath.get(path)?.fileName ?? path,
		detail: path,
	}));

	const cyclesNamed = graph.cycles.map((cycle) =>
		cycle.map((path) => rowByPath.get(path)?.fileName ?? path),
	);

	// Bounded penalty model (transparent and deterministic 0–100 score)
	const penaltyOverdue = Math.min(35, overdueItems.length * 10);
	const penaltyConflicts = Math.min(25, conflictEdges.length * 8);
	const penaltyCycles = Math.min(20, graph.cycles.length * 15);
	const penaltyOverload = Math.min(15, workload.overloadedOwners.length * 7);
	const penaltySlippage = Math.min(15, slippedItems.length * 5);
	const penaltyUnscheduled = Math.min(10, unscheduledItems.length * 2);

	const scoreBreakdown: HealthDeduction[] = [];
	if (penaltyOverdue > 0) scoreBreakdown.push({ kind: "overdue", count: overdueItems.length, penalty: penaltyOverdue });
	if (penaltyConflicts > 0) scoreBreakdown.push({ kind: "conflicts", count: conflictEdges.length, penalty: penaltyConflicts });
	if (penaltyCycles > 0) scoreBreakdown.push({ kind: "cycles", count: graph.cycles.length, penalty: penaltyCycles });
	if (penaltyOverload > 0) scoreBreakdown.push({ kind: "overload", count: workload.overloadedOwners.length, penalty: penaltyOverload });
	if (penaltySlippage > 0) scoreBreakdown.push({ kind: "slippage", count: slippedItems.length, penalty: penaltySlippage });
	if (penaltyUnscheduled > 0) scoreBreakdown.push({ kind: "unscheduled", count: unscheduledItems.length, penalty: penaltyUnscheduled });

	const rawScore =
		100 -
		penaltyOverdue -
		penaltyConflicts -
		penaltyCycles -
		penaltyOverload -
		penaltySlippage -
		penaltyUnscheduled;
	const healthScore = Math.max(0, Math.min(100, Math.round(rawScore)));
	const healthGrade: "good" | "warn" | "risk" =
		healthScore >= 80 ? "good" : healthScore >= 55 ? "warn" : "risk";

	const totalDurationDays =
		earliestStart && latestEnd ? Math.max(1, diffUtcDays(earliestStart, latestEnd) + 1) : 0;

	return {
		healthScore,
		healthGrade,
		scoreBreakdown,
		totalDurationDays,
		overdueItems,
		conflictEdges,
		cycles: cyclesNamed,
		unresolvedDeps: graph.unresolvedRefs,
		selfRefs,
		cascadePlan,
		cascadeCount: cascadePlan.length,
		criticalChain,
		slippedItems: slippedItems.sort((a, b) => b.varianceDays - a.varianceDays),
		overloadedOwners: workload.overloadedOwners,
		unscheduledItems,
		workload,
	};
}
