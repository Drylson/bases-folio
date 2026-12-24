import type { NormalizedRow } from "../types";
import { addUtcDays, diffUtcDays, formatIsoDate, normalizeToUtcDay } from "./date-parser";

export interface DependencyEdge {
	fromPath: string;
	toPath: string;
	isConflict: boolean;
}

export interface UnresolvedDependency {
	filePath: string;
	fileName: string;
	ref: string;
}

export interface DependencyGraph {
	edges: DependencyEdge[];
	resolvedByTarget: Map<string, string[]>;
	selfReferences: string[];
	unresolvedRefs: UnresolvedDependency[];
	cycles: string[][];
	cyclicPaths: Set<string>;
}

export interface CriticalPathEntry {
	isCritical: boolean;
	slackDays: number;
	earliestStart: Date;
	earliestFinish: Date;
}

export interface CascadeStep {
	filePath: string;
	fileName: string;
	oldStart: string;
	oldEnd: string;
	newStart: string;
	newEnd: string;
	shiftDays: number;
}

function normalizeRefToken(raw: string): string {
	let token = raw.trim();
	// Strip outer wikilink brackets [[...]] without regex lookbehinds
	if (token.startsWith("[[") && token.endsWith("]]")) {
		token = token.slice(2, -2).trim();
	}
	// Strip alias after |
	const pipeIdx = token.indexOf("|");
	if (pipeIdx >= 0) {
		token = token.slice(0, pipeIdx).trim();
	}
	// Strip heading/block fragment after #
	const hashIdx = token.indexOf("#");
	if (hashIdx >= 0) {
		token = token.slice(0, hashIdx).trim();
	}
	// Strip surrounding quotes if present
	if (
		(token.startsWith('"') && token.endsWith('"')) ||
		(token.startsWith("'") && token.endsWith("'"))
	) {
		token = token.slice(1, -1).trim();
	}
	return token;
}

function splitListString(text: string): string[] {
	const results: string[] = [];
	let current = "";
	let inBrackets = false;

	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i] ?? "";
		const next = text[i + 1] ?? "";
		if (ch === "[" && next === "[") {
			inBrackets = true;
			current += "[[";
			i += 1;
			continue;
		}
		if (ch === "]" && next === "]") {
			inBrackets = false;
			current += "]]";
			i += 1;
			continue;
		}
		if (!inBrackets && (ch === "," || ch === ";")) {
			const cleaned = normalizeRefToken(current);
			if (cleaned) {
				results.push(cleaned);
			}
			current = "";
			continue;
		}
		current += ch;
	}

	const tail = normalizeRefToken(current);
	if (tail) {
		results.push(tail);
	}
	return results;
}

/**
 * Parses frontmatter `depends_on` values safely across arrays, comma/semicolon strings,
 * and Obsidian wikilinks (`[[Task]]`, `[[Folder/Task|Alias]]`, `[[Task#Section]]`).
 */
export function parseDependsOnRaw(raw: unknown): string[] {
	if (raw === null || raw === undefined) {
		return [];
	}

	const out: string[] = [];
	const pushUnique = (val: string) => {
		const cleaned = normalizeRefToken(val);
		if (cleaned && !out.includes(cleaned)) {
			out.push(cleaned);
		}
	};

	const visit = (item: unknown) => {
		if (item === null || item === undefined) {
			return;
		}
		if (Array.isArray(item)) {
			for (const entry of item) {
				visit(entry);
			}
			return;
		}
		if (typeof item === "string") {
			const trimmed = item.trim();
			if (!trimmed || trimmed === "null" || trimmed === "undefined") {
				return;
			}
			// Handle Bases ListValue stringification or inline JSON/comma strings
			for (const token of splitListString(trimmed)) {
				pushUnique(token);
			}
			return;
		}
		if (typeof item === "object") {
			const candidate = item as {
				data?: unknown;
				path?: unknown;
				link?: unknown;
				toString?: () => string;
			};
			if (Array.isArray(candidate.data)) {
				visit(candidate.data);
				return;
			}
			if (typeof candidate.path === "string") {
				pushUnique(candidate.path);
				return;
			}
			if (typeof candidate.link === "string") {
				pushUnique(candidate.link);
				return;
			}
			if (typeof candidate.toString === "function") {
				const str = candidate.toString();
				if (str && str !== "[object Object]") {
					visit(str);
				}
			}
		}
	};

	visit(raw);
	return out;
}

