import { normalizePath, TFile, TFolder, type App } from "obsidian";
import { BASES_FOLIO_VIEW_TYPE, type ResolvedLocale } from "../types";
import { t } from "../i18n";
import { addUtcDays, formatIsoDate, normalizeToUtcDay } from "../gantt/date-parser";

interface StarterTaskSpec {
	filename: string;
	title: string;
	startOffset: number;
	dueOffset: number;
	baselineStartOffset: number;
	baselineDueOffset: number;
	status: string;
	progress: number;
	owners: string[];
	priority: string;
	dependsOn: string[];
	body: string;
}

function buildStarterTasks(locale: ResolvedLocale): StarterTaskSpec[] {
	if (locale === "es") {
		return [
			{
				filename: "01 Descubrimiento y requisitos.md",
				title: t(locale, "starterTask1Title"),
				startOffset: -18,
				dueOffset: -11,
				baselineStartOffset: -18,
				baselineDueOffset: -11,
				status: "Completado",
				progress: 100,
				owners: ["Lucía"],
				priority: "Alta",
				dependsOn: [],
				body: "Recopilar entrevistas de usuarios, definir métricas de éxito y priorizar el alcance.",
			},
			{
				filename: "02 Diseño de arquitectura.md",
				title: t(locale, "starterTask2Title"),
				startOffset: -10,
				dueOffset: -4,
				baselineStartOffset: -10,
				baselineDueOffset: -5,
				status: "Completado",
				progress: 100,
				owners: ["Mateo"],
				priority: "Alta",
				dependsOn: ["01 Descubrimiento y requisitos"],
				body: "Esquema técnico, modelo de datos en frontmatter y estrategia de exportación local.",
			},
			{
				filename: "03 Desarrollo principal.md",
				title: t(locale, "starterTask3Title"),
				startOffset: -3,
				dueOffset: 8,
				baselineStartOffset: -4,
				baselineDueOffset: 4,
				status: "En curso",
				progress: 65,
				owners: ["Lucía"],
				priority: "Alta",
				dependsOn: ["02 Diseño de arquitectura"],
				body: "Implementar vista de cronograma interactiva con dependencias, ruta crítica y línea base.",
			},
			{
				filename: "04 Revisión de diseño con cliente.md",
				title: t(locale, "starterTask4Title"),
				startOffset: 0,
				dueOffset: 6,
				baselineStartOffset: 0,
				baselineDueOffset: 6,
				status: "En curso",
				progress: 40,
				owners: ["Lucía", "Mateo"],
				priority: "Media",
				dependsOn: ["02 Diseño de arquitectura"],
				body: "Validar el diseño visual y los informes ejecutivos PDF/Excel junto con el cliente.",
			},
			{
				filename: "05 Auditoría QA y rendimiento.md",
				title: t(locale, "starterTask5Title"),
				startOffset: 4,
				dueOffset: 12,
				baselineStartOffset: 5,
				baselineDueOffset: 12,
				status: "Planificado",
				progress: 0,
				owners: ["Lucía"],
				priority: "Media",
				dependsOn: ["03 Desarrollo principal", "04 Revisión de diseño con cliente"],
				body: "Ejecutar pruebas de regresión en escritorio y móvil antes del lanzamiento (incluye solape intencional para probar Cascada).",
			},
			{
				filename: "06 Hito de lanzamiento.md",
				title: t(locale, "starterTask6Title"),
				startOffset: 14,
				dueOffset: 14,
				baselineStartOffset: 13,
				baselineDueOffset: 13,
				status: "Planificado",
				progress: 0,
				owners: ["Lucía", "Mateo"],
				priority: "Alta",
				dependsOn: ["05 Auditoría QA y rendimiento"],
				body: "Publicar la versión y compartir el informe ejecutivo final.",
			},
		];
	}

	return [
		{
			filename: "01 Discovery and requirements.md",
			title: t(locale, "starterTask1Title"),
			startOffset: -18,
			dueOffset: -11,
			baselineStartOffset: -18,
			baselineDueOffset: -11,
			status: "Done",
			progress: 100,
			owners: ["Alex"],
			priority: "High",
			dependsOn: [],
			body: "Collect user feedback, define success metrics, and lock the project scope.",
		},
		{
			filename: "02 Architecture blueprint.md",
			title: t(locale, "starterTask2Title"),
			startOffset: -10,
			dueOffset: -4,
			baselineStartOffset: -10,
			baselineDueOffset: -5,
			status: "Done",
			progress: 100,
			owners: ["Jordan"],
			priority: "High",
			dependsOn: ["01 Discovery and requirements"],
			body: "Document the frontmatter schema, CPM engine, and offline report architecture.",
		},
		{
			filename: "03 Core feature build.md",
			title: t(locale, "starterTask3Title"),
			startOffset: -3,
			dueOffset: 8,
			baselineStartOffset: -4,
			baselineDueOffset: 4,
			status: "In progress",
			progress: 65,
			owners: ["Alex"],
			priority: "High",
			dependsOn: ["02 Architecture blueprint"],
			body: "Build the interactive drag-resize timeline, critical path, and baseline tracking.",
		},
		{
			filename: "04 Client design review.md",
			title: t(locale, "starterTask4Title"),
			startOffset: 0,
			dueOffset: 6,
			baselineStartOffset: 0,
			baselineDueOffset: 6,
			status: "In progress",
			progress: 40,
			owners: ["Alex", "Jordan"],
			priority: "Medium",
			dependsOn: ["02 Architecture blueprint"],
			body: "Review branded PDF, HTML, and Excel executive reports with stakeholders.",
		},
		{
			filename: "05 QA and performance audit.md",
			title: t(locale, "starterTask5Title"),
			startOffset: 4,
			dueOffset: 12,
			baselineStartOffset: 5,
			baselineDueOffset: 12,
			status: "Planned",
			progress: 0,
			owners: ["Alex"],
			priority: "Medium",
			dependsOn: ["03 Core feature build", "04 Client design review"],
			body: "Verify desktop and mobile polish (includes an intentional overlap so you can preview 1-click Cascade).",
		},
		{
			filename: "06 Launch milestone.md",
			title: t(locale, "starterTask6Title"),
			startOffset: 14,
			dueOffset: 14,
			baselineStartOffset: 13,
			baselineDueOffset: 13,
			status: "Planned",
			progress: 0,
			owners: ["Alex", "Jordan"],
			priority: "High",
			dependsOn: ["05 QA and performance audit"],
			body: "Publish the release and share the final executive client report.",
		},
	];
}

