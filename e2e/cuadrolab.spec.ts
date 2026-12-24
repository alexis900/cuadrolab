import { readdir, stat, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Page } from '@playwright/test';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

const statusPill = (page: Page) => page.getByRole('button', { name: 'Ver comprobaciones REBT' });

async function gotoApp(page: Page): Promise<string[]> {
  const errors = collectErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const skipTour = page.getByRole('button', { name: 'Saltar tour' });
  if (await skipTour.isVisible().catch(() => false)) await skipTour.click();
  return errors;
}

function pdfPageCount(bytes: Buffer): number {
  const text = bytes.toString('latin1');
  const matches = text.match(/\/Type\s*\/Page\b/g);
  if (matches && matches.length > 0) return matches.length;
  const count = /\/Count\s+(\d+)/.exec(text);
  return count ? Number(count[1]) : 0;
}

async function setRangeValue(page: Page, label: string, value: string) {
  const slider = page.getByLabel(label);
  await slider.evaluate((element, nextValue) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(element, nextValue);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('loads the elevated dwelling prototype with live REBT status', async ({ page }) => {
  const errors = await gotoApp(page);
  await expect(page).toHaveTitle('Vivienda · Grado elevado · CuadroLab');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
  ).toBeVisible();
  await expect(statusPill(page)).toHaveText('Cumple REBT');
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(9);
  await expect(page.getByText('9200 W')).toBeVisible();
  await expect(page.getByText('40 A', { exact: true }).first()).toBeVisible();
  await expect(page.locator('.rebt-ring-text')).toHaveCount(0);
  await expect(page.getByText('10 módulos libres')).toBeVisible();

  // No page-level overflow on a 1440px viewport.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('edits a circuit, shows REBT non-compliance and fixes it', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('button', { name: /^C1 · Alumbrado,/ }).click();
  await expect(page.getByRole('heading', { name: 'C1 · Alumbrado' })).toBeVisible();

  await page.getByLabel(/Potencia de cálculo/).fill('20000');
  await expect(statusPill(page)).toHaveText('No cumple');
  await expect(page.getByRole('button', { name: /^C1 · Alumbrado,/ })).toHaveClass(/has-fail/);

  await statusPill(page).click();
  await expect(page.getByText('No cumple el REBT')).toBeVisible();
  await expect(page.getByText('91%')).toBeVisible();
  await expect(
    page.getByText(/La intensidad de cálculo supera el calibre del PIA en C1/),
  ).toBeVisible();
  await expect(page.getByText(/Caída de tensión excesiva en C1/)).toBeVisible();

  await page.getByRole('button', { name: /Abrir C1 · Alumbrado/ }).first().click();
  await page.getByLabel(/Potencia de cálculo/).fill('400');
  await expect(statusPill(page)).toHaveText('Cumple REBT');
  await expect(page.getByText('Cumple el REBT')).toHaveCount(0);
});

test('adds, reorders and deletes devices; keyboard interaction updates the checks', async ({
  page,
}) => {
  await gotoApp(page);
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(9);

  // Add an MCB from the library by clicking its card.
  await page.getByRole('button', { name: 'Añadir Pequeño interruptor automático al cuadro' }).click();
  await expect(page.getByRole('heading', { name: 'C12 · Auxiliares adicionales' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(10);
  // Adding 1,000 W increases demand above the 40 A IGA.
  await expect(statusPill(page)).toHaveText('No cumple');

  // Delete the new device from the inspector and recover compliance.
  await page.getByRole('button', { name: 'Eliminar dispositivo' }).click();
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(9);
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  // Keyboard: move C1 down to the closest free gap on row 3 (slot 8), then
  // step right to slot 9 and back left to slot 8.
  const c1 = page.getByRole('button', { name: /^C1 · Alumbrado,/ });
  await c1.focus();
  await c1.press('ArrowDown');
  await expect(c1).toHaveAttribute('style', /grid-column: 9 \/ span 2/);
  await c1.press('ArrowRight');
  await expect(c1).toHaveAttribute('style', /grid-column: 10 \/ span 2/);
  await c1.press('ArrowLeft');
  await expect(c1).toHaveAttribute('style', /grid-column: 9 \/ span 2/);

  // Duplicate C1 with Ctrl+D and remove it with Delete using the keyboard.
  await c1.press('Control+d');
  await expect(page.getByRole('heading', { name: /C12 · / })).toBeVisible();
  await page.getByRole('button', { name: /^C12 · / }).focus();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('button', { name: /^C12 · / })).toHaveCount(0);

  // Deleting a basic circuit is detected immediately.
  await page.getByRole('button', { name: /^C1 · Alumbrado,/ }).focus();
  await page.keyboard.press('Delete');
  await expect(statusPill(page)).toHaveText('No cumple');
  await statusPill(page).click();
  await expect(page.getByText('Faltan circuitos básicos de vivienda: C1.')).toBeVisible();
});

test('drags a library device onto a specific rail', async ({ page }) => {
  await gotoApp(page);
  const source = page.getByRole('button', { name: 'Añadir Protector contra sobretensiones al cuadro' });
  // Drag the SPD from the library and drop it on the free gap at the end of row 3.
  const rail = page.locator('.rail[data-rail="2"]');
  const railBox = await rail.boundingBox();
  if (!railBox) throw new Error('rail not found');
  await source.dragTo(rail, {
    targetPosition: { x: railBox.width * 0.84, y: railBox.height / 2 },
  });
  // A second SPD should now be placed and selected.
  await expect(page.getByRole('heading', { name: /^DPS/ })).toBeVisible();
  await expect(page.locator('.device-spd')).toHaveCount(2);
  // Both RCD groups already have 4 and 5 circuits; the new SPD does not break compliance.
  await expect(statusPill(page)).toHaveText('Cumple REBT');
});

test('simulates switching, overload trips and reset', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('tab', { name: 'Simulación' }).click();
  await expect(page.getByText('Monitor de simulación')).toBeVisible();
  await expect(page.getByText('EN TENSIÓN').first()).toBeVisible();

  // Open the main breaker.
  await page.getByRole('button', { name: /^Maniobrar IGA/ }).click();
  await expect(page.getByText('IGA abierto: instalación sin tensión.')).toBeVisible();
  await expect(page.locator('.sim-status-pill')).toHaveText('SIN TENSIÓN');
  await expect(page.locator('.sim-circuit-ok')).toHaveCount(0);

  // Reset and verify all circuits live again.
  await page.getByRole('button', { name: 'Restablecer simulación' }).click();
  await expect(page.locator('.sim-status-pill')).toHaveText('EN TENSIÓN');
  await expect(page.locator('.sim-circuit-ok')).toHaveCount(9);
  await expect(page.getByText('Sin disparos por sobrecarga.')).toBeVisible();

  // Open one circuit from the board; only that circuit loses voltage.
  await page.getByRole('button', { name: /^Maniobrar C3 · Cocina y horno/ }).click();
  const c3Row = page.locator('.sim-circuit', { hasText: 'Cocina y horno' });
  await expect(c3Row).toHaveClass(/sim-circuit-off/);
  await expect(page.locator('.sim-status-pill')).toHaveText('EN TENSIÓN');

  // Restore C3 and raise the load to 150 %; the IGA must trip on overload.
  await page.getByRole('button', { name: /^Maniobrar C3 · Cocina y horno/ }).click();
  await setRangeValue(page, 'Factor de carga', '150');
  await expect(page.getByRole('alert')).toContainText('Protecciones disparadas');
  await expect(page.getByText('IGA disparado por sobrecarga.').first()).toBeVisible();
  await expect(page.getByText(/disparado: 60 A > 40 A/)).toBeVisible();
  await expect(page.locator('.sim-status-pill')).toHaveText('SIN TENSIÓN');

  // Reset clears the trip log and returns to 100 % load.
  await page.getByRole('button', { name: 'Restablecer simulación' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Sin disparos por sobrecarga.')).toBeVisible();
  await expect(page.getByLabel('Factor de carga')).toHaveValue('100');
});

test('simulates loads and overloads the lighting circuit with a water heater', async ({
  page,
}) => {
  await gotoApp(page);
  await page.getByRole('tab', { name: 'Cargas' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Simulador de cargas' }),
  ).toBeVisible();
  await expect(page.locator('.load-verdict-pill')).toHaveText('Carga admisible');
  await expect(page.locator('.load-circuit')).toHaveCount(9);
  await expect(page.getByText('9 de 9 circuitos con carga')).toBeVisible();
  await expect(page.locator('.load-ring-text')).toHaveText('100%');
  await expect(page.locator('.load-metrics')).toContainText('9200 W');
  await expect(page.locator('.load-metrics')).toContainText('40 A');

  // Plug a 2,000 W water heater into C1 (lighting: 10 A PIA, 1.5 mm²).
  await page
    .getByLabel('Enchufar una carga típica a C1 · Alumbrado')
    .selectOption('waterHeater');
  await expect(page.locator('.load-verdict-pill')).toHaveText('Sobrecarga');
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Sobrecarga detectada');
  await expect(alert).toContainText('La demanda simulada (48,7 A) supera el IGA de 40 A.');
  await expect(alert).toContainText('PIAs por encima de su calibre: C1.');
  const c1 = page.locator('.load-circuit').first();
  await expect(c1).toHaveClass(/load-tone-over/);
  await expect(c1).toContainText('2400 W');
  await expect(c1).toContainText('10,43 A');
  await expect(c1).toContainText('104 %');
  await expect(page.locator('.load-ring-text')).toHaveText('122%');
  await expect(page.locator('.load-rcd').first()).toContainText('36,09 A / 40 A');
  await page.screenshot({ path: 'e2e/screenshots/loads-thermo.png' });

  // Unplugging C1 resolves the overload (38.3 A remain, below the 40 A IGA).
  await page.getByRole('switch', { name: 'Conectar o desconectar C1 · Alumbrado' }).uncheck();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.load-verdict-pill')).toHaveText('Carga admisible');
  await expect(page.getByText('8 de 9 circuitos con carga')).toBeVisible();
  await expect(c1).toHaveClass(/load-tone-off/);

  // Peak scenario overloads the IGA; all-off and nominal presets restore control.
  await page.getByRole('button', { name: 'Punta 125 %' }).click();
  await expect(page.locator('.load-verdict-pill')).toHaveText('Sobrecarga');
  await expect(page.getByRole('alert')).toContainText('supera el IGA de 40 A');
  await page.getByRole('button', { name: 'Apagar todo' }).click();
  await expect(page.getByText('0 de 9 circuitos con carga')).toBeVisible();
  await expect(page.locator('.load-verdict-pill')).toHaveText('Carga admisible');
  await expect(page.locator('.load-ring-text')).toHaveText('0%');

  // The load scenario persists in localStorage together with the project.
  await page.reload();
  await page.getByRole('tab', { name: 'Cargas' }).click();
  await expect(page.getByText('0 de 9 circuitos con carga')).toBeVisible();
  await expect(page.locator('.load-ring-text')).toHaveText('0%');

  // Switching language translates the whole view live.
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Load simulator' })).toBeVisible();
  await expect(page.getByText('0 of 9 circuits loaded')).toBeVisible();
  await expect(page.locator('.load-verdict-pill')).toHaveText('Load within limits');
  await page.getByRole('button', { name: 'Nominal 100 %' }).click();
  await expect(page.getByText('9 of 9 circuits loaded')).toBeVisible();
  await expect(page.locator('.load-range-ends').first()).toContainText('W');
  await page.screenshot({ path: 'e2e/screenshots/loads-en.png' });
});

test('switches language live and persists it after reload', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('heading', { level: 1, name: 'General control and protection panel' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch project' })).toContainText(
    'Dwelling · Elevated grade',
  );
  await expect(page.getByRole('button', { name: /^C1 · Lighting,/ })).toBeVisible();
  await expect(page.getByText('10 free modules')).toBeVisible();

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(
    page.getByRole('heading', { level: 1, name: 'General control and protection panel' }),
  ).toBeVisible();
  await expect(page).toHaveTitle('Dwelling · Elevated grade · CuadroLab');

  await page.getByRole('button', { name: 'PT', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Quadro geral de comando e proteção' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mudar de projeto' })).toContainText(
    'Habitação · Grau elevado',
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt');

  await page.getByRole('button', { name: 'ES', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
  ).toBeVisible();
});

test('uses templates, renders schematic and report, and exports a printable PDF', async ({
  page,
}) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Plantillas' }).click();
  const dialog = page.getByRole('dialog', { name: 'Elige una plantilla' });
  await expect(dialog.getByRole('button')).toHaveCount(6);
  await dialog.getByRole('button', { name: /Local comercial/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Local comercial',
  );
  await expect(page.getByRole('button', { name: /^L\d+ · / })).toHaveCount(8);
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  await page.getByRole('tab', { name: 'Unifilar' }).click();
  await expect(page.getByRole('img', { name: /Esquema unifilar del cuadro/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Esquema unifilar' })).toBeVisible();
  await expect(page.locator('.drawing-sheet')).toContainText('Local comercial');
  await expect(page.locator('.unifilar-svg')).toContainText('L1 · 10 A');
  await expect(page.locator('.unifilar-svg')).not.toContainText('CC ·');
  await page.screenshot({ path: 'e2e/screenshots/unifilar-local.png' });

  await page.getByRole('tab', { name: 'Memoria' }).click();
  await expect(
    page.getByRole('heading', { name: 'Memoria técnica del cuadro eléctrico' }),
  ).toBeVisible();
  await expect(page.getByText(/29 de 29 comprobaciones superadas/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /Relación de materiales/ })).toBeVisible();
  await expect(page.getByText('Potencia de cálculo')).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/memoria-local.png' });

  // Print media hides the application chrome and keeps the report sheet.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.app-header')).toBeHidden();
  await expect(page.locator('.report-sheet')).toBeVisible();
  await page.pdf({
    path: 'test-results/cuadrolab-memoria.pdf',
    format: 'A4',
    printBackground: true,
  });
  const pdfStats = await stat('test-results/cuadrolab-memoria.pdf');
  expect(pdfStats.size).toBeGreaterThan(10_000);
  await page.emulateMedia({ media: 'screen' });
});

test('exports a project JSON and imports it back, rejecting invalid files', async ({ page }) => {
  await gotoApp(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^cuadrolab-.*\.json$/);
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error('download path missing');
  const raw = await readFile(downloadPath, 'utf8');
  const exported = JSON.parse(raw) as { name: string; devices: unknown[]; generator: string };
  expect(exported.generator).toBe('CuadroLab');
  expect(exported.name).toBe('Vivienda · Grado elevado');
  expect(exported.devices).toHaveLength(13);
  await expect(page.getByText('Proyecto exportado como JSON.')).toBeVisible();

  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles({
    name: 'vivienda.json',
    mimeType: 'application/json',
    buffer: Buffer.from(raw, 'utf8'),
  });
  await expect(page.getByText('Proyecto importado correctamente.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Vivienda · Grado elevado (2)',
  );

  await fileInput.setInputFiles({
    name: 'roto.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{esto no es json', 'utf8'),
  });
  await expect(page.getByText('El archivo no contiene JSON válido.')).toBeVisible();

  await fileInput.setInputFiles({
    name: 'invalido.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ hello: 'world' }), 'utf8'),
  });
  await expect(
    page.getByText('El archivo no tiene la estructura de un proyecto de CuadroLab.'),
  ).toBeVisible();
});

test('works in dark mode and with a clean blank project', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Activar modo oscuro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: 'e2e/screenshots/design-dark.png' });

  await page.getByRole('button', { name: 'Plantillas' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Cuadro en blanco/ }).click();
  await expect(page.getByText('Sin incidencias', { exact: false })).toHaveCount(0);
  await expect(statusPill(page)).toHaveText('No cumple');
  await page.getByRole('tab', { name: 'Unifilar' }).click();
  await expect(page.getByText('Aún no hay nada que esquematizar')).toBeVisible();
  await page.getByRole('tab', { name: 'Cargas' }).click();
  await expect(page.getByText('No hay circuitos que simular')).toBeVisible();
  await page.getByRole('button', { name: 'Ir al prototipo' }).click();
  await expect(page.locator('.rail.is-empty')).toHaveCount(3);
});

test('undoes, redoes, copies/pastes devices and zooms/pans the board', async ({ page }) => {
  await gotoApp(page);
  const mcbButtons = page.getByRole('button', { name: /^C\d+ · / });
  await expect(mcbButtons).toHaveCount(9);
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Rehacer' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pegar dispositivo' })).toBeDisabled();

  // Copy + paste from the toolbar.
  await page.getByRole('button', { name: /^C1 · Alumbrado,/ }).click();
  await page.getByRole('button', { name: 'Copiar dispositivo' }).click();
  await expect(page.getByText('Dispositivo copiado. Pulsa Pegar o Ctrl+V.')).toBeVisible();
  await page.getByRole('button', { name: 'Pegar dispositivo' }).click();
  await expect(page.getByRole('heading', { name: 'C12 · Auxiliares adicionales' })).toBeVisible();
  await expect(mcbButtons).toHaveCount(10);

  // Copy + paste from the keyboard (C2 becomes the new C13).
  await page.getByRole('button', { name: /^C2 · Tomas de uso general,/ }).click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(
    page.getByRole('heading', { name: 'C13 · Recarga de vehículo eléctrico' }),
  ).toBeVisible();
  await expect(mcbButtons).toHaveCount(11);

  // Undo twice, redo once from the keyboard, then exercise toolbar buttons.
  await page.keyboard.press('Control+z');
  await expect(mcbButtons).toHaveCount(10);
  await page.keyboard.press('Control+z');
  await expect(mcbButtons).toHaveCount(9);
  await page.keyboard.press('Control+Shift+z');
  await expect(mcbButtons).toHaveCount(10);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(mcbButtons).toHaveCount(9);
  await page.getByRole('button', { name: 'Rehacer' }).click();
  await expect(mcbButtons).toHaveCount(10);
  await page.getByRole('button', { name: 'Deshacer' }).click();
  await expect(mcbButtons).toHaveCount(9);

  // Zoom in to 150 % and drag the canvas background to pan.
  for (let step = 0; step < 5; step += 1) {
    await page.getByRole('button', { name: 'Acercar' }).click();
  }
  await expect(page.locator('.zoom-value')).toHaveText('150 %');
  const viewport = page.locator('.board-viewport');
  const metrics = await viewport.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
  }));
  expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  const box = await viewport.boundingBox();
  if (!box) throw new Error('board viewport not visible');
  await page.mouse.move(box.x + 4, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x - 80, box.y + 90, { steps: 8 });
  await page.mouse.up();
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await page.screenshot({ path: 'e2e/screenshots/board-zoom.png' });

  await page.getByRole('button', { name: 'Restablecer zoom al 100 %' }).click();
  await expect(page.locator('.zoom-value')).toHaveText('100 %');
  await expect(page.getByRole('button', { name: 'Restablecer zoom al 100 %' })).toBeDisabled();
});

