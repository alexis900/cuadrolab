# CuadroLab

Prototipado interactivo de cuadros eléctricos con comprobaciones basadas en el
REBT (RD 842/2002) e interfaz internacionalizada (ES/EN).

> Estado: en desarrollo activo. La vista previa se sirve con Vite.

## Puesta en marcha

```sh
npm install
npm run dev
```

## Scripts

```sh
npm run dev        # servidor de desarrollo
npm run build      # comprobación de tipos + build de producción
npm run test       # tests unitarios y de componentes (Vitest)
npm run test:e2e   # tests end-to-end (Playwright)
npm run lint       # ESLint
npm run check      # typecheck + lint + test + build
```

## Alcance normativo

Las comprobaciones son orientativas y se basan en una selección de las
Instrucciones Técnicas Complementarias del REBT: ITC-BT-10, 17, 19, 22, 23, 24 y
25. No sustituyen el proyecto técnico, la memoria de diseño ni la certificación
por un instalador autorizado.