export function buildStarterBaseYaml(folderPath: string, locale: ResolvedLocale): string {
	const timelineName = locale === "es" ? "Cronograma" : "Timeline";
	const tableName = locale === "es" ? "Tabla" : "Table";
	const escapedFolder = folderPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
	return `filters:
  and:
    - 'file.inFolder("${escapedFolder}")'
    - 'file.ext == "md"'
views:
  - type: ${BASES_FOLIO_VIEW_TYPE}
    name: ${timelineName}
    startDateProp: note.start
    endDateProp: note.due
    statusProp: note.status
    progressProp: note.progress
    priorityProp: note.priority
    ownerProp: note.owner
    dependsOnProp: note.depends_on
    baselineStartProp: note.baseline_start
    baselineEndProp: note.baseline_due
    zoomScale: week
    highlightOverdue: true
    order:
      - file.name
      - note.status
      - note.start
      - note.due
      - note.progress
      - note.owner
      - note.priority
      - note.depends_on
  - type: table
    name: ${tableName}
    order:
      - file.name
      - note.status
      - note.start
      - note.due
      - note.progress
      - note.owner
      - note.priority
      - note.depends_on
`;
}

async function ensureUniqueDemoFolder(app: App, baseName: string): Promise<string> {
	const base = normalizePath(baseName);
	if (!app.vault.getAbstractFileByPath(base)) {
		await app.vault.createFolder(base);
		return base;
	}
	for (let i = 2; i < 50; i += 1) {
		const candidate = normalizePath(`${base} ${i}`);
		if (!app.vault.getAbstractFileByPath(candidate)) {
			await app.vault.createFolder(candidate);
			return candidate;
		}
	}
	const existing = app.vault.getAbstractFileByPath(base);
	if (existing instanceof TFolder) {
		return base;
	}
	throw new Error("Could not create starter folder.");
}

export async function createStarterProjectBase(
	app: App,
	locale: ResolvedLocale,
): Promise<TFile> {
	const folderName = t(locale, "starterFolderName");
	const folderPath = await ensureUniqueDemoFolder(app, folderName);
	const today = normalizeToUtcDay(new Date());
	const tasks = buildStarterTasks(locale);

	for (const task of tasks) {
		const start = formatIsoDate(addUtcDays(today, task.startOffset));
		const due = formatIsoDate(addUtcDays(today, task.dueOffset));
		const baseStart = formatIsoDate(addUtcDays(today, task.baselineStartOffset));
		const baseDue = formatIsoDate(addUtcDays(today, task.baselineDueOffset));
		const notePath = normalizePath(`${folderPath}/${task.filename}`);

		const ownerYaml =
			task.owners.length > 1
				? `owner:\n${task.owners.map((o) => `  - "${o}"`).join("\n")}\n`
				: task.owners.length === 1
					? `owner: "${task.owners[0]}"\n`
					: "";

		const depsYaml =
			task.dependsOn.length > 0
				? `depends_on:\n${task.dependsOn.map((d) => `  - "[[${d}]]"`).join("\n")}\n`
				: "";

		const content = `---
start: ${start}
due: ${due}
baseline_start: ${baseStart}
baseline_due: ${baseDue}
status: "${task.status}"
progress: ${task.progress}
${ownerYaml}priority: "${task.priority}"
${depsYaml}---

# ${task.title}

${task.body}
`;
		await app.vault.create(notePath, content);
	}

	const baseFileName = t(locale, "starterBaseName");
	const basePath = normalizePath(`${folderPath}/${baseFileName}`);
	const baseYaml = buildStarterBaseYaml(folderPath, locale);
	const baseFile = await app.vault.create(basePath, baseYaml);

	await app.workspace.getLeaf(false).openFile(baseFile);
	return baseFile;
}
