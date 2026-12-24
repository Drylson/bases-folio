import { describe, expect, it } from "vitest";
import { ScheduleUndoStack } from "../src/gantt/undo-stack";

describe("ScheduleUndoStack", () => {
	it("supports multi-step undo/redo and clears redo on new push", () => {
		const stack = new ScheduleUndoStack(2);
		expect(stack.canUndo()).toBe(false);
		expect(stack.canRedo()).toBe(false);

		stack.push({
			label: "Step 1",
			mutations: [{ filePath: "A.md", before: { start: "2026-12-01" }, after: { start: "2026-12-02" } }],
		});
		stack.push({
			label: "Step 2",
			mutations: [{ filePath: "B.md", before: { start: "2026-12-03" }, after: { start: "2026-12-04" } }],
		});
		stack.push({
			label: "Step 3",
			mutations: [{ filePath: "C.md", before: { start: "2026-12-05" }, after: { start: "2026-12-06" } }],
		});

		// Bounded to maxSize = 2
		expect(stack.peekUndoLabel()).toBe("Step 3");
		expect(stack.popUndo()?.label).toBe("Step 3");
		expect(stack.canRedo()).toBe(true);
		expect(stack.peekRedoLabel()).toBe("Step 3");
		expect(stack.popRedo()?.label).toBe("Step 3");

		expect(stack.popUndo()?.label).toBe("Step 3");
		expect(stack.popUndo()?.label).toBe("Step 2");
		expect(stack.canUndo()).toBe(false); // Step 1 evicted

		stack.push({
			label: "Branch",
			mutations: [{ filePath: "D.md", before: { start: "2026-12-07" }, after: { start: "2026-12-08" } }],
		});
		expect(stack.canRedo()).toBe(false);
	});
});
