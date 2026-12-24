# CuadroLab

[![Deploy to GitHub Pages](https://github.com/alexis900/cuadrolab/actions/workflows/pages.yml/badge.svg)](https://github.com/alexis900/cuadrolab/actions/workflows/pages.yml)

**Demo pública:** https://alexis900.github.io/cuadrolab/

Aplicación web en React para **prototipar cuadros eléctricos** y comprobarlos al
instante contra una selección de exigencias del **REBT** (RD 842/2002), con
interfaz completamente internacionalizada (ES/EN).

> Herramienta educativa y orientativa. No sustituye el proyecto técnico, la
> memoria de diseño ni la certificación por un instalador autorizado.

## Funcionalidades

- **Editor de cuadro (CGMP)** sobre carriles DIN: biblioteca de IGA, diferencial,
  PIA, DPS y contactor modular; añadir con clic o arrastrando al carril, mover,
  recolocar con teclado, duplicar, copiar/pegar y eliminar. Incluye deshacer y
  rehacer (hasta 60 pasos), zoom del 60 % al 150 % y paneo arrastrando el fondo.
  Envolventes de 24, 36 o 48 módulos (filas de 12 módulos de 18 mm).
- **Cálculo eléctrico en vivo** por circuito: intensidad de diseño (`Ib`),
  intensidad admisible (`Iz`, tabla B1 PVC de ITC-BT-19), caída de tensión y
  límites del 3 % (alumbrado) / 5 % (otros usos).
- **Motor REBT** con más de 30 comprobaciones agrupadas por panel, circuitos,
  envolvente/ubicación, puesta a tierra y buenas prácticas. Cada incidencia
  indica la referencia normativa y permite saltar al dispositivo afectado.
- **Vista unifilar** en SVG generada automáticamente, con bloques de IGA,
  diferenciales, PIAs, DPS, contactores y cargas; los circuitos sin diferencial
  se destacan con línea discontinua.
- **Simulador de cargas**: conecta/desconecta circuitos, ajusta la potencia
  simulada de cada PIA, aplica escenarios (nominal, punta 125 %, solo alumbrado,
  apagado) y enchufa cargas típicas (termo, horno, lavadora, aire…). Calcula en
  vivo potencia simultánea, intensidad total, margen y carga del IGA, uso de cada
  PIA y carga por diferencial, con avisos de sobrecarga. El escenario se guarda
  por proyecto y no altera el prototipo ni las comprobaciones REBT.
- **Instalación solar fotovoltaica (autoconsumo)**: nueva vista **Solar** para
  dimensionar generador FV e inversor (paneles en serie, strings en paralelo,
  Voc/Vmp/Isc/Imp, coeficiente de temperatura, ventana MPP, ratio DC/AC), elegir
  zona/orientación/inclinación y modalidad con o sin excedentes. Incluye esquema
  del sistema, perfil horario de generación y consumo, balance energético anual,
  ahorro y retorno estimados, y 10 comprobaciones solares orientativas (Voc en
  frío, ventana MPP, corriente, cableado DC/AC con sección y caída, fusible por
  string, ratio DC/AC, protecciones DC/AC y modalidad de autoconsumo). El
  balance y el cableado se integran en la memoria técnica.
- **Cortocircuito y puesta a tierra**: Ik presunta en el origen, poder de corte
  del IGA y de los PIAs, disparo magnético al final de cada circuito y aviso de
  selectividad IGA–PIA–diferencial. Esquema TT o TN-S, sección del conductor de
  protección (ITC-BT-18), estimación de resistencia de picas verticales y
  coordinación Ra × IΔn ≤ 50 V con los diferenciales.
- **Simulación**: maniobra de IGA, diferenciales, PIAs y contactor; factor de
  carga del 50 % al 150 %; disparo por sobrecarga de PIAs y del IGA; registro de
  disparos y restablecimiento.
- **Memoria técnica** imprimible (A4): datos de instalación, previsión de cargas,
  verificación REBT completa, relación de materiales e hipótesis de cálculo.
  Exportable a PDF desde la impresión del navegador y lista de materiales a
  **CSV** y **Excel (.xlsx)**.
- **Exportación del unifilar** a **SVG** y **PNG** (con fuentes incrustadas para
  que el resultado sea autocontenido).
- **Etiquetas imprimibles** (A4) para cada aparato, con código QR que abre una
  copia del proyecto o su memoria. El QR contiene los datos comprimidos en el
  propio enlace (sin cuenta ni servidor) y se importa con las mismas validaciones
  que un JSON.
- **PWA offline**: instalable en escritorio/móvil; tras la primera carga la
  aplicación, sus fuentes y los proyectos guardados funcionan sin conexión.
  Incluye manifest, iconos 192/512/maskable y service worker con precache.
- **Plantillas**: vivienda grado elevado, vivienda grado elevado + solar,
  vivienda grado básico, local comercial y cuadro en blanco.
- **Proyectos**: creación, cambio, duplicado, borrado e importación/exportación
  JSON; todo se guarda en `localStorage` (sin backend).
- **i18n**: español e inglés, cambio en vivo sin recargar, `<html lang>`
  actualizado, formato de números/fechas/listas con `Intl`, catálogos separados
  y paridad de claves comprobada por tipos y tests.
- **Tema claro/oscuro**, diseño responsive y foco visible para navegación por
  teclado.
- **Iconos** de [IconMCP](https://iconmcp.com) (MIT), obtenidos de su servidor
  MCP y centralizados en `src/components/IconMCP.tsx`.

## Despliegue

El workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) publica
`dist/` en GitHub Pages en cada push a `main`:

1. Instala con Node.js 24 (`npm ci`).
2. Ejecuta `npm run check` (tipos, ESLint, 133 tests y build).
3. Sube el artefacto de Pages y lo despliega con las acciones oficiales.

Vite usa `base: './'`, por lo que los assets son relativos y funcionan tanto en
la raíz como en `https://alexis900.github.io/cuadrolab/`.

## Stack

- React 19 + TypeScript 5.9 + Vite 8
- Vitest + Testing Library (133 tests unitarios y de componentes)
- Playwright + Chromium (17 tests end-to-end)
- ESLint 10 + typescript-eslint
- PWA con `vite-plugin-pwa` (Workbox); QR con `qrcode-generator`;
  compresión y XLSX con `fflate`
- Fuentes locales con `@fontsource` (Space Grotesk e IBM Plex Mono)

## Puesta en marcha

Requiere Node.js 24 o superior.

```sh
npm install
npm run dev
```

La aplicación queda en `http://localhost:5180`.

## Scripts

```sh
npm run dev        # servidor de desarrollo con HMR
npm run build      # tsc -b + build de producción
npm run preview    # sirve dist/
npm run typecheck  # comprobación de tipos
npm run lint       # ESLint
npm run test       # tests unitarios y de componentes
npm run test:e2e   # tests end-to-end (build + preview + Playwright)
npm run check      # typecheck + lint + test + build
npm run check:all  # check + test:e2e
```

## Alcance REBT aplicado

| Referencia | Comprobaciones |
| --- | --- |
| ITC-BT-08 | Esquema de puesta a tierra TT (pica + diferencial) o TN-S (PE separado). |
| ITC-BT-10 | Potencia mínima de vivienda: 5.750 W (básico) / 9.200 W (elevado). |
| ITC-BT-17 | Presencia de IGA, poder de corte ≥ 4,5 kA y frente a la Ik presunta, IP ≥ 30, IK ≥ 07, altura de montaje (1,4–2 m en vivienda; ≥ 1 m en local), ubicación fuera de dormitorios/baños y junto a la entrada y protección de todos los circuitos. |
| ITC-BT-18 | Sección mínima del conductor de protección frente a la mayor fase (tabla 1) y estimación de la resistencia de picas verticales. |
| ITC-BT-19 | Intensidad admisible (cobre, PVC, método B1, 40 °C, sin agrupamiento) y caída de tensión (3 % alumbrado / 5 % otros usos). |
| ITC-BT-22 | `Ib ≤ In ≤ Iz` en cada circuito, poder de corte de los PIAs frente a la Ik, disparo magnético al final del circuito y aviso de selectividad IGA–PIA–diferencial. |
| ITC-BT-23 | DPS necesario con acometida aérea; no exigible con acometida subterránea en su totalidad. |
| ITC-BT-24 | Cobertura diferencial, sensibilidad de 30 mA en vivienda, recomendación de tipo A o superior y coordinación Ra × IΔn ≤ 50 V en TT. |
| ITC-BT-25 | Circuitos mínimos C1–C5, calibres y secciones mínimas de C1–C12 (tabla 1), máximo 5 circuitos por diferencial e intensidad asignada del diferencial ≥ IGA. |

### Solar fotovoltaica

La vista **Solar** aplica una selección orientativa de buenas prácticas y
referencias de autoconsumo: ITC-BT-40 (instalaciones generadoras), RD 244/2019
(autoconsumo y excedentes) y UNE-EN 62548 / ficha del inversor para el diseño
del string. Comprueba Voc del string en frío, ventana MPP, corriente de entrada,
cableado DC (sección, corriente de diseño 1,25 × Isc y caída con Imp), fusible
por string (necesario desde 3 strings en paralelo, rango orientativo 1,25–2,4 ×
Isc), cableado AC del inversor (sección y caída ≤ 1,5 %), ratio DC/AC,
protecciones DC, protecciones AC/anti-islanding y modalidad de autoconsumo.

La producción, el autoconsumo, los excedentes, el ahorro y el retorno se
estiman con rendimientos zonales aproximados, un perfil solar y un perfil de
consumo de día medio. Son valores orientativos y no sustituyen un estudio
horario, la ficha real de los equipos ni la legalización de la instalación.

### Hipótesis y limitaciones

- Cálculo de caída de tensión con cobre, γ = 56 m/(Ω·mm²) y reactancia lineal
  de 0,08 mΩ/m; no se modelan agrupamientos, armónicos ni temperatura ambiente.
- La demanda trifásica se estima sumando corrientes de línea (hipótesis
  conservadora); no se comprueba el equilibrio de fases.
- La Ik en el origen es un dato del proyecto (4,5 kA por defecto). La
  impedancia de fuente y el cortocircuito al final de cada circuito se estiman
  con cobre, γ = 56 m/(Ω·mm²) y sin aportación de motores; el disparo magnético
  se comprueba con el lazo fase–neutro. La selectividad es un aviso orientativo:
  no sustituye las tablas de coordinación del fabricante.
- La resistencia de tierra se estima con picas verticales de 16 mm de diámetro
  y terreno homogéneo; no sustituye una medida de campo. La sección del
  conductor de protección se contrasta con la mayor fase de los circuitos.
- Las tablas están resumidas para prototipado. Para tramitación, consultar el
  REBT consolidado y las normas UNE de aplicación.

## Internacionalización

- Catálogos planos con claves semánticas: `src/i18n/locales/es.ts` (idioma
  fuente) y `src/i18n/locales/en.ts`. TypeScript exige que ambos tengan
  exactamente las mismas claves.
- `src/i18n/index.tsx` expone `I18nProvider`, `useI18n()` y `translate()`.
  Resuelve interpolación con parámetros nombrados, plurales con
  `Intl.PluralRules`, listas con `Intl.ListFormat`, números con
  `Intl.NumberFormat` y claves anidadas mediante el prefijo `@`.
- El idioma se detecta una sola vez (almacenamiento o `navigator.language`), se
  persiste en `localStorage` y actualiza `document.documentElement.lang` y el
  título del documento.
- Los nombres de circuito y proyecto de las plantillas usan claves de
  traducción; al renombrarlos se guardan como datos del usuario.

## Estructura

```text
src/
  domain/        modelo, cálculo, layout DIN, motor REBT, simulación,
                 plantillas, operaciones, serialización y tests
  i18n/          provider, catálogos ES/EN, helpers de formato y tests
  state/         useWorkspace: persistencia, proyectos y acciones
  components/    editor, inspector, cumplimiento, unifilar, memoria,
                 simulación, modales, toasts e iconos
  styles/        tokens y estilos (global, tablero, vistas y print)
e2e/             pruebas Playwright
```

## Licencia

MIT — consulta `LICENSE`.
