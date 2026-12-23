import { stat, readFile } from 'node:fs/promises';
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
  return errors;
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
  await expect(page.getByText('88%')).toBeVisible();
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
  await expect(dialog.getByRole('button')).toHaveCount(5);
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
  await expect(page.getByText(/19 de 19 comprobaciones superadas/)).toBeVisible();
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

  const fileInput = page.locator('input[type="file"]');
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