test('sizes and checks a solar self-consumption installation from the solar template', async ({
  page,
}) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Plantillas' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vivienda · Grado elevado \+ Solar/ })
    .click();
  await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Vivienda · Grado elevado + Solar',
  );
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(9);

  await page.getByRole('tab', { name: 'Solar' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Instalación solar fotovoltaica' }),
  ).toBeVisible();
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar conforme');
  await expect(page.locator('.solar-metrics')).toContainText('2,7 kWp');
  await expect(page.locator('.solar-metrics')).toContainText('3715 kWh');
  await expect(page.getByText('10 de 10 comprobaciones solares superadas')).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Perfil horario de generación solar y consumo' }),
  ).toBeVisible();
  await expect(page.locator('.solar-flow')).toContainText('Generador FV');
  await expect(page.locator('.solar-flow')).toContainText('Protección AC 20 A + anti-islanding');
  await expect(page.locator('.solar-chart')).toBeVisible();
  await expect(page.locator('.solar-cable-grid')).toContainText('Tramo DC (string → inversor)');
  await expect(page.locator('.solar-cable-grid')).toContainText('Tramo AC (inversor → cuadro)');
  await expect(page.locator('.solar-cable-grid')).toContainText('Fusible por string');
  await expect(page.locator('.solar-cable-grid')).toContainText('14,3 A de diseño ≤ 54 A admisibles');
  await page.screenshot({ path: 'e2e/screenshots/solar.png' });

  // A long AC inverter run exceeds the 1.5 % voltage-drop guidance.
  await page.getByLabel('Longitud AC').fill('50');
  await expect(page.locator('.solar-status-pill')).toHaveText('Revisar diseño solar');
  await expect(page.getByText(/Cable AC de 4 mm² y 50 m insuficiente/)).toBeVisible();
  await page.getByLabel('Longitud AC').fill('15');
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar conforme');

  // A 22-panel string exceeds the inverter 1,000 V limit at cold temperature.
  await page.getByLabel('Paneles en serie').fill('22');
  await expect(page.locator('.solar-status-pill')).toHaveText('Revisar diseño solar');
  await expect(page.getByText(/supera los 1000 V máximos del inversor/)).toBeVisible();
  await expect(page.getByText('7 de 10 comprobaciones solares superadas')).toBeVisible();
  await page.getByLabel('Paneles en serie').fill('6');
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar conforme');

  // No-surplus mode warns about the anti-dump requirement.
  await page.getByLabel('Modalidad de autoconsumo').selectOption('no-surplus');
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar con avisos');
  await expect(page.getByText(/sistema anti-vertido, RD 244\/2019/)).toBeVisible();
  await expect(page.locator('.solar-balance')).toContainText('Excedentes limitados');
  await page.getByLabel('Modalidad de autoconsumo').selectOption('surplus');
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar conforme');

  // The technical report includes the solar section with the configuration.
  await page.getByRole('tab', { name: 'Memoria' }).click();
  await expect(
    page.getByRole('heading', { name: '3. Instalación solar fotovoltaica' }),
  ).toBeVisible();
  await expect(page.getByText(/6 paneles de 450 Wp \(2,7 kWp\)/)).toBeVisible();
  await expect(page.getByText(/Cableado y fusible:\s*DC 6 mm² \(20 m, caída 0,51 %\)/)).toBeVisible();
  await expect(page.getByText(/Fusible por string: 15 A/)).toBeVisible();
  await expect(page.getByText(/10 de 10 comprobaciones solares superadas/)).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/solar-report.png' });
});

