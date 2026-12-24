![Bases Folio banner](./assets/banner.jpg)

# Bases Folio

**Interactive Gantt timelines and executive PDF, Excel (`.xlsx`), HTML, SVG, and CSV reports for Obsidian Bases — on desktop and mobile.**

[English](#english) · [Español](#español)

---

## English

**Bases Folio** adds a native Timeline and report view (`bases-folio-timeline`) to Obsidian's core **Bases** plugin and turns any `.base` query into clean, shareable reports — **100% locally and offline**, with zero servers, zero telemetry, and full mobile support (`isDesktopOnly: false`).

### Why Bases Folio?

- **Built directly on Obsidian Bases** — uses your existing `.base` filters, properties, grouping, and formulas.
- **Fixes broken PDF exports (and brings PDF export to mobile)** — pure TypeScript vector PDF 1.4 writer with KPI summary cards, embedded vector Gantt chart, repeating multi-page table headers, and full accented-character support (`á é í ó ú ñ ü ¿ ¡ €`).
- **Two-sheet styled Excel workbooks (`.xlsx`)** — frozen header row, auto-filter, auto-fitted column widths, typed numbers/booleans, and a `Schedule summary` sheet with durations and overdue flags.
- **Zero cloud, zero telemetry, zero subscriptions** — everything runs locally in your vault. Optional Pro features unlock once with a signed offline ECDSA P-256 license key.
- **Bilingual UI** — English and Spanish built in (matches Obsidian automatically or can be overridden in settings).

### Free vs. Pro

| Feature | Free | Pro ($19.99 one-time) |
| :--- | :---: | :---: |
| Native Obsidian Bases Gantt view (`Week` & `Month` zoom) | Included | Included |
| Milestone diamonds, status colors, progress bars, Today line | Included | Included |
| Click to open note, hover previews, quick schedule edit modal | Included | Included |
| Grouping headers & undated items counter | Included | Included |
| Starter project `.base` generator (EN/ES sample vault folder) | Included | Included |
| RFC 4180 CSV export (UTF-8 BOM + formula injection protection) | Included | Included |
| Markdown executive brief (KPI callout + table + Mermaid `gantt`) | Included | Included |
| Multi-page vector **PDF** report (A4/Letter, Landscape/Portrait) | — | Included |
| Two-sheet styled **Excel (`.xlsx`)** workbook | — | Included |
| Standalone print-ready **HTML** report (3 themes) | — | Included |
| Standalone vector **SVG** Gantt chart | — | Included |
| `Day` & `Quarter` zoom scales + overdue highlighting | — | Included |
| Custom report title, subtitle/client, and footer branding | — | Included |

### Pricing and disclosures (Obsidian Developer Policies)

- **Pricing label:** `Optional payments`
- **Payment required for Pro features:** Core timeline views, CSV export, Markdown/Mermaid export, and starter templates are free forever. Advanced export formats (PDF, `.xlsx`, HTML, SVG), Day/Quarter zoom, overdue highlighting, and custom branding require a one-time **$19.99** license key.
- **Offline verification & privacy:** License keys (`BF1...`) are cryptographically signed with ECDSA P-256 and verified **entirely offline** on your device using Web Crypto (`crypto.subtle`). **No network requests, no telemetry, no account login, and no vault data ever leaves your device.**
- **Source code:** Unobfuscated, readable TypeScript released under the MIT License.

### Installation

#### From Obsidian Community Plugins (once approved)
1. Open **Settings → Community plugins → Browse**.
2. Search for **Bases Folio**, select **Install**, then **Enable**.

#### Via BRAT (beta / early access)
1. Install the BRAT community plugin.
2. Open **Settings → BRAT → Add Beta plugin**.
3. Enter `https://github.com/Drylson/bases-folio` and enable **Bases Folio**.

#### Manual installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Copy them into `<your-vault>/.obsidian/plugins/bases-folio/`.
3. Reload Obsidian and enable **Bases Folio** under **Settings → Community plugins**.

> **Requirement:** Make sure Obsidian's core **Bases** plugin is enabled (Obsidian **1.10.0** or newer).

### Quick start

1. Run the command **Create starter project base** from the Command Palette (`Ctrl/Cmd+P`) to scaffold a ready-to-use `.base` roadmap with 5 sample notes.
2. Or open any existing `.base` file → click the view menu → add or switch layout to **Timeline and report**.
3. Open view options to pick your **Start date property**, **End date property**, **Status property**, and **Progress property**.
4. Use the toolbar buttons (**CSV**, **MD**, **PDF**, **Excel**, **HTML**, **SVG**) or run **Export active base report** to save reports straight to your configured vault folder (`Exports/Bases Folio` by default).

### Development

```bash
npm install
npm run typecheck
npm test
npm run lint
npm run build
```

---

## Español

**Bases Folio** añade una vista nativa de **Cronograma e informe** (`bases-folio-timeline`) al plugin oficial **Bases** de Obsidian y convierte cualquier archivo `.base` en informes limpios y listos para compartir — **100% en local y sin conexión**, sin servidores, sin telemetría y compatible con escritorio, iOS y Android (`isDesktopOnly: false`).

### ¿Qué resuelve?

- **Integrado con Obsidian Bases:** aprovecha tus filtros, propiedades, agrupaciones y fórmulas `.base`.
- **Exportación PDF vectorial que funciona incluso en móvil:** resuelve los recortes de tabla del exportador PDF nativo e incluye tarjetas KPI, gráfico Gantt vectorial, encabezados repetidos en cada página y soporte completo de tildes, eñes y símbolo del euro (`á é í ó ú ñ ü ¿ ¡ €`).
- **Excel (`.xlsx`) real con dos hojas y estilo:** fila superior fija, autofiltro, ancho de columna automático, tipos numéricos y segunda hoja `Resumen` con duraciones y alertas de retraso.
- **Privacidad total y pago único opcional:** sin suscripciones, sin nube y sin cuentas. Las funciones Pro se desbloquean sin conexión con una clave firmada criptográficamente (ECDSA P-256).
- **Interfaz en español e inglés:** detecta el idioma de Obsidian automáticamente o permite elegirlo en los ajustes.

### Gratis vs. Pro

| Función | Gratis | Pro ($19.99 pago único) |
| :--- | :---: | :---: |
| Vista Gantt nativa en Bases (zoom `Semana` y `Mes`) | Incluida | Incluida |
| Hitos, colores por estado, barras de progreso y línea de Hoy | Incluida | Incluida |
| Abrir nota al hacer clic, vista previa al pasar el ratón y edición rápida | Incluida | Incluida |
| Agrupaciones y contador de elementos sin fecha | Incluida | Incluida |
| Generador de base de ejemplo en español/inglés | Incluida | Incluida |
| Exportación **CSV** RFC 4180 (BOM UTF-8 + protección contra fórmulas) | Incluida | Incluida |
| Resumen ejecutivo en **Markdown** (KPIs + tabla + Mermaid `gantt`) | Incluida | Incluida |
| Informe **PDF** vectorial multipágina (A4/Carta, Horizontal/Vertical) | — | Incluida |
| Libro **Excel (`.xlsx`)** de 2 hojas con estilo | — | Incluida |
| Informe **HTML** autónomo listo para imprimir (3 temas) | — | Incluida |
| Cronograma **SVG** vectorial independiente | — | Incluida |
| Zoom `Día` y `Trimestre` + resaltado de vencidos | — | Incluida |
| Título, subtítulo/cliente y pie de página personalizados | — | Incluida |

### Inicio rápido

1. Ejecuta el comando **Crear base de proyecto de ejemplo** desde la paleta de comandos (`Ctrl/Cmd+P`) para generar una carpeta de prueba con 5 notas y un `.base` ya configurado.
2. También puedes abrir cualquier archivo `.base`, abrir el menú de vistas y seleccionar **Cronograma e informe**.
3. Configura tus propiedades de fecha de inicio, vencimiento, estado y progreso en las opciones de la vista.
4. Usa los botones de exportación rápida (**CSV**, **MD**, **PDF**, **Excel**, **HTML**, **SVG**) para guardar los informes en tu bóveda (`Exports/Bases Folio`).

### Transparencia y privacidad

- Etiqueta en Obsidian Community: `Optional payments`.
- Cero llamadas de red, cero telemetría, cero código ofuscado.
- La validación de claves Pro (`BF1...`) se realiza localmente en tu dispositivo mediante Web Crypto.

---

## License

MIT — see [LICENSE](./LICENSE).
