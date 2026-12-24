import { describe, expect, it } from "vitest";
import { enMessages, esMessages, resolveLocale, t } from "../src/i18n";

describe("bilingual EN/ES i18n", () => {
	it("maintains 100% key parity between English and Spanish dictionaries", () => {
		const enKeys = Object.keys(enMessages).sort();
		const esKeys = Object.keys(esMessages).sort();
		expect(esKeys).toEqual(enKeys);

		for (const key of enKeys) {
			const k = key as keyof typeof enMessages;
			expect(enMessages[k].trim().length).toBeGreaterThan(0);
			expect(esMessages[k].trim().length).toBeGreaterThan(0);
		}
	});

	it("resolves locales and interpolates placeholders properly", () => {
		expect(resolveLocale("en", "es-ES")).toBe("en");
		expect(resolveLocale("es", "en-US")).toBe("es");
		expect(resolveLocale("auto", "es-ES")).toBe("es");
		expect(resolveLocale("auto", "fr-FR")).toBe("en");

		expect(t("en", "exportSuccess", { path: "Exports/test.pdf" })).toBe(
			"Report saved to Exports/test.pdf.",
		);
		expect(t("es", "exportSuccess", { path: "Exports/test.pdf" })).toBe(
			"Informe guardado en Exports/test.pdf.",
		);
	});
});
