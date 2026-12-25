![Bases Folio banner](./assets/banner.jpg)

# Bases Folio

**Drag-and-resize Gantt timelines with dependencies, critical path, baseline variance, team workload heatmaps, health audits, and branded PDF, Excel (`.xlsx`), HTML, SVG, PNG, and CSV reports for Obsidian Bases — on desktop and mobile.**

[English](#english) · [Español](#español)

---

## English

**Bases Folio v2.2.1** turns Obsidian's core **Bases** plugin into a complete, local-first **project planning and executive client reporting suite** (`bases-folio-timeline`). Everything runs **100% offline** in your vault — zero servers, zero telemetry, zero accounts, and full desktop + mobile support (`isDesktopOnly: false`).

### What's new in v2.2.1

- **Zero-Overlap Paginated Vector PDF & Clean Wikilinks:** downward-flowing section headings, strict footer margin guard, right-edge/tick collision clamping, content-aware table column widths, and automatic Obsidian wikilink cleanup (`[[path/Note|Alias]]` → `Alias` / `Note`) across **PDF** and **HTML** reports.

### Highlights from v2.2.0

- **Multi-Page Paginated Vector PDF Gantt (Pro):** vector PDF reports paginate across **every** scheduled task with repeated headers, date ticks, weekend shading, Today lines, and intra-slice dependency connectors — searchable text, zero truncation, zero raster bloat.
- **Actionable Risk Breakdown Across PDF & HTML (Pro):** exported reports list concrete overdue tasks, dependency conflicts, circular chains, baseline slippage, and overloaded assignees right below the summary card (and accurately show **`Unlimited`** across PDF, HTML, and Excel when daily overload limits are turned off).
- **Real Data-Driven Report Studio Live Preview & Filtered Export Toggle:** preview your **actual** KPIs, Health Score, scaled Gantt bars (or scheduled `.ics` calendar events), logo filename, and accent color directly inside Report Studio, and choose **Export filtered tasks only** whenever quick filters are active.
- **Cross-Tab `Studio` Access & Hardened Touch Drag/Cancel:** jump straight to Report Studio from **Timeline**, **Board**, **Workload** (*Full roadmap*), and **Insights** (*Risk audit*). Pointer cancellations restore full bar, progress fill, label, and resize handle geometry cleanly without accidental note opens, and Kanban column `dragleave` flicker is eliminated.

### Highlights from v2.1 & v2.0

- **Synced Kanban `Board` Tab (Free):** drag task cards across **Planned**, **In progress**, **Blocked**, and **Done** columns (with a 1-tap quick-move dropdown on mobile) — task status, progress bar, and Timeline sync automatically in both directions with **Undo / Redo**, cyan **CP** badges, and overdue pills.
- **Customizable Daily Workload Limit (incl. `Unlimited / off`):** pick the max simultaneous unfinished tasks per day (`1`–`10` or **`Unlimited (off)`**) directly inside the **Workload** tab or **Settings** so small quick tasks never falsely flag assignees or penalize your Health Score.
- **1-Click `Shift` Bulk Rescheduling (Pro):** postpone or pull forward **all**, **unfinished**, or **planned** scheduled tasks using `-14d` to `+14d` presets or an exact day count with a live before/after preview, preserving exact task durations, milestones, and Undo history.
- **Offline Calendar `.ics` Export (Pro):** export RFC 5545 all-day calendar files with stable deterministic UIDs, exclusive `DTEND`, milestone `◆` markers, UTF-8-safe 75-octet folding, and full compatibility with **Apple Calendar, Google Calendar, Outlook, and Thunderbird**.
- **Sticky Two-Pane Drag & Resize Gantt:** drag any task bar or milestone diamond to reschedule, drag left/right edges to resize with live date tooltips and non-inverted clamping, jump straight to **Today**, shade weekends, and **Undo / Redo** multi-note changes in 1 click.
- **Dependencies, Critical Path (CPM) & Cascade Rescheduling:** render orthogonal `depends_on` arrows with automatic overlap conflict detection and circular dependency protection; highlight the **Critical Path** with distinct **cyan** outlines (zero red conflict confusion); preview and apply **1-click Cascade** shifts preserving task durations.
- **Multi-Assignee Support & Distinct Visual Language:** assign one or several people per task with **comma-separated hints and clickable existing-name chips** (`Alex, Jordan` or YAML list), filter by any individual assignee, and read priority vs. status at a glance using directional shapes (`▲` High pink, `▬` Medium blue, `▼` Low gray) separated from status dots.
- **Baseline Snapshots (Plan vs. Actual):** save a baseline snapshot across your Base and overlay slim gray baseline bars plus `+Xd` / `-Xd` slippage badges directly on the timeline and reports.
- **Team Workload Heatmap (`Workload` tab):** visualize **max simultaneous unfinished tasks per day** per assignee across weekly/monthly buckets with explicit color legend, `Open / Total` (with completed breakdown tooltips), `Peak/day`, and `Status` columns — click any cell to inspect both peak concurrent load and every open task touching that period.
- **Transparent Schedule Health & Risk Audit (`Insights` tab):** live **0–100 Health Score** with **visible point-deduction chips** (`Starts at 100 · ...`), plain-language card descriptions, overdue items, dependency conflicts, cycles, missing references, baseline slippage, overloaded assignees, and 1-click Cascade repair.
- **Beginner-Friendly Onboarding:** click the **left Ribbon icon** or **Settings → Create starter base** (opens directly into the Timeline view, no redundant native table and no `Ctrl/Cmd+P` needed), hover any toolbar button for tooltips, or open the built-in **`? Guide`** modal anytime.
- **Executive Report Studio:** 3 report templates (*Executive client summary*, *Delay and risk audit*, *Full project roadmap*), selective sections and columns, real data-driven live preview, filtered export toggle, offline **vault logo embedding** (PNG/JPEG/WebP/SVG), custom accent colors, crisp **2x PNG** chart exports, multi-page paginated **vector PDF**, and **3-sheet Excel (`.xlsx`)** workbooks with **live `COUNTA` / `COUNTIF` / `AVERAGE` / `SUM` / `MAX` formulas**.

### Free vs. Pro

| Feature | Free | Pro ($19.99 one-time) |
| :--- | :---: | :---: |
| Sticky drag-and-resize Gantt (`Week` & `Month` zoom, `Today`, `Undo`/`Redo`) | Included | Included |
| Synced Kanban **`Board`** tab (drag & drop + mobile quick-move dropdown) | Included | Included |
| Weekend shading, directional priority icons, multi-assignee chips/pills, quick filters | Included | Included |
| Dependency arrows (`depends_on`) & conflict warnings + checkbox picker | Included | Included |
| Create/Edit/Delete tasks with native date pickers, synced status/progress & auto-sync | Included | Included |
| Left Ribbon quick-start, `? Guide`, and 6-task bilingual (EN/ES) starter project generator | Included | Included |
| RFC 4180 **CSV** export (BOM + formula protection), **Markdown / Mermaid** & filtered toggle | Included | Included |
| Live summary preview cards for **Workload** & **Insights** from your own base | Included | Included |
| **Critical Path (CPM)** cyan highlight & **1-click Cascade** rescheduling | — | Included |
| **1-click `Shift` bulk rescheduling** (presets, scope filter & live preview) | — | Included |
| **Baseline** snapshot (`Save baseline`), ghost bars & variance badges | — | Included |
| Full **Team Workload** heatmap, clickable drawer & **inline daily limit (`1`–`10` / Unlimited)** | — | Included |
| Full **Schedule Health & Risk Audit** (`Insights`) with task drill-down & auto-fix | — | Included |
| **Report Studio**: real live preview, 3 templates, section/column toggles, **offline logo & accent** | — | Included |
| Offline **Calendar `.ics`** export (RFC 5545 for Apple / Google / Outlook / Thunderbird) | — | Included |
| **Multi-page paginated vector PDF** (every task on Gantt, actionable risks, logo, workload) | — | Included |
| **3-sheet styled Excel (`.xlsx`)** with live formulas + Team Workload sheet | — | Included |
| Standalone **HTML** report (3 themes + actionable risks), **SVG** timeline & **2x PNG** chart | — | Included |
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

1. Click the **Bases Folio icon** in the left Obsidian ribbon — or click **Create starter base** in **Settings → Bases Folio** (also available via Command Palette `Ctrl/Cmd+P`).
2. Or open any existing `.base` file → switch layout to **Timeline and report**.
3. Drag bars or switch to **`Board`**, click **`? Guide`** for a quick overview, toggle **Critical path** / **Baseline** / **`Shift`**, explore **Workload** (set your own daily limit or `Unlimited`) and **Insights**, or click **Studio** from any tab to preview real data and export paginated PDF, 3-sheet Excel, `.ics` calendar, HTML, SVG, or 2x PNG reports.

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

**Bases Folio v2.2.1** convierte el plugin oficial **Bases** de Obsidian en una **suite profesional completa de planificación de proyectos e informes ejecutivos para clientes** (`bases-folio-timeline`). Todo funciona **100% en local y sin conexión**, sin servidores, sin telemetría, sin cuentas y compatible con escritorio, iOS y Android (`isDesktopOnly: false`).

### Novedades de v2.2.1

- **PDF vectorial paginado sin solapamientos y wikilinks limpios:** encabezados con flujo descendente, margen estricto sobre el pie de página, recorte de etiquetas/barras en el borde derecho, anchos de columna adaptados al contenido y limpieza automática de wikilinks (`[[ruta/Nota|Alias]]` → `Alias` / `Nota`) en informes **PDF** y **HTML**.

### Destacado de v2.2.0

- **Gantt vectorial paginado multipágina en PDF (Pro):** los informes PDF ahora paginan **todas** las tareas con fecha repitiendo encabezados, fechas, fines de semana, línea de Hoy y flechas de dependencia intra-página — texto seleccionable y cero truncamientos.
- **Desglose accionable de riesgos en PDF y HTML (Pro):** los informes muestran las tareas vencidas concretas, conflictos de dependencia, ciclos, desviaciones de línea base y personas sobrecargadas justo debajo del resumen (y reflejan correctamente **`Sin límite`** en PDF, HTML y Excel cuando desactivas el tope diario).
- **Vista previa real con tus datos en Report Studio + exportación filtrada:** previsualiza tus **KPIs reales**, Health Score, barras Gantt escaladas (o eventos `.ics` programados), nombre del logo y color de acento dentro de Report Studio, y activa **Exportar solo tareas filtradas** cuando haya filtros rápidos activos.
- **Botón `Estudio` en todas las pestañas y arrastre táctil reforzado:** abre Report Studio directo desde **Cronograma**, **Tablero**, **Carga** (*Hoja de ruta completa*) y **Salud** (*Auditoría de riesgos*). Las cancelaciones táctiles (`pointercancel`) restauran toda la geometría (barra, relleno, etiqueta y tiradores) sin abrir notas por error, y se elimina el parpadeo al arrastrar tarjetas en el Tablero.

### Destacado de v2.1 y v2.0

- **Pestaña Kanban `Tablero` sincronizada (Gratis):** arrastra tarjetas entre **Planificado**, **En curso**, **Bloqueado** y **Completado** (o usa el selector rápido de 1 toque en móvil); el estado, el progreso y el Cronograma se sincronizan automáticamente en ambos sentidos con **Deshacer / Rehacer**, etiquetas cian **CP** y avisos de vencimiento.
- **Límite diario de carga personalizable (incluido `Sin límite / desactivado`):** elige cuántas tareas simultáneas pendientes por día consideras razonables (`1`–`10` o **`Sin límite`**) directamente en la pestaña **Carga** o en **Ajustes** para que las tareas pequeñas no disparen falsas sobrecargas ni resten puntos en Salud.
- **Reprogramación masiva `Mover fechas` en 1 clic (Pro):** adelanta o retrasa **todas** las tareas, solo las **pendientes** o solo las **planificadas** con botones rápidos (`-14d` a `+14d`) o número exacto y vista previa en vivo, conservando duraciones, hitos y Deshacer.
- **Exportación de calendario `.ics` offline (Pro):** genera archivos RFC 5545 de día completo con UIDs estables, `DTEND` exclusivo, marcador `◆` en hitos, plegado UTF-8 de 75 octetos y compatibilidad directa con **Apple Calendar, Google Calendar, Outlook y Thunderbird**.
- **Gantt interactivo de doble panel fijo (arrastrar y redimensionar):** arrastra barras o hitos para mover fechas, estira los bordes izquierdo/derecho con tooltip en vivo y bloqueo contra fechas invertidas, salta a **Hoy**, sombrea fines de semana y usa **Deshacer / Rehacer** en 1 clic.
- **Dependencias, Ruta Crítica (CPM) y Cascada en 1 clic:** flechas `depends_on` con detección de conflictos y ciclos, resaltado automático de la **ruta crítica en cian** (sin confundirse con el rojo de conflictos) y reprogramación en cascada conservando la duración exacta de cada tarea.
- **Múltiples personas asignadas y colores sin colisiones:** asigna una o varias personas por tarea con **ayuda clara de comas y botones pulsables** (`Lucía, Mateo` o lista YAML), filtra por cualquiera individualmente y distingue prioridad vs. estado mediante formas direccionales (`▲` Alta rosa, `▬` Media azul, `▼` Baja gris).
- **Línea base (Plan original vs. Realidad):** guarda una foto de las fechas iniciales y muestra barras grises finas + desviaciones (`+4d` / `-2d`) tanto en el cronograma como en los informes.
- **Mapa de Carga por Equipo (pestaña `Carga`):** visualiza el **pico máximo de tareas pendientes simultáneas en un mismo día** por persona, con leyenda de colores, columnas `Pendientes / Total` (con desglose de completadas al pasar el ratón), `Pico/día` y `Estado`, y cajón desplegable en vivo.
- **Auditoría de Salud y Riesgos (pestaña `Salud`):** puntuación **0–100** con **desglose visible de restas** (`Parte de 100 · ...`), descripciones claras en cada tarjeta, vencimientos, conflictos, ciclos, enlaces rotos, desviaciones de línea base, personas sobrecargadas y corrección en cascada en 1 clic.
- **Inicio fácil sin comandos:** usa el **icono de la barra lateral izquierda** o el botón **Crear base de ejemplo** en Ajustes (se abre directamente en el Cronograma, sin tabla nativa duplicada), pasa el ratón por los botones para ver ayuda y abre **`? Guía`** cuando quieras.
- **Estudio de Informes Ejecutivos:** vista previa real con tus datos, opción de exportar solo filtradas, 3 plantillas, selector de secciones y columnas, **logo propio offline** desde tu bóveda, color de acento personalizable, exportación **PNG 2x**, **PDF vectorial paginado multipágina** y **Excel (`.xlsx`) de 3 hojas con fórmulas reales** (`COUNTA`, `COUNTIF`, `AVERAGE`, `SUM`, `MAX`).

### Gratis vs. Pro

| Función | Gratis | Pro ($19.99 pago único) |
| :--- | :---: | :---: |
| Gantt arrastrable/redimensionable (`Semana` y `Mes`, `Hoy`, `Deshacer`/`Rehacer`) | Incluida | Incluida |
| Pestaña Kanban **`Tablero`** sincronizada (arrastrar y selector móvil) | Incluida | Incluida |
| Fines de semana, iconos direccionales de prioridad, botones de asignados y filtros rápidos | Incluida | Incluida |
| Flechas de dependencia (`depends_on`), conflictos y selector con casillas | Incluida | Incluida |
| Crear/Editar/Eliminar tareas con calendarios, sincronización y auto-sync | Incluida | Incluida |
| Icono lateral de inicio rápido, `? Guía` y base de ejemplo bilingüe (EN/ES) con 6 tareas | Incluida | Incluida |
| Exportación **CSV** RFC 4180 (BOM + antifórmulas), **Markdown / Mermaid** y filtro | Incluida | Incluida |
| Vistas previas reales de métricas en **Carga** y **Salud** de tu base | Incluida | Incluida |
| **Ruta Crítica (CPM)** en cian y reprogramación en **Cascada (1 clic)** | — | Incluida |
| **Mover fechas masivo (1 clic)** con botones rápidos, filtros y vista previa | — | Incluida |
| **Línea base** (`Guardar base`), barras fantasma y desviaciones | — | Incluida |
| Pestaña **Carga** completa, cajón y **límite diario configurable (`1`–`10` / Sin límite)** | — | Incluida |
| Pestaña **Salud** completa (desglose por tarea, conflictos y corrección automática) | — | Incluida |
| **Estudio de Informes**: vista previa real, 3 plantillas, **logo offline y color** | — | Incluida |
| Exportación **Calendario `.ics`** offline (RFC 5545 Apple / Google / Outlook / Thunderbird) | — | Incluida |
| Informe **PDF vectorial paginado multipágina** (todas las tareas, riesgos accionables, logo) | — | Incluida |
| **Excel (`.xlsx`) de 3 hojas** con fórmulas vivas + hoja de Carga | — | Incluida |
| Informe **HTML** (3 temas + riesgos accionables), **SVG** vectorial y gráfico **PNG 2x** | — | Incluida |
| Escalas de zoom `Día`, `Trimestre` y `Año` + alertas de vencidos | — | Incluida |

### Transparencia y privacidad

- Etiqueta en Obsidian Community: `Optional payments`.
- Cero llamadas de red, cero telemetría, cero código ofuscado.
- Validación de claves Pro (`BF1...`) 100% local mediante Web Crypto (ECDSA P-256).

---

## License

MIT — see [LICENSE](./LICENSE).