test('checks short-circuit breaking capacity, selectivity and earthing settings', async ({
  page,
}) => {
  await gotoApp(page);
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  // Prospective Ik above the 6 kA IGA/MCB breaking capacity.
  await page.getByLabel(/Ik presunta en el origen/).fill('10');
  await expect(statusPill(page)).toHaveText('No cumple');
  await statusPill(page).click();
  await expect(
    page.getByText(/Poder de corte de 6 kA inferior a la Ik presunta de 10 kA/),
  ).toBeVisible();
  await expect(page.getByText(/Poder de corte insuficiente en C1/)).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/protection.png' });

  // Restore Ik and force a PE section failure.
  await page.getByRole('tab', { name: 'Propiedades' }).click();
  await page.getByLabel(/Ik presunta en el origen/).fill('4.5');
  await page.getByLabel(/Conductor de protección principal/).selectOption('2.5');
  await expect(statusPill(page)).toHaveText('No cumple');
  await statusPill(page).click();
  await expect(
    page.getByText(/Conductor de protección de 2,5 mm² insuficiente/),
  ).toBeVisible();

  // A 3 kA PIA cannot be used with a 4.5 kA prospective short-circuit current.
  await page.getByRole('tab', { name: 'Propiedades' }).click();
  await page.getByLabel(/Conductor de protección principal/).selectOption('10');
  await expect(statusPill(page)).toHaveText('Cumple REBT');
  await page.getByRole('button', { name: /^C1 · Alumbrado,/ }).click();
  await page.getByLabel('Poder de corte').selectOption('3');
  await expect(statusPill(page)).toHaveText('No cumple');
  await statusPill(page).click();
  await expect(page.getByText(/Poder de corte insuficiente en C1/)).toBeVisible();
  await page.getByRole('button', { name: /Abrir C1 · Alumbrado/ }).first().click();
  await page.getByLabel('Poder de corte').selectOption('6');
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  // A high-resistivity TT electrode warns above 37 Ω; TN-S bypasses the rod limit.
  await page.getByRole('button', { name: 'Cerrar ficha del dispositivo' }).click();
  await page.getByLabel(/Resistividad del terreno/).fill('500');
  await expect(statusPill(page)).toHaveText('Con avisos');
  await page.getByLabel(/Esquema de puesta a tierra/).selectOption('TN-S');
  await expect(page.getByLabel(/Resistividad del terreno/)).toHaveCount(0);
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  // The report includes the short-circuit and earthing data.
  await page.getByRole('tab', { name: 'Memoria' }).click();
  await expect(page.getByText(/Ik presunta 4,5 kA · mínima al final de circuitos 0,4 kA/)).toBeVisible();
  await expect(page.getByText(/TN-S \(PE separado\) · PE 10 mm²/)).toBeVisible();
  await expect(page.locator('.report-sheet')).toContainText('Puesta a tierra');
});