function resolveDatesForRow(row: NormalizedRow): { start: Date; end: Date; isMilestone: boolean } | null {
	const s = row.startDate ? normalizeToUtcDay(row.startDate) : null;
	const e = row.endDate ? normalizeToUtcDay(row.endDate) : null;
	if (!s && !e) {
		return null;
	}
	if (s && !e) {
		return { start: s, end: s, isMilestone: true };
	}
	if (!s && e) {
		return { start: e, end: e, isMilestone: true };
	}
	if (s && e) {
		if (s.getTime() > e.getTime()) {
			return { start: e, end: s, isMilestone: false };
		}
		return { start: s, end: e, isMilestone: row.isMilestone || s.getTime() === e.getTime() };
	}
	return null;
}

function stripMdExt(path: string): string {
	return path.toLowerCase().endsWith(".md") ? path.slice(0, -3) : path;
}

function matchRowPath(ref: string, rows: NormalizedRow[]): string | null {
	const clean = normalizeRefToken(ref).replace(/\\/g, "/");
	if (!clean) {
		return null;
	}
	const refLower = clean.toLowerCase();
	const refNoExt = stripMdExt(refLower);

	// 1. Exact filePath (with or without .md)
	for (const row of rows) {
		const pathLower = row.filePath.replace(/\\/g, "/").toLowerCase();
		if (pathLower === refLower || stripMdExt(pathLower) === refNoExt) {
			return row.filePath;
		}
	}

	// 2. Exact basename (fileName) match
	for (const row of rows) {
		if (row.fileName.toLowerCase() === refNoExt) {
			return row.filePath;
		}
	}

	// 3. Path suffix match (e.g. "Sub/Task" matches "Projects/Sub/Task.md")
	const suffixWithSlash = `/${refNoExt}`;
	for (const row of rows) {
		const pathNoExt = stripMdExt(row.filePath.replace(/\\/g, "/").toLowerCase());
		if (pathNoExt.endsWith(suffixWithSlash)) {
			return row.filePath;
		}
	}

	return null;
}

/**
 * Resolves finish-to-start dependency edges, flags overlaps/conflicts, self-references,
 * unresolved references, and circular dependency chains.
 */
export function resolveDependencyGraph(rows: NormalizedRow[]): DependencyGraph {
	const rowByPath = new Map<string, NormalizedRow>();
	for (const row of rows) {
		rowByPath.set(row.filePath, row);
	}

	const edges: DependencyEdge[] = [];
	const edgeKeySet = new Set<string>();
	const resolvedByTarget = new Map<string, string[]>();
	const selfReferences: string[] = [];
	const unresolvedRefs: UnresolvedDependency[] = [];

	for (const row of rows) {
		const rawRefs = row.dependsOn ?? [];
		const predecessors: string[] = [];
		for (const ref of rawRefs) {
			const matched = matchRowPath(ref, rows);
			if (!matched) {
				unresolvedRefs.push({ filePath: row.filePath, fileName: row.fileName, ref });
				continue;
			}
			if (matched === row.filePath) {
				if (!selfReferences.includes(row.filePath)) {
					selfReferences.push(row.filePath);
				}
				continue;
			}
			if (!predecessors.includes(matched)) {
				predecessors.push(matched);
			}
			const edgeKey = `${matched}=>${row.filePath}`;
			if (edgeKeySet.has(edgeKey)) {
				continue;
			}
			edgeKeySet.add(edgeKey);

			const predRow = rowByPath.get(matched);
			const predDates = predRow ? resolveDatesForRow(predRow) : null;
			const succDates = resolveDatesForRow(row);
			// Same-day handoff allowed; conflict when successor starts strictly before predecessor finishes
			const isConflict = Boolean(
				predDates && succDates && succDates.start.getTime() < predDates.end.getTime(),
			);
			edges.push({
				fromPath: matched,
				toPath: row.filePath,
				isConflict,
			});
		}
		if (predecessors.length > 0) {
			resolvedByTarget.set(row.filePath, predecessors);
		}
	}

	// Cycle detection using DFS coloring (0=unvisited, 1=visiting, 2=visited)
	const adjacency = new Map<string, string[]>();
	for (const edge of edges) {
		const list = adjacency.get(edge.fromPath) ?? [];
		list.push(edge.toPath);
		adjacency.set(edge.fromPath, list);
	}

	const color = new Map<string, number>();
	const stack: string[] = [];
	const cycles: string[][] = [];
	const cycleSignatures = new Set<string>();
	const cyclicPaths = new Set<string>();

	const dfs = (node: string) => {
		color.set(node, 1);
		stack.push(node);

		for (const next of adjacency.get(node) ?? []) {
			const nextColor = color.get(next) ?? 0;
			if (nextColor === 1) {
				const startIdx = stack.indexOf(next);
				if (startIdx >= 0) {
					const cycle = stack.slice(startIdx);
					const sig = [...cycle].sort().join("|");
					if (!cycleSignatures.has(sig)) {
						cycleSignatures.add(sig);
						cycles.push([...cycle, next]);
					}
					for (const member of cycle) {
						cyclicPaths.add(member);
					}
				}
			} else if (nextColor === 0) {
				dfs(next);
			}
		}

		stack.pop();
		color.set(node, 2);
	};

	for (const row of rows) {
		if ((color.get(row.filePath) ?? 0) === 0) {
			dfs(row.filePath);
		}
	}

	return {
		edges,
		resolvedByTarget,
		selfReferences,
		unresolvedRefs,
		cycles,
		cyclicPaths,
	};
}

