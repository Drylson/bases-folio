![Bases Folio banner](./assets/banner.jpg)

# Bases Folio

**Drag-and-resize Gantt timelines with dependencies, critical path, baseline variance, team workload heatmaps, health audits, and branded PDF, Excel (`.xlsx`), HTML, SVG, PNG, and CSV reports for Obsidian Bases — on desktop and mobile.**

[English](#english) · [Español](#español)

---

## English

**Bases Folio v2.0** turns Obsidian's core **Bases** plugin into a complete, local-first **project planning and executive client reporting suite** (`bases-folio-timeline`). Everything runs **100% offline** in your vault — zero servers, zero telemetry, zero accounts, and full desktop + mobile support (`isDesktopOnly: false`).

### What's new in v2.0

- **Sticky Two-Pane Drag & Resize Gantt:** drag any task bar or milestone diamond to reschedule, drag left/right edges to resize with live date tooltips and non-inverted clamping, jump straight to **Today**, shade weekends, and **Undo / Redo** multi-note changes in 1 click.
- **Dependencies, Critical Path (CPM) & Cascade Rescheduling:** render orthogonal `depends_on` arrows with automatic overlap conflict detection and circular dependency protection; highlight the Critical Path in 1 click; preview and apply **1-click Cascade** shifts preserving task durations.
- **Baseline Snapshots (Plan vs. Actual):** save a baseline snapshot across your Base and overlay ghost bars plus `+Xd` / `-Xd` slippage badges directly on the timeline and reports.
- **Team Workload Heatmap (`Workload` tab):** visualize concurrent active tasks per owner across weekly/monthly buckets, flag overloaded weeks automatically, and click any cell to inspect and edit affected tasks.
- **Schedule Health & Risk Audit (`Insights` tab):** live **0–100 Health Score**, overdue items, dependency conflicts, cycles, missing references, baseline slippage, overloaded owners, and 1-click Cascade repair.
- **Inline Quick Filters & Dependencies Picker:** live search + Status, Priority, and Owner filters right inside the view, plus checkbox dependency selection in Create/Edit modals.
- **Executive Report Studio:** 3 report templates (*Executive client summary*, *Delay and risk audit*, *Full project roadmap*), selective sections and columns, offline **vault logo embedding** (PNG/JPEG/WebP/SVG), custom accent colors, crisp **2x PNG** chart exports, upgraded **vector PDF** (with logo, Gantt, risks, workload, repeating headers), and **3-sheet Excel (`.xlsx`)** workbooks with **live `COUNTA` / `COUNTIF` / `AVERAGE` / `SUM` / `MAX` formulas**.

### Free vs. Pro

| Feature | Free | Pro ($19.99 one-time) |
| :--- | :---: | :---: |
| Sticky drag-and-resize Gantt (`Week` & `Month` zoom, `Today`, `Undo`/`Redo`) | Included | Included |
| Weekend shading, priority dots, owner pills, quick search & filters | Included | Included |
| Dependency arrows (`depends_on`) & conflict warnings + checkbox picker | Included | Included |
| Create/Edit/Delete tasks with native date pickers, synced status/progress & Table auto-sync | Included | Included |
| 6-task bilingual (EN/ES) starter project base generator | Included | Included |
| RFC 4180 **CSV** export (UTF-8 BOM + formula protection) & **Markdown / Mermaid** brief | Included | Included |
| **Critical Path (CPM)** highlight & **1-click Cascade** rescheduling | — | Included |
| **Baseline** snapshot (`Save baseline`), ghost bars & variance badges | — | Included |
| **Team Workload** capacity heatmap tab & clickable overload drawer | — | Included |
| **Schedule Health & Risk Audit** (`Insights`) tab with 0–100 score | — | Included |
| **Report Studio**: 3 templates, section/column toggles, **offline logo & accent color** | — | Included |
| Multi-page vector **PDF** report (with logo, Gantt, risks, workload) | — | Included |
| **3-sheet styled Excel (`.xlsx`)** with live formulas + Team Workload sheet | — | Included |
| Standalone **HTML** report (3 themes), **SVG** timeline & **2x PNG** chart | — | Included |
| `Day`, `Quarter` & `Year` zoom scales + overdue alerts | — | Included |

### Pricing and disclosures (Obsidian Developer Policies)

- **Pricing label:** `Optional payments`
- **Offline verification & privacy:** Pro license keys (`BF1...`) are cryptographically signed with ECDSA P-256 and verified **entirely offline** on your device using Web Crypto (`crypto.subtle`). **No network requests, no telemetry, no account login, and no vault data ever leaves your device.**
- **Source code:** Unobfuscated, readable TypeScript released under the MIT License.

### Installation

#### From Obsidian Community Plugins
1. Open **Settings → Community plugins → Browse**.
2. Search for **Bases Folio**, select **Install**, then **Enable**.

#### Manual installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release.
2. Copy them into `<your-vault>/.obsidian/plugins/bases-folio/`.
3. Reload Obsidian and enable **Bases Folio** under **Settings → Community plugins**.

> **Requirement:** Enable Obsidian's core **Bases** plugin (Obsidian **1.10.0** or newer).

### Quick start

1. Run **Create starter project base** from the Command Palette (`Ctrl/Cmd+P`) to generate a 6-task `.base` showcase with dependencies, an intentional overlap for Cascade preview, baseline variance, and a busy team week.
2. Or open any existing `.base` file → switch layout to **Timeline and report**.
3. Drag bars or resize edges right on the timeline, toggle **Critical path** / **Baseline**, explore **Workload** and **Insights**, or click **Studio** to export branded PDF, 3-sheet Excel, HTML, SVG, or 2x PNG reports.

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

**Bases Folio v2.0** convierte el plugin oficial **Bases** de Obsidian en una **suite profesional completa de planificación de proyectos e informes ejecutivos para clientes** (`bases-folio-timeline`). Todo funciona **100% en local y sin conexión**, sin servidores, sin telemetría, sin cuentas y compatible con escritorio, iOS y Android (`isDesktopOnly: false`).

### Novedades de v2.0

- **Gantt interactivo de doble panel fijo (arrastrar y redimensionar):** arrastra barras o hitos para mover fechas, estira los bordes izquierdo/derecho con tooltip en vivo y bloqueo contra fechas invertidas, salta a **Hoy**, sombrea fines de semana y usa **Deshacer / Rehacer** en 1 clic.
- **Dependencias, Ruta Crítica (CPM) y Cascada en 1 clic:** flechas `depends_on` con detección de conflictos y ciclos, resaltado automático de la ruta crítica y reprogramación en cascada conservando la duración exacta de cada tarea.
- **Línea base (Plan original vs. Realidad):** guarda una foto de las fechas iniciales y muestra barras fantasma + desviaciones (`+4d` / `-2d`) tanto en el cronograma como en los informes.
- **Mapa de Carga por Equipo (pestaña `Carga`):** visualiza tareas activas simultáneas por responsable, detecta semanas saturadas y pulsa cualquier celda para abrir o editar sus tareas.
- **Auditoría de Salud y Riesgos (pestaña `Salud`):** puntuación **0–100**, vencimientos, conflictos de dependencia, ciclos, enlaces rotos, desviaciones de línea base, responsables saturados y corrección en cascada en 1 clic.
- **Filtros rápidos y selector de dependencias:** buscador instantáneo + filtros por estado, prioridad y responsable, y selector con casillas para dependencias al crear o editar tareas.
- **Estudio de Informes Ejecutivos:** 3 plantillas, selector de secciones y columnas, **logo propio offline** desde tu bóveda, color de acento personalizable, exportación **PNG 2x**, **PDF vectorial** mejorado (con logo, Gantt, riesgos y carga) y **Excel (`.xlsx`) de 3 hojas con fórmulas reales** (`COUNTA`, `COUNTIF`, `AVERAGE`, `SUM`, `MAX`).

### Gratis vs. Pro

| Función | Gratis | Pro ($19.99 pago único) |
| :--- | :---: | :---: |
| Gantt arrastrable/redimensionable (`Semana` y `Mes`, `Hoy`, `Deshacer`/`Rehacer`) | Incluida | Incluida |
| Fines de semana, puntos de prioridad, responsable, filtros rápidos | Incluida | Incluida |
| Flechas de dependencia (`depends_on`), conflictos y selector con casillas | Incluida | Incluida |
| Crear/Editar/Eliminar tareas con calendarios, sincronización Tabla y auto-sync | Incluida | Incluida |
| Base de ejemplo bilingüe (EN/ES) con 6 tareas listas para probar todo | Incluida | Incluida |
| Exportación **CSV** RFC 4180 (BOM UTF-8 + antifórmulas) y **Markdown / Mermaid** | Incluida | Incluida |
| **Ruta Crítica (CPM)** y reprogramación en **Cascada (1 clic)** | — | Incluida |
| **Línea base** (`Guardar base`), barras fantasma y desviaciones | — | Incluida |
| Pestaña **Carga** (mapa de calor por equipo y cajón de tareas) | — | Incluida |
| Pestaña **Salud** (auditoría de riesgos y puntuación 0–100) | — | Incluida |
| **Estudio de Informes**: 3 plantillas, secciones/columnas, **logo offline y color** | — | Incluida |
| Informe **PDF vectorial** (logo, Gantt, riesgos, carga y multipágina) | — | Incluida |
| **Excel (`.xlsx`) de 3 hojas** con fórmulas vivas + hoja de Carga | — | Incluida |
| Informe **HTML** (3 temas), **SVG** vectorial y gráfico **PNG 2x** | — | Incluida |
| Escalas de zoom `Día`, `Trimestre` y `Año` + alertas de vencidos | — | Incluida |

### Transparencia y privacidad

- Etiqueta en Obsidian Community: `Optional payments`.
- Cero llamadas de red, cero telemetría, cero código ofuscado.
- Validación de claves Pro (`BF1...`) 100% local mediante Web Crypto (ECDSA P-256).

---

## License

MIT — see [LICENSE](./LICENSE).
