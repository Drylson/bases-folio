import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores([
    "node_modules",
    "dist",
    "main.js",
    "esbuild.config.mjs",
    "version-bump.mjs",
    "vitest.config.ts",
    "tools",
    "tests",
    "assets",
    "docs",
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.*"],
        },
      },
    },
    rules: {
      "obsidianmd/ui/sentence-case": [
        "warn",
        {
          brands: [
            "Bases Folio",
            "Obsidian",
            "Obsidian Bases",
            "Patreon",
            "Patreon Shop",
            "Lemon Squeezy",
            "Polar",
            "GitHub",
            "Excel",
            "Markdown",
            "Mermaid",
            "Español",
            "English",
          ],
          acronyms: ["CSV", "PDF", "HTML", "SVG", "XLSX", "UTF-8", "BOM", "ID", "URL", "API", "KPI", "ECDSA", "PRO"],
        },
      ],
    },
  },
]);