test('prints labels and opens the project or report from QR deep links', async ({
  page,
  context,
}) => {
  await gotoApp(page);
  await page.getByRole('tab', { name: 'Etiquetas' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Etiquetas del cuadro' }),
  ).toBeVisible();
  await expect(page.locator('.label-card')).toHaveCount(13);
  const firstQr = page.locator('.label-qr img').first();
  await expect(firstQr).toBeVisible();
  const projectLink = await firstQr.getAttribute('data-qr-link');
  if (!projectLink) throw new Error('missing project deep link');
  expect(projectLink).toMatch(/^http:\/\/127\.0\.0\.1:4173\/#project=/);
  expect(projectLink.length).toBeLessThan(700);
  expect(
    await firstQr.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
  ).toBe(true);
  await expect(page.locator('.label-card', { hasText: 'C1 · Alumbrado' })).toContainText(
    '10 A · curva C · 1,5 mm² · 2P',
  );
  await page.screenshot({ path: 'e2e/screenshots/labels.png' });

  // Switch the QR target to the technical report.
  const targetGroup = page.getByRole('group', { name: 'Destino del código QR' });
  await targetGroup.getByRole('button', { name: 'Memoria' }).click();
  await expect(firstQr).toHaveAttribute('data-qr-target', 'report');
  const reportLink = await firstQr.getAttribute('data-qr-link');
  if (!reportLink) throw new Error('missing report deep link');
  expect(reportLink).toMatch(/#report=/);
  await expect(page.locator('.label-qr figcaption').first()).toHaveText('Abrir memoria');

  // Print media hides controls and exports a multi-label PDF.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.labels-actions')).toBeHidden();
  await expect(page.locator('.labels-sheet-head')).toBeHidden();
  await expect(page.locator('.label-card').first()).toBeVisible();
  await page.pdf({
    path: 'test-results/cuadrolab-etiquetas.pdf',
    format: 'A4',
    printBackground: true,
  });
  expect((await stat('test-results/cuadrolab-etiquetas.pdf')).size).toBeGreaterThan(10_000);
  await page.emulateMedia({ media: 'screen' });

  // Open the report link: the project is imported and the report is shown.
  const reportPage = await context.newPage();
  await reportPage.goto(reportLink);
  await expect(
    reportPage.getByRole('heading', { level: 1, name: 'Memoria técnica del cuadro eléctrico' }),
  ).toBeVisible();
  await expect(reportPage.getByText('Proyecto abierto desde el enlace del QR.')).toBeVisible();
  await expect(reportPage.locator('.report-subtitle')).toContainText(
    'Vivienda · Grado elevado (2)',
  );
  expect(await reportPage.evaluate(() => window.location.hash)).toBe('');
  await reportPage.screenshot({ path: 'e2e/screenshots/deeplink-report.png' });
  await reportPage.close();

  // Open the project link: the prototype is loaded with every device.
  const projectPage = await context.newPage();
  await projectPage.goto(projectLink);
  await expect(
    projectPage.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
  ).toBeVisible();
  await expect(projectPage.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Vivienda · Grado elevado',
  );
  await expect(projectPage.locator('.device-card')).toHaveCount(13);
  expect(await projectPage.evaluate(() => window.location.hash)).toBe('');
  await projectPage.close();
});

test('exports the single-line diagram as SVG/PNG and the BOM as CSV/XLSX', async ({ page }) => {
  await gotoApp(page);

  const grab = async (buttonName: string, destination: string) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: buttonName }).click(),
    ]);
    await download.saveAs(destination);
    return { size: (await stat(destination)).size, filename: download.suggestedFilename() };
  };

  await page.getByRole('tab', { name: 'Unifilar' }).click();
  await expect(page.locator('.unifilar-svg')).toBeVisible();

  const svgDownload = await grab('Exportar SVG', 'test-results/unifilar.svg');
  expect(svgDownload.filename).toBe('cuadrolab-unifilar-vivienda-grado-elevado.svg');
  expect(svgDownload.size).toBeGreaterThan(20_000);
  const svg = await readFile('test-results/unifilar.svg', 'utf8');
  expect(svg).toContain('<svg');
  expect(svg).toContain("font-family:'Space Grotesk Variable'");
  expect(svg).toContain('C1 · 10 A');

  const pngDownload = await grab('Exportar PNG', 'test-results/unifilar.png');
  expect(pngDownload.filename).toBe('cuadrolab-unifilar-vivienda-grado-elevado.png');
  expect(pngDownload.size).toBeGreaterThan(30_000);
  const png = await readFile('test-results/unifilar.png');
  expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  await page.getByRole('tab', { name: 'Memoria' }).click();
  await expect(page.locator('.report-sheet')).toBeVisible();
  const csvDownload = await grab('Exportar CSV', 'test-results/bom.csv');
  expect(csvDownload.filename).toBe('cuadrolab-bom-vivienda-grado-elevado.csv');
  const csv = await readFile('test-results/bom.csv', 'utf8');
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain('Tipo;Designación;Características;Diferencial;Módulos');
  expect(csv).toContain('PIA;C1 · Alumbrado;10 A · curva C · 1,5 mm² · 2P;ID 1;2');
  expect(csv).not.toContain('2PP');
  expect(csv).toContain('Total de módulos;26 / 36');

  const xlsxDownload = await grab('Exportar Excel', 'test-results/bom.xlsx');
  expect(xlsxDownload.filename).toBe('cuadrolab-bom-vivienda-grado-elevado.xlsx');
  expect(xlsxDownload.size).toBeGreaterThan(1500);
  const xlsxBytes = await readFile('test-results/bom.xlsx');
  expect(Array.from(xlsxBytes.subarray(0, 2))).toEqual([0x50, 0x4b]);
  const files = unzipSync(new Uint8Array(xlsxBytes));
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
  expect(sheet).toContain('C1 · Alumbrado');
  expect(sheet).toContain('10 A · curva C · 1,5 mm² · 2P');
  expect(sheet).toContain('Total de módulos');
  expect(sheet).toContain('26 / 36');
  expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="Materiales"');

  // Budget CSV and Excel exports.
  const budgetCsvDownload = await grab('Exportar presupuesto CSV', 'test-results/presupuesto.csv');
  expect(budgetCsvDownload.filename).toBe(
    'cuadrolab-presupuesto-vivienda-grado-elevado.csv',
  );
  const budgetCsv = await readFile('test-results/presupuesto.csv', 'utf8');
  expect(budgetCsv).toContain('Concepto;Cantidad;Unidad;Precio unitario;Importe');
  expect(budgetCsv).toContain('Mano de obra');
  expect(budgetCsv).toContain('Total con IVA');
  const budgetXlsxDownload = await grab(
    'Exportar presupuesto Excel',
    'test-results/presupuesto.xlsx',
  );
  expect(budgetXlsxDownload.filename).toBe(
    'cuadrolab-presupuesto-vivienda-grado-elevado.xlsx',
  );
  expect(budgetXlsxDownload.size).toBeGreaterThan(1500);
  const budgetFiles = unzipSync(new Uint8Array(await readFile('test-results/presupuesto.xlsx')));
  expect(strFromU8(budgetFiles['xl/worksheets/sheet1.xml']!)).toContain('Total con IVA');
  expect(strFromU8(budgetFiles['xl/workbook.xml']!)).toContain('name="Presupuesto"');
});