/**
 * Computes Critical Path Method (CPM) forward/backward pass over non-cyclic dated tasks.
 * Returns slackDays (0 = on the critical path) for every eligible task.
 */
export function computeCriticalPath(
	rows: NormalizedRow[],
	edges: DependencyEdge[],
	cyclicPaths: Set<string>,
): Map<string, CriticalPathEntry> {
	const result = new Map<string, CriticalPathEntry>();
	const dated = new Map<string, { start: Date; end: Date; durationDays: number }>();

	let originDate: Date | null = null;
	for (const row of rows) {
		if (cyclicPaths.has(row.filePath)) {
			continue;
		}
		const dates = resolveDatesForRow(row);
		if (!dates) {
			continue;
		}
		const durationDays = dates.isMilestone ? 0 : Math.max(1, diffUtcDays(dates.start, dates.end) + 1);
		dated.set(row.filePath, {
			start: dates.start,
			end: dates.end,
			durationDays,
		});
		if (!originDate || dates.start.getTime() < originDate.getTime()) {
			originDate = dates.start;
		}
	}

	if (!originDate || dated.size === 0) {
		return result;
	}

	const validEdges = edges.filter((e) => dated.has(e.fromPath) && dated.has(e.toPath));
	const preds = new Map<string, string[]>();
	const succs = new Map<string, string[]>();
	const inDegree = new Map<string, number>();

	for (const path of dated.keys()) {
		preds.set(path, []);
		succs.set(path, []);
		inDegree.set(path, 0);
	}
	for (const edge of validEdges) {
		preds.get(edge.toPath)?.push(edge.fromPath);
		succs.get(edge.fromPath)?.push(edge.toPath);
		inDegree.set(edge.toPath, (inDegree.get(edge.toPath) ?? 0) + 1);
	}

	// Kahn's topological sort
	const queue: string[] = [];
	for (const [path, deg] of inDegree.entries()) {
		if (deg === 0) {
			queue.push(path);
		}
	}
	const topoOrder: string[] = [];
	while (queue.length > 0) {
		const node = queue.shift();
		if (!node) continue;
		topoOrder.push(node);
		for (const next of succs.get(node) ?? []) {
			const nextDeg = (inDegree.get(next) ?? 1) - 1;
			inDegree.set(next, nextDeg);
			if (nextDeg === 0) {
				queue.push(next);
			}
		}
	}

	if (topoOrder.length === 0) {
		return result;
	}

	// Forward pass (ES/EF measured in days from originDate)
	const es = new Map<string, number>();
	const ef = new Map<string, number>();
	let projectFinish = 0;

	for (const path of topoOrder) {
		const info = dated.get(path);
		if (!info) continue;
		const actualStart = diffUtcDays(originDate, info.start);
		let earlyStart = actualStart;
		for (const p of preds.get(path) ?? []) {
			const pFinish = ef.get(p);
			if (pFinish !== undefined && pFinish > earlyStart) {
				earlyStart = pFinish;
			}
		}
		const earlyFinish = earlyStart + info.durationDays;
		es.set(path, earlyStart);
		ef.set(path, earlyFinish);
		if (earlyFinish > projectFinish) {
			projectFinish = earlyFinish;
		}
	}

	// Backward pass (LS/LF)
	const ls = new Map<string, number>();
	const lf = new Map<string, number>();

	for (let i = topoOrder.length - 1; i >= 0; i -= 1) {
		const path = topoOrder[i];
		if (!path) continue;
		const info = dated.get(path);
		if (!info) continue;
		let lateFinish = projectFinish;
		for (const s of succs.get(path) ?? []) {
			const sStart = ls.get(s);
			if (sStart !== undefined && sStart < lateFinish) {
				lateFinish = sStart;
			}
		}
		const lateStart = lateFinish - info.durationDays;
		lf.set(path, lateFinish);
		ls.set(path, lateStart);

		const earlyStart = es.get(path) ?? 0;
		const earlyFinish = ef.get(path) ?? 0;
		const slackDays = Math.max(0, Math.round(lateStart - earlyStart));
		result.set(path, {
			isCritical: slackDays <= 0,
			slackDays,
			earliestStart: addUtcDays(originDate, earlyStart),
			earliestFinish: addUtcDays(originDate, earlyFinish),
		});
	}

	return result;
}

