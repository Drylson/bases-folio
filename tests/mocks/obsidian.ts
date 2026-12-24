export function getLanguage(): string {
	return "en";
}

export function normalizePath(input: string): string {
	return input.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/+|\/+$/g, "");
}

export class TFile {
	path = "";
	basename = "";
}

export class TFolder {
	path = "";
}
