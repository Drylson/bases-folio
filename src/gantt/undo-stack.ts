export interface FrontmatterMutationRecord {
	filePath: string;
	before: Record<string, string | number | undefined>;
	after: Record<string, string | number | undefined>;
}

export interface UndoEntry {
	label: string;
	mutations: FrontmatterMutationRecord[];
}

/**
 * Pure bounded Undo/Redo stack supporting compound multi-note operations
 * (such as bar rescheduling, cascade rescheduling, and baseline snapshots).
 */
export class ScheduleUndoStack {
	private undoList: UndoEntry[] = [];
	private redoList: UndoEntry[] = [];
	private maxSize: number;

	constructor(maxSize = 20) {
		this.maxSize = Math.max(1, Math.round(maxSize));
	}

	push(entry: UndoEntry): void {
		if (entry.mutations.length === 0) {
			return;
		}
		this.undoList.push(entry);
		if (this.undoList.length > this.maxSize) {
			this.undoList.shift();
		}
		this.redoList = [];
	}

	popUndo(): UndoEntry | null {
		const entry = this.undoList.pop() ?? null;
		if (entry) {
			this.redoList.push(entry);
		}
		return entry;
	}

	popRedo(): UndoEntry | null {
		const entry = this.redoList.pop() ?? null;
		if (entry) {
			this.undoList.push(entry);
		}
		return entry;
	}

	canUndo(): boolean {
		return this.undoList.length > 0;
	}

	canRedo(): boolean {
		return this.redoList.length > 0;
	}

	peekUndoLabel(): string | null {
		return this.undoList[this.undoList.length - 1]?.label ?? null;
	}

	peekRedoLabel(): string | null {
		return this.redoList[this.redoList.length - 1]?.label ?? null;
	}

	clear(): void {
		this.undoList = [];
		this.redoList = [];
	}
}
