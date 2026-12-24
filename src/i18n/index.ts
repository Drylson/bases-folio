import { getLanguage } from "obsidian";
import type { PluginLanguage, ResolvedLocale } from "../types";
import { enMessages, type MessageDictionary, type MessageKey } from "./en";
import { esMessages } from "./es";

const DICTIONARIES: Record<ResolvedLocale, MessageDictionary> = {
	en: enMessages,
	es: esMessages,
};

export function resolveLocale(
	preference: PluginLanguage,
	systemLang?: string,
): ResolvedLocale {
	if (preference === "en" || preference === "es") {
		return preference;
	}
	let raw = systemLang ?? "";
	if (!raw) {
		try {
			raw = getLanguage();
		} catch {
			raw = "en";
		}
	}
	return raw.toLowerCase().startsWith("es") ? "es" : "en";
}

export function t(
	locale: ResolvedLocale,
	key: MessageKey,
	vars?: Record<string, string | number>,
): string {
	const dict = DICTIONARIES[locale] ?? DICTIONARIES.en;
	const template = dict[key] ?? enMessages[key];
	if (!vars) {
		return template;
	}
	return template.replace(/\{(\w+)\}/g, (match, token: string) => {
		const replacement = vars[token];
		return replacement === undefined ? match : String(replacement);
	});
}

export { enMessages, esMessages };
export type { MessageKey, MessageDictionary };
