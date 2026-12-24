import { normalizePath, TFile, TFolder, type App } from "obsidian";
import { BASES_FOLIO_VIEW_TYPE, type ResolvedLocale } from "../types";
import { t } from "../i18n";
import { addUtcDays, formatIsoDate, normalizeToUtcDay } from "../gantt/date-parser";

interface StarterTaskSpec {
	filename: string;
	title: string;
	startOffset: number;
	dueOffset: number;
	status: string;
	progress: number;
	owner: string;
	priority: string;
	body: string;
}

function buildStarterTasks(locale: ResolvedLocale): StarterTaskSpec[] {
	if (locale === "es") {
		return [
			{
				filename: "01 Descubrimiento y requisitos.md",
				title: t(locale, "starterTask1Title"),
				startOffset: -18,
				dueOffset: -10,
				status: "Completado",
				progress: 100,
				owner: "Lucía",
				priority: "Alta",
				body: "Recopilar entrevistas de usuarios, definir métricas de éxito y priorizar el alcance de la primera versión.",
			},
			{
				filename: "02 Diseño de arquitectura.md",
				title: t(locale, "starterTask2Title"),
				startOffset: -11,
				dueOffset: -3,
				status: "Completado",
				progress: 100,
				owner: "Mateo",
				priority: "Alta",
				body: "Esquema técnico, modelo de datos en frontmatter y estrategia de exportación local.",
			},
			{
				filename: "03 Desarrollo principal.md",
				title: t(locale, "starterTask3Title"),
				startOffset: -5,
				dueOffset: 10,
				status: "En curso",
				progress: 65,
				owner: "Lucía",
				priority: "Alta",
				body: "Implementar vista de cronograma interactiva y generación de informes CSV, Markdown, PDF y Excel.",
			},
			{
				filename: "04 Hito de lanzamiento.md",
				title: t(locale, "starterTask4Title"),
				startOffset: 14,
				dueOffset: 14,
				status: "Planificado",
				progress: 0,
				owner: "Equipo",
				priority: "Media",
				body: "Publicar la versión 1.0 y compartir la guía rápida de instalación.",
			},
			{
				filename: "05 Revisión posterior.md",
				title: t(locale, "starterTask5Title"),
				startOffset: 15,
				dueOffset: 24,
				status: "Planificado",
				progress: 10,
				owner: "Mateo",
				priority: "Baja",
				body: "Revisar comentarios reales de usuarios y planificar mejoras de la versión 1.1.",
			},
		];
	}

	return [
		{
			filename: "01 Discovery and requirements.md",
			title: t(locale, "starterTask1Title"),
			startOffset: -18,
			dueOffset: -10,
			status: "Done",
			progress: 100,
			owner: "Alex",
			priority: "High",
			body: "Collect user feedback, define success metrics, and lock the v1 scope.",
		},
		{
			filename: "02 Architecture blueprint.md",
			title: t(locale, "starterTask2Title"),
			startOffset: -11,
			dueOffset: -3,
			status: "Done",
			progress: 100,
			owner: "Jordan",
			priority: "High",
			body: "Document the frontmatter schema, timeline engine, and offline report architecture.",
		},
		{
			filename: "03 Core feature build.md",
			title: t(locale, "starterTask3Title"),
			startOffset: -5,
			dueOffset: 10,
			status: "In progress",
			progress: 65,
			owner: "Alex",
			priority: "High",
			body: "Implement the interactive timeline view and export pipeline for CSV, Markdown, PDF, and Excel.",
		},
		{
			filename: "04 Launch milestone.md",
			title: t(locale, "starterTask4Title"),
			startOffset: 14,
			dueOffset: 14,
			status: "Planned",
			progress: 0,
			owner: "Team",
			priority: "Medium",
			body: "Publish version 1.0 and share the quick-start guide.",
		},
		{
			filename: "05 Post-launch review.md",
			title: t(locale, "starterTask5Title"),
			startOffset: 15,
			dueOffset: 24,
			status: "Planned",
			progress: 10,
			owner: "Jordan",
			priority: "Low",
			body: "Collect early adopter feedback and prioritize the v1.1 roadmap.",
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
		const notePath = normalizePath(`${folderPath}/${task.filename}`);
		const content = `---
start: ${start}
due: ${due}
status: "${task.status}"
progress: ${task.progress}
owner: "${task.owner}"
priority: "${task.priority}"
---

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