/**
 * Computes a topological cascade rescheduling plan shifting downstream tasks that
 * start before their predecessor finishes, preserving every task's original duration.
 */
export function computeCascadePlan(
	rows: NormalizedRow[],
	edges: DependencyEdge[],
	cyclicPaths: Set<string>,
): CascadeStep[] {
	const rowByPath = new Map<string, NormalizedRow>();
	const working = new Map<string, { start: Date; end: Date; isMilestone: boolean; durationDays: number }>();
	const original = new Map<string, { start: Date; end: Date }>();

	for (const row of rows) {
		rowByPath.set(row.filePath, row);
		if (cyclicPaths.has(row.filePath)) {
			continue;
		}
		const dates = resolveDatesForRow(row);
		if (!dates) {
			continue;
		}
		const durationDays = dates.isMilestone ? 1 : Math.max(1, diffUtcDays(dates.start, dates.end) + 1);
		working.set(row.filePath, {
			start: dates.start,
			end: dates.end,
			isMilestone: dates.isMilestone,
			durationDays,
		});
		original.set(row.filePath, { start: dates.start, end: dates.end });
	}

	const validEdges = edges.filter((e) => working.has(e.fromPath) && working.has(e.toPath));
	const preds = new Map<string, string[]>();
	const succs = new Map<string, string[]>();
	const inDegree = new Map<string, number>();

	for (const path of working.keys()) {
		preds.set(path, []);
		succs.set(path, []);
		inDegree.set(path, 0);
	}
	for (const edge of validEdges) {
		preds.get(edge.toPath)?.push(edge.fromPath);
		succs.get(edge.fromPath)?.push(edge.toPath);
		inDegree.set(edge.toPath, (inDegree.get(edge.toPath) ?? 0) + 1);
	}

	const queue: string[] = [];
	for (const [path, deg] of inDegree.entries()) {
		if (deg === 0) {
			queue.push(path);
		}
	}

	const topoOrder: string[] = [];
	while (queue.length > 0) {
		const node = queue.shift();
		if (!node) continue;
		topoOrder.push(node);
		for (const next of succs.get(node) ?? []) {
			const nextDeg = (inDegree.get(next) ?? 1) - 1;
			inDegree.set(next, nextDeg);
			if (nextDeg === 0) {
				queue.push(next);
			}
		}
	}

	const steps: CascadeStep[] = [];
	for (const path of topoOrder) {
		const cur = working.get(path);
		const orig = original.get(path);
		const row = rowByPath.get(path);
		if (!cur || !orig || !row) continue;

		let requiredStart = cur.start;
		for (const p of preds.get(path) ?? []) {
			const predState = working.get(p);
			if (!predState) continue;
			const earliestAllowed = predState.isMilestone ? predState.end : addUtcDays(predState.end, 1);
			if (earliestAllowed.getTime() > requiredStart.getTime()) {
				requiredStart = earliestAllowed;
			}
		}

		if (requiredStart.getTime() > cur.start.getTime()) {
			const newEnd = cur.isMilestone
				? requiredStart
				: addUtcDays(requiredStart, Math.max(0, cur.durationDays - 1));
			working.set(path, {
				...cur,
				start: requiredStart,
				end: newEnd,
			});
			steps.push({
				filePath: path,
				fileName: row.fileName,
				oldStart: formatIsoDate(orig.start),
				oldEnd: formatIsoDate(orig.end),
				newStart: formatIsoDate(requiredStart),
				newEnd: formatIsoDate(newEnd),
				shiftDays: diffUtcDays(orig.start, requiredStart),
			});
		}
	}

	return steps;
}