test('works offline after installing the PWA service worker', async ({ page, context }) => {
  await gotoApp(page);
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifest = await page.evaluate(
    async (href) => (await fetch(href)).json(),
    manifestHref!,
  );
  expect(manifest.short_name).toBe('CuadroLab');
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  expect(manifest.icons).toHaveLength(3);
  expect(manifest.icons.map((icon: { purpose?: string }) => icon.purpose)).toEqual([
    'any',
    'any',
    'maskable',
  ]);

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload({ waitUntil: 'networkidle' });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
  ).toBeVisible();
  await expect(page.locator('.statusbar-offline')).toContainText('Sin conexión · app offline');

  // The offline app remains fully interactive.
  await page.getByRole('tab', { name: 'Cargas' }).click();
  await page.getByLabel('Enchufar una carga típica a C1 · Alumbrado').selectOption('waterHeater');
  await expect(page.locator('.load-alert')).toContainText('Sobrecarga detectada');
  await page.screenshot({ path: 'e2e/screenshots/pwa-offline.png' });

  await context.setOffline(false);
  await expect(page.locator('.statusbar-offline')).toHaveCount(0);
});

test('shows the guided tour on first run and toggles presentation mode', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Bienvenido a CuadroLab' });
  await expect(dialog).toBeVisible();
  await expect(page.getByText('Paso 1 de 4')).toBeVisible();
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByText('Paso 2 de 4')).toBeVisible();
  await page.getByRole('button', { name: 'Saltar tour' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Modo presentación' }).click();
  await expect(page.locator('.app-shell')).toHaveClass(/presentation-mode/);
  await expect(page.locator('.library-panel')).toBeHidden();
  await expect(page.locator('.inspector-panel')).toBeHidden();
  await expect(page.locator('.presentation-banner')).toContainText('Modo presentación');
  await page.screenshot({ path: 'e2e/screenshots/presentation.png' });
  await page.getByRole('button', { name: 'Salir', exact: true }).click();
  await expect(page.locator('.app-shell')).not.toHaveClass(/presentation-mode/);
  await expect(page.locator('.library-panel')).toBeVisible();
  expect(errors).toEqual([]);
});

test('optimizes cables, configures EV profile and prints the delivery report', async ({
  page,
}) => {
  const errors = await gotoApp(page);
  await page.getByRole('button', { name: /^C2 · Tomas de uso general,/ }).click();
  await page.getByLabel('Sección del cable').selectOption('1.5');
  await expect(statusPill(page)).toHaveText('No cumple');
  await page.getByRole('button', { name: 'Usar sección recomendada: 2,5 mm²' }).click();
  await expect(statusPill(page)).toHaveText('Cumple REBT');
  await expect(page.getByText('La sección actual ya es la mínima recomendada (2,5 mm²)')).toBeVisible();

  await page.getByLabel('Método de instalación').selectOption('C');
  await page.getByLabel('Aislamiento').selectOption('XLPE');
  await page.getByLabel(/Circuitos agrupados/).fill('2');
  await page.getByLabel(/Temperatura ambiente/).fill('35');
  await expect(statusPill(page)).toHaveText('Cumple REBT');
  await page.getByRole('button', { name: 'Cerrar ficha del dispositivo' }).click();

  // EV charging profile requires C13, IP55 and a suitable 30 mA RCD.
  await page.getByLabel(/Perfil de emplazamiento/).selectOption('evCharging');
  await expect(statusPill(page)).toHaveText('No cumple');
  await statusPill(page).click();
  await expect(page.getByText(/exige los circuitos C13/)).toBeVisible();
  await expect(page.getByText(/ITC-BT-52\) exige un circuito C13 con diferencial/)).toBeVisible();
  await page.getByRole('button', { name: /Abrir ajustes/ }).first().click();
  await expect(page.getByLabel(/Perfil de emplazamiento/)).toBeVisible();
  await page.getByLabel(/Perfil de emplazamiento/).selectOption('standard');
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  // Document details and budget settings are reflected in the delivery report.
  await page.getByLabel('Cliente / titular').fill('Ana Pérez');
  await page.getByLabel('Cliente / titular').blur();
  await page.getByLabel('Instalador', { exact: true }).fill('Luis Gómez');
  await page.getByLabel('Instalador', { exact: true }).blur();
  await page.getByLabel('Carné / habilitación').fill('MAD-12345');
  await page.getByLabel('Carné / habilitación').blur();
  await page.getByLabel(/Horas de mano de obra/).fill('10');
  await page.getByRole('tab', { name: 'Memoria' }).click();
  await expect(page.locator('.report-cover')).toContainText('Ana Pérez');
  await expect(page.locator('.report-cover')).toContainText('Luis Gómez');
  await expect(page.locator('.report-cover')).toContainText('MAD-12345');
  await expect(page.locator('.report-cover')).toContainText('CL-');
  await expect(page.locator('.report-index')).toContainText('1. Datos de la instalación');
  await expect(page.locator('.report-index')).toContainText('6. Presupuesto orientativo');
  await expect(page.locator('.report-signatures')).toContainText('Ana Pérez');
  await expect(page.locator('.report-budget-summary')).toContainText('Total con IVA');
  await page.screenshot({ path: 'e2e/screenshots/report-cover.png' });

  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: 'test-results/cuadrolab-memoria.pdf', format: 'A4', printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  const pdf = await readFile('test-results/cuadrolab-memoria.pdf');
  expect(pdf.byteLength).toBeGreaterThan(25_000);
  expect(pdfPageCount(pdf)).toBeGreaterThanOrEqual(3);
  expect(errors).toEqual([]);
});

test('models battery storage, extra MPPT groups and exports the solar diagram', async ({
  page,
}) => {
  await gotoApp(page);
  await page.getByRole('button', { name: 'Plantillas' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vivienda · Grado elevado \+ Solar/ })
    .click();
  await page.getByRole('tab', { name: 'Solar' }).click();
  await expect(page.getByText('10 de 10 comprobaciones solares superadas')).toBeVisible();

  await page.getByLabel('Almacenamiento con baterías').check();
  await expect(page.getByText('Batería y comparativa')).toBeVisible();
  await expect(page.getByText('11 de 11 comprobaciones solares superadas')).toBeVisible();
  await expect(page.locator('.solar-flow')).toContainText('Batería');

  await page.getByLabel(/Zona \(rendimiento orientativo\)/).selectOption('seville');
  await page.getByRole('button', { name: 'Inclinación óptima: 27°' }).click();
  await expect(page.getByLabel(/^Inclinación/)).toHaveValue('27');

  await page.getByRole('button', { name: 'Añadir string / MPPT' }).click();
  await expect(page.locator('.solar-group')).toHaveCount(1);
  await expect(page.locator('.solar-metrics')).toContainText('12 módulos FV');
  await expect(page.locator('.solar-status-pill')).toHaveText('Diseño solar con avisos');
  await page.screenshot({ path: 'e2e/screenshots/solar-advanced.png' });

  const grab = async (buttonName: string, destination: string) => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: buttonName }).click(),
    ]);
    await download.saveAs(destination);
    return { size: (await stat(destination)).size, filename: download.suggestedFilename() };
  };
  const solarSvg = await grab('Exportar esquema solar SVG', 'test-results/solar.svg');
  expect(solarSvg.filename).toBe('cuadrolab-solar-vivienda-grado-elevado-solar.svg');
  expect(solarSvg.size).toBeGreaterThan(15_000);
  const solarSvgText = await readFile('test-results/solar.svg', 'utf8');
  expect(solarSvgText).toContain('<svg');
  expect(solarSvgText).toContain('Generador FV');
  const solarPng = await grab('Exportar esquema solar PNG', 'test-results/solar.png');
  expect(solarPng.filename).toBe('cuadrolab-solar-vivienda-grado-elevado-solar.png');
  expect(solarPng.size).toBeGreaterThan(20_000);
  expect(Array.from((await readFile('test-results/solar.png')).subarray(0, 4))).toEqual([
    0x89, 0x50, 0x4e, 0x47,
  ]);

  await page.getByRole('tab', { name: 'Unifilar' }).click();
  await expect(page.locator('.unifilar-solar')).toContainText('Generador FV');
  await expect(page.locator('.unifilar-solar')).toContainText('Batería');
  await page.screenshot({ path: 'e2e/screenshots/unifilar-solar.png' });
});

test('stores versions, compares changes and restores a full backup', async ({ page }) => {
  await gotoApp(page);
  await page.getByRole('tab', { name: 'Versiones' }).click();
  await page.getByLabel('Nombre de la versión').fill('Base');
  await page.getByRole('button', { name: 'Guardar versión' }).click();
  await expect(page.getByText('Versión guardada.')).toBeVisible();
  await expect(page.locator('.versions-item')).toHaveCount(1);

  await page.getByRole('tab', { name: 'Prototipo' }).click();
  await page.getByRole('button', { name: /^C1 · Alumbrado,/ }).click();
  await page.getByLabel(/Potencia de cálculo/).fill('20000');
  await expect(statusPill(page)).toHaveText('No cumple');

  await page.getByRole('tab', { name: 'Versiones' }).click();
  const compareB = page.getByLabel('Estado B');
  const optionValue = await compareB
    .locator('option', { hasText: 'Base ·' })
    .getAttribute('value');
  if (!optionValue) throw new Error('missing snapshot option');
  await compareB.selectOption(optionValue);
  await expect(page.locator('.versions-diff').first()).toContainText('No conforme → Conforme');
  await expect(page.getByText(/Diferencia de presupuesto/)).toBeVisible();
  await page.screenshot({ path: 'e2e/screenshots/versions.png' });
  await page.locator('.versions-item').getByRole('button', { name: 'Restaurar' }).first().click();
  await expect(statusPill(page)).toHaveText('Cumple REBT');

  await page.getByRole('button', { name: 'Cambiar de proyecto' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Exportar copia completa' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^cuadrolab-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await download.saveAs('test-results/cuadrolab-backup.json');
  expect((await stat('test-results/cuadrolab-backup.json')).size).toBeGreaterThan(500);

  // Switch to another template, then restore the backup (including the saved version).
  await page.getByRole('button', { name: 'Plantillas' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vivienda · Grado básico/ })
    .click();
  await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Vivienda · Grado básico',
  );
  await page.getByRole('button', { name: 'Cambiar de proyecto' }).click();
  await page.locator('input[type="file"]').nth(1).setInputFiles('test-results/cuadrolab-backup.json');
  await expect(page.getByText('Copia restaurada correctamente.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toContainText(
    'Vivienda · Grado elevado',
  );
  await expect(page.getByRole('button', { name: /^C\d+ · / })).toHaveCount(9);
  await page.getByRole('tab', { name: 'Versiones' }).click();
  await expect(page.locator('.versions-item strong')).toHaveText('Base');
});

test('has no serious accessibility violations in the main views', async ({ page }) => {
  await gotoApp(page);
  for (const view of ['Prototipo', 'Solar', 'Memoria', 'Versiones'] as const) {
    if (view !== 'Prototipo') await page.getByRole('tab', { name: view }).click();
    if (view === 'Solar') {
      await page.getByRole('button', { name: 'Activar instalación solar' }).click();
      await expect(page.locator('.solar-layout')).toBeVisible();
    }
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const serious = results.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    );
    expect(
      serious,
      `${view}: ${serious.map((violation) => `${violation.id} (${violation.nodes.length})`).join(', ')}`,
    ).toEqual([]);
  }
});

test('keeps the production bundle within the performance budget', async () => {
  const files = await readdir('dist/assets');
  let jsGzip = 0;
  let cssGzip = 0;
  for (const file of files) {
    const content = await readFile(`dist/assets/${file}`);
    if (file.endsWith('.js')) jsGzip += gzipSync(content).byteLength;
    if (file.endsWith('.css')) cssGzip += gzipSync(content).byteLength;
  }
  expect(jsGzip).toBeGreaterThan(80_000);
  expect(jsGzip).toBeLessThan(400_000);
  expect(cssGzip).toBeGreaterThan(10_000);
  expect(cssGzip).toBeLessThan(80_000);
});

test('matches visual baselines for the prototype and solar views', async ({ page }) => {
  await gotoApp(page);
  await expect(page).toHaveScreenshot('prototype.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
    mask: [page.locator('.toasts')],
  });
  await page.getByRole('button', { name: 'Plantillas' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vivienda · Grado elevado \+ Solar/ })
    .click();
  await page.getByRole('tab', { name: 'Solar' }).click();
  await expect(page.locator('.solar-layout')).toBeVisible();
  await expect(page).toHaveScreenshot('solar.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
    mask: [page.locator('.toasts')],
  });
});

test.describe('mobile viewport', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('has no horizontal page overflow and stays usable', async ({ page }) => {
    await gotoApp(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.screenshot({ path: 'e2e/screenshots/mobile-design.png', fullPage: false });
    await expect(page.getByRole('button', { name: 'Cambiar de proyecto' })).toBeVisible();
    await page.getByRole('tab', { name: 'Memoria' }).click();
    await expect(page.getByRole('heading', { name: /Memoria técnica/ })).toBeVisible();
    const reportOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(reportOverflow).toBeLessThanOrEqual(0);

    await page.getByRole('tab', { name: 'Cargas' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Simulador de cargas' }),
    ).toBeVisible();
    const loadsOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(loadsOverflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: 'e2e/screenshots/mobile-loads.png', fullPage: false });
  });
});
