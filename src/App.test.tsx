import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { encodeProjectLink } from './domain/deepLink';
import {
  WORKSPACE_VERSION,
  serializeWorkspaceBackup,
} from './domain/serialization';
import { createProjectFromTemplate } from './domain/templates';
import { I18nProvider } from './i18n';

function renderApp(locale: 'es' | 'en' = 'es', options: { tour?: boolean } = {}) {
  localStorage.setItem('cuadrolab.locale', locale);
  if (!options.tour) localStorage.setItem('cuadrolab.tour.v1', 'seen');
  return {
    user: userEvent.setup(),
    ...render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    ),
  };
}

const headerStatus = () => screen.getByRole('button', { name: 'Ver comprobaciones REBT' });

beforeEach(() => {
  localStorage.clear();
});

describe('CuadroLab application', () => {
  it('loads the elevated dwelling template in Spanish', async () => {
    renderApp();
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Cuadro general de mando y protección',
      }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('es');
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Vivienda · Grado elevado',
    );
    expect(headerStatus()).toHaveTextContent('Cumple REBT');
    expect(screen.getByRole('button', { name: /^C1 · Alumbrado,/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^C11 · Automatización,/ })).toBeInTheDocument();
    expect(screen.getByText('9200 W')).toBeInTheDocument();
    expect(screen.getByText('10 módulos libres')).toBeInTheDocument();
    expect(screen.getByText('26/36 M')).toBeInTheDocument();
  });

  it('switches language live without reload and persists the locale', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('button', { name: 'EN' }));

    expect(
      screen.getByRole('heading', { level: 1, name: 'General control and protection panel' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('cuadrolab.locale')).toBe('en');
    expect(screen.getByRole('button', { name: 'Switch project' })).toHaveTextContent(
      'Dwelling · Elevated grade',
    );
    expect(screen.getByRole('button', { name: /^C1 · Lighting,/ })).toBeInTheDocument();
    expect(screen.getByText('10 free modules')).toBeInTheDocument();
    expect(document.title).toBe('Dwelling · Elevated grade · CuadroLab');

    await user.click(screen.getByRole('button', { name: 'ES' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('es');
  });

  it('switches to Portuguese live and persists the locale', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    await user.click(screen.getByRole('button', { name: 'PT' }));
    expect(document.documentElement.lang).toBe('pt');
    expect(localStorage.getItem('cuadrolab.locale')).toBe('pt');
    expect(
      screen.queryByRole('heading', { level: 1, name: /Cuadro general/ }),
    ).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('updates live calculations, reports REBT non-compliance and allows fixing it', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('button', { name: /^C1 · Alumbrado,/ }));
    expect(screen.getByRole('heading', { name: 'C1 · Alumbrado' })).toBeInTheDocument();

    const power = screen.getByLabelText(/Potencia de cálculo/);
    fireEvent.change(power, { target: { value: '20000' } });

    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));

    await user.click(headerStatus());
    expect(screen.getByText('No cumple el REBT')).toBeInTheDocument();
    // 32 of 35 checks still pass: overload, voltage drop and IGA rating fail.
    expect(screen.getByText('91%')).toBeInTheDocument();
    expect(
      screen.getByText(/La intensidad de cálculo supera el calibre del PIA en C1/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Caída de tensión excesiva en C1/)).toBeInTheDocument();
    expect(screen.getByText(/IGA de 40 A insuficiente/)).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Abrir C1 · Alumbrado/ })[0]!);
    expect(screen.getByRole('heading', { name: 'C1 · Alumbrado' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Potencia de cálculo/), { target: { value: '400' } });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('Cumple REBT'));
  });

  it('adds a device from the library and deletes it from the inspector', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(9);

    await user.click(
      screen.getByRole('button', { name: 'Añadir Pequeño interruptor automático al cuadro' }),
    );

    expect(
      screen.getByRole('heading', { name: 'C12 · Auxiliares adicionales' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(10);
    // 10,200 W of load include a 10-th circuit; the 40 A IGA no longer covers the demand.
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));

    await user.click(screen.getByRole('button', { name: 'Eliminar dispositivo' }));
    expect(screen.queryByRole('heading', { name: 'C12 · Auxiliares adicionales' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(9);
    await waitFor(() => expect(headerStatus()).toHaveTextContent('Cumple REBT'));
  });

  it('supports keyboard deletion and detects the resulting missing basic circuit', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    const c1 = screen.getByRole('button', { name: /^C1 · Alumbrado,/ });
    c1.focus();
    await user.keyboard('{Delete}');

    expect(screen.queryByRole('button', { name: /^C1 · Alumbrado,/ })).toBeNull();
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));

    await user.click(headerStatus());
    expect(screen.getByText('Faltan circuitos básicos de vivienda: C1.')).toBeInTheDocument();
  });

  it('simulates switching operations and overload trips', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    await user.click(screen.getByRole('tab', { name: 'Simulación' }));

    expect(screen.getByRole('button', { name: /^Maniobrar IGA/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Maniobrar IGA/ }));
    expect(screen.getAllByText('SIN TENSIÓN').length).toBeGreaterThan(0);
    expect(screen.getByText('IGA abierto: instalación sin tensión.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restablecer simulación' }));
    expect(screen.getAllByText('EN TENSIÓN').length).toBeGreaterThan(0);
    expect(screen.getByText('Sin disparos por sobrecarga.')).toBeInTheDocument();

    const slider = screen.getByLabelText('Factor de carga');
    fireEvent.change(slider, { target: { value: '150' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Protecciones disparadas');
    expect(screen.getAllByText('IGA disparado por sobrecarga.').length).toBeGreaterThan(0);
    expect(screen.getByText(/disparado: 60 A > 40 A/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restablecer simulación' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Sin disparos por sobrecarga.')).toBeInTheDocument();
  });

  it('creates a new project from a template and keeps the previous one', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('button', { name: 'Plantillas' }));
    const dialog = screen.getByRole('dialog', { name: 'Elige una plantilla' });
    // Five template cards plus the modal close button.
    expect(within(dialog).getAllByRole('button')).toHaveLength(6);

    await user.click(within(dialog).getByRole('button', { name: /Vivienda · Grado básico/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Vivienda · Grado básico',
    );
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(5);
    expect(screen.getByText('5750 W')).toBeInTheDocument();
    expect(headerStatus()).toHaveTextContent('Cumple REBT');

    // The project menu keeps both projects.
    await user.click(screen.getByRole('button', { name: 'Cambiar de proyecto' }));
    const menu = screen.getByRole('menu', { name: 'Proyectos' });
    expect(within(menu).getByRole('menuitemradio', { name: /Vivienda · Grado elevado/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitemradio', { name: /Vivienda · Grado básico/ })).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitemradio', { name: /Vivienda · Grado elevado/ }));
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Vivienda · Grado elevado',
    );
  });

  it('simulates loads and lets a water heater overload the lighting circuit', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('tab', { name: 'Cargas' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Simulador de cargas' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Carga admisible')).toBeInTheDocument();
    expect(screen.getByText('9 de 9 circuitos con carga')).toBeInTheDocument();
    expect(screen.getByText('9200 W')).toBeInTheDocument();

    // "Plug" a 2,000 W water heater into C1 (lighting, 10 A PIA, 400 W design).
    fireEvent.change(screen.getByLabelText('Enchufar una carga típica a C1 · Alumbrado'), {
      target: { value: 'waterHeater' },
    });

    expect(await screen.findByText('Sobrecarga detectada')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'La demanda simulada (48,7 A) supera el IGA de 40 A.',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('PIAs por encima de su calibre: C1.');
    expect(screen.getByText('2400 W')).toBeInTheDocument();
    expect(screen.getByText('10,43 A')).toBeInTheDocument();
    expect(screen.getByText('104 %')).toBeInTheDocument();
    expect(screen.getAllByText('Sobrecarga').length).toBeGreaterThan(0);

    // Unplugging C1 resolves the overload: 38.3 A remain below the 40 A IGA.
    fireEvent.click(screen.getByRole('switch', { name: 'Conectar o desconectar C1 · Alumbrado' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('Carga admisible')).toBeInTheDocument();
    expect(screen.getByText('8 de 9 circuitos con carga')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Punta 125 %' }));
    expect(await screen.findByText('Sobrecarga detectada')).toBeInTheDocument();
    expect(screen.getByText('Sobrecarga')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Apagar todo' }));
    expect(screen.getByText('0 de 9 circuitos con carga')).toBeInTheDocument();
    expect(screen.getByText('Carga admisible')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Nominal 100 %' }));
    expect(screen.getByText('9 de 9 circuitos con carga')).toBeInTheDocument();
    expect(screen.getByText('9200 W')).toBeInTheDocument();
  });

  it('undoes, redoes, copies and pastes devices with toolbar and keyboard shortcuts', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Rehacer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pegar dispositivo' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /^C1 · Alumbrado,/ }));
    await user.click(screen.getByRole('button', { name: 'Copiar dispositivo' }));
    expect(screen.getByText('Dispositivo copiado. Pulsa Pegar o Ctrl+V.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pegar dispositivo' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Pegar dispositivo' }));
    expect(
      await screen.findByRole('heading', { name: 'C12 · Auxiliares adicionales' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(10);

    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(9),
    );
    expect(screen.queryByRole('heading', { name: 'C12 · Auxiliares adicionales' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rehacer' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Rehacer' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(10),
    );

    // Keyboard copy/paste of another circuit, then keyboard undo/redo.
    await user.click(screen.getByRole('button', { name: /^C2 · Tomas de uso general,/ }));
    await user.keyboard('{Control>}c{/Control}');
    await user.keyboard('{Control>}v{/Control}');
    expect(
      await screen.findByRole('heading', { name: 'C13 · Recarga de vehículo eléctrico' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(11);

    await user.keyboard('{Control>}z{/Control}');
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(10),
    );
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(11),
    );
    // Editing shortcuts must not hijack typing in form fields.
    await user.click(screen.getByRole('button', { name: /^C13 · / }));
    const nameInput = await screen.findByLabelText(/Nombre del circuito/);
    await user.clear(nameInput);
    await user.type(nameInput, 'Cocina');
    expect(nameInput).toHaveValue('Cocina');
    expect(
      screen.getByRole('button', { name: 'Cambiar de proyecto' }),
    ).toHaveTextContent('Vivienda · Grado elevado');
  });

  it('zooms the board with the zoom controls', async () => {
    const { user, container } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    const zoomValue = () => container.querySelector('.zoom-value')?.textContent;
    expect(zoomValue()).toBe('100 %');
    expect(screen.getByRole('button', { name: 'Restablecer zoom al 100 %' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Acercar' }));
    await user.click(screen.getByRole('button', { name: 'Acercar' }));
    expect(zoomValue()).toBe('120 %');
    expect(screen.getByRole('button', { name: 'Restablecer zoom al 100 %' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Alejar' }));
    expect(zoomValue()).toBe('110 %');

    await user.click(screen.getByRole('button', { name: 'Restablecer zoom al 100 %' }));
    expect(zoomValue()).toBe('100 %');
    expect(screen.getByRole('button', { name: 'Restablecer zoom al 100 %' })).toBeDisabled();
  });

  it('renders printable labels and switches the QR target between project and report', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('tab', { name: 'Etiquetas' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Etiquetas del cuadro' }),
    ).toBeInTheDocument();
    const qrImages = document.querySelectorAll<HTMLImageElement>('.label-qr img');
    expect(qrImages).toHaveLength(13);
    const firstLink = qrImages[0]!.getAttribute('data-qr-link') ?? '';
    expect(firstLink.startsWith(`${window.location.origin}/#project=`)).toBe(true);
    expect(firstLink.length).toBeLessThan(700);
    expect(qrImages[0]!.getAttribute('data-qr-target')).toBe('project');
    expect(qrImages[0]!.src.startsWith('data:image/svg+xml')).toBe(true);
    expect(screen.getByRole('heading', { name: 'C1 · Alumbrado' })).toBeInTheDocument();
    expect(screen.getAllByText('10 A · curva C · 1,5 mm² · 2P').length).toBeGreaterThan(0);

    const targetGroup = screen.getByRole('group', { name: 'Destino del código QR' });
    await user.click(within(targetGroup).getByRole('button', { name: 'Memoria' }));
    await waitFor(() => {
      const updated = document.querySelector<HTMLImageElement>('.label-qr img');
      expect(updated?.getAttribute('data-qr-target')).toBe('report');
      expect(updated?.getAttribute('data-qr-link')).toContain('/#report=');
    });
    expect(screen.getAllByText('Abrir memoria')).toHaveLength(13);
    expect(screen.getByRole('button', { name: 'Imprimir etiquetas' })).toBeInTheDocument();
  });

  it('imports a project from a QR deep link and opens the report or the prototype', async () => {
    const source = createProjectFromTemplate('basic', new Date('2026-05-01T09:00:00.000Z'));
    source.name = 'Cuadro importado';
    delete source.nameKey;
    const reportLink = encodeProjectLink(source, 'report', 'http://localhost/');
    window.location.hash = reportLink.slice(reportLink.indexOf('#'));
    renderApp();

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Memoria técnica del cuadro eléctrico',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Proyecto abierto desde el enlace del QR.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Cuadro importado',
    );
    expect(window.location.hash).toBe('');
    expect(screen.getByText(/Cuadro importado · Generado el/)).toBeInTheDocument();
  });

  it('rejects a corrupted QR deep link and cleans the URL', async () => {
    window.location.hash = '#project=broken';
    renderApp();
    expect(await screen.findByText('El enlace del QR no es válido.')).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Cuadro general de mando y protección' }),
    ).toBeInTheDocument();
  });

  it('activates, checks and configures the solar self-consumption section', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('tab', { name: 'Solar' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Instalación solar fotovoltaica' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Instalación solar desactivada')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Activar instalación solar' }));
    expect(await screen.findByText('Diseño solar conforme')).toBeInTheDocument();
    expect(screen.getAllByText('2,7 kWp').length).toBeGreaterThan(0);
    expect(screen.getByText('3715 kWh')).toBeInTheDocument();
    expect(screen.getByText('10 de 10 comprobaciones solares superadas')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Perfil horario de generación solar y consumo' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Generador FV').length).toBeGreaterThan(0);
    expect(screen.getByText('Seccionador 32 A + DPS 40 kA')).toBeInTheDocument();
    expect(screen.getByText('Protección AC 20 A + anti-islanding')).toBeInTheDocument();
    expect(screen.getByText('Cableado DC / AC y fusible')).toBeInTheDocument();
    expect(screen.getByText(/14,3 A de diseño ≤ 54 A admisibles/)).toBeInTheDocument();
    expect(screen.getByText(/Salida del inversor: 13 A/)).toBeInTheDocument();
    expect(screen.getByText(/15 A · rango 14,3–27,4 A/)).toBeInTheDocument();

    // A long AC run exceeds the 1.5 % drop limit of the inverter cable.
    const acLength = screen.getByLabelText(/Longitud AC/);
    fireEvent.change(acLength, { target: { value: '50' } });
    expect(
      await screen.findByText(/Cable AC de 4 mm² y 50 m insuficiente/),
    ).toBeInTheDocument();
    expect(screen.getByText('Revisar diseño solar')).toBeInTheDocument();
    fireEvent.change(acLength, { target: { value: '15' } });
    await waitFor(() => expect(screen.getByText('Diseño solar conforme')).toBeInTheDocument());

    // String with 22 panels exceeds the 1,000 V inverter limit at cold temperature.
    const panelsPerString = screen.getByLabelText('Paneles en serie');
    fireEvent.change(panelsPerString, { target: { value: '22' } });
    await waitFor(() => expect(screen.getByText('Revisar diseño solar')).toBeInTheDocument());
    expect(
      screen.getByText(/supera los 1000 V máximos del inversor/),
    ).toBeInTheDocument();
    expect(screen.getByText('7 de 10 comprobaciones solares superadas')).toBeInTheDocument();

    // An undersized DC isolator also fails; undo restores the previous value.
    const isolator = screen.getByLabelText(/Seccionador DC \(intensidad\)/);
    fireEvent.change(isolator, { target: { value: '0' } });
    expect(await screen.findByText(/Protecciones DC insuficientes/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() =>
      expect(screen.getByLabelText(/Seccionador DC \(intensidad\)/)).toHaveValue(32),
    );
    expect(screen.queryByText(/Protecciones DC insuficientes/)).toBeNull();
  });

  it('updates short-circuit, earthing and protection settings live', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    const ikInput = screen.getByLabelText(/Ik presunta en el origen/);
    fireEvent.change(ikInput, { target: { value: '10' } });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));

    await user.click(headerStatus());
    expect(
      screen.getByText(/Poder de corte de 6 kA inferior a la Ik presunta de 10 kA/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Poder de corte insuficiente en C1/)).toBeInTheDocument();
    expect(screen.getByText('Puesta a tierra')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Propiedades' }));
    fireEvent.change(screen.getByLabelText(/Conductor de protección principal/), {
      target: { value: '2.5' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));
    await user.click(headerStatus());
    expect(
      screen.getByText(/Conductor de protección de 2,5 mm² insuficiente/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Propiedades' }));
    fireEvent.change(screen.getByLabelText(/Conductor de protección principal/), {
      target: { value: '10' },
    });
    fireEvent.change(screen.getByLabelText(/Ik presunta en el origen/), {
      target: { value: '4.5' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('Cumple REBT'));

    // TN-S keeps the checks green even with a high electrode resistance.
    fireEvent.change(screen.getByLabelText(/Esquema de puesta a tierra/), {
      target: { value: 'TN-S' },
    });
    expect(screen.queryByLabelText(/Resistividad del terreno/)).toBeNull();
    expect(headerStatus()).toHaveTextContent('Cumple REBT');
    await user.click(headerStatus());
    expect(screen.getAllByText(/Esquema TN-S/).length).toBe(2);
  });

  it('renders the single-line diagram and the report', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('tab', { name: 'Unifilar' }));
    expect(screen.getByRole('img', { name: /Esquema unifilar del cuadro/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Esquema unifilar' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Memoria' }));
    expect(
      screen.getByRole('heading', { name: 'Memoria técnica del cuadro eléctrico' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Imprimir / PDF' })).toBeInTheDocument();
    expect(screen.getByText(/35 de 35 comprobaciones superadas/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Relación de materiales/ })).toBeInTheDocument();
    expect(screen.getByText('Índice')).toBeInTheDocument();
    expect(screen.getAllByText('6. Presupuesto orientativo').length).toBeGreaterThan(0);
    expect(screen.getByText('Total con IVA')).toBeInTheDocument();
    expect(screen.getByText('Firmas y conformidad')).toBeInTheDocument();
    expect(screen.getAllByText(/CL-\d{8}-/).length).toBeGreaterThan(0);
  });

  it('shows the guided tour on first run and toggles presentation mode', async () => {
    const { user } = renderApp('es', { tour: true });
    expect(
      await screen.findByRole('dialog', { name: 'Bienvenido a CuadroLab' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Paso 1 de 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Paso 2 de 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByText('Paso 4 de 4')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Empezar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem('cuadrolab.tour.v1')).toBe('seen');

    await user.click(screen.getByRole('button', { name: 'Modo presentación' }));
    expect(document.querySelector('.app-shell')).toHaveClass('presentation-mode');
    expect(screen.getByText('Modo presentación')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salir de presentación' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salir' }));
    expect(document.querySelector('.app-shell')).not.toHaveClass('presentation-mode');
  });

  it('optimizes the cable section and opens project settings from a check', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('button', { name: /^C2 · Tomas de uso general,/ }));
    fireEvent.change(screen.getByLabelText(/Sección del cable/), {
      target: { value: '1.5' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));
    const optimize = await screen.findByRole('button', {
      name: 'Usar sección recomendada: 2,5 mm²',
    });
    await user.click(optimize);
    await waitFor(() => expect(headerStatus()).toHaveTextContent('Cumple REBT'));
    expect(screen.getByLabelText(/Sección del cable/)).toHaveValue('2.5');
    expect(
      screen.getByText('La sección actual ya es la mínima recomendada (2,5 mm²)'),
    ).toBeInTheDocument();

    // New cable/protection controls are editable on the circuit.
    expect(screen.getByLabelText('Método de instalación')).toBeInTheDocument();
    expect(screen.getByLabelText('Aislamiento')).toBeInTheDocument();
    expect(screen.getByLabelText(/Temperatura ambiente/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Método de instalación'), {
      target: { value: 'C' },
    });
    fireEvent.change(screen.getByLabelText('Aislamiento'), {
      target: { value: 'XLPE' },
    });
    expect(headerStatus()).toHaveTextContent('Cumple REBT');

    // Location profile EV charging fails until C13/IP55/RCD are provided.
    await user.click(screen.getByRole('button', { name: 'Cerrar ficha del dispositivo' }));
    fireEvent.change(screen.getByLabelText(/Perfil de emplazamiento/), {
      target: { value: 'evCharging' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));
    await user.click(headerStatus());
    expect(screen.getByText(/El perfil Recarga de vehículo eléctrico \(ITC-BT-52\) exige los circuitos C13/)).toBeInTheDocument();
    expect(screen.getByText(/ITC-BT-52\) exige un circuito C13 con diferencial/)).toBeInTheDocument();

    // Project-level checks offer a shortcut to the matching settings section.
    const settingsButtons = screen.getAllByRole('button', { name: /Abrir ajustes/ });
    expect(settingsButtons.length).toBeGreaterThan(0);
    await user.click(screen.getByRole('tab', { name: 'Propiedades' }));
    fireEvent.change(screen.getByLabelText(/Perfil de emplazamiento/), {
      target: { value: 'standard' },
    });
    fireEvent.change(screen.getByLabelText(/Ik presunta en el origen/), {
      target: { value: '10' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));
    await user.click(headerStatus());
    await user.click(screen.getAllByRole('button', { name: /Abrir ajustes/ })[0]!);
    expect(screen.getByText('Cortocircuito y puesta a tierra')).toBeInTheDocument();
    expect(screen.getByLabelText(/Ik presunta en el origen/)).toBeInTheDocument();
  });

  it('saves, compares and restores named project versions', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });

    await user.click(screen.getByRole('tab', { name: 'Versiones' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Versiones y comparativa' }),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Nombre de la versión'), 'Base conforme');
    await user.click(screen.getByRole('button', { name: 'Guardar versión' }));
    expect(await screen.findByText('Versión guardada.')).toBeInTheDocument();
    expect(screen.getByText('Base conforme')).toBeInTheDocument();

    // Break REBT compliance, then compare against the saved version.
    await user.click(screen.getByRole('tab', { name: 'Prototipo' }));
    await user.click(screen.getByRole('button', { name: /^C1 · Alumbrado,/ }));
    fireEvent.change(screen.getByLabelText(/Potencia de cálculo/), {
      target: { value: '20000' },
    });
    await waitFor(() => expect(headerStatus()).toHaveTextContent('No cumple'));

    await user.click(screen.getByRole('tab', { name: 'Versiones' }));
    const compareB = screen.getByLabelText('Estado B');
    const snapshotOption = within(compareB).getByRole('option', { name: /Base conforme ·/ });
    await user.selectOptions(compareB, snapshotOption);
    expect(screen.getAllByText(/Intensidad de cálculo ≤ PIA/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/No conforme → Conforme/).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText(/Diferencia de presupuesto/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restaurar' }));
    expect(await screen.findByText('Versión restaurada.')).toBeInTheDocument();
    expect(headerStatus()).toHaveTextContent('Cumple REBT');
  });

  it('restores a full workspace backup from a file', async () => {
    const { user, container } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    const basic = createProjectFromTemplate('basic', new Date('2026-06-01T09:00:00.000Z'));
    const backup = serializeWorkspaceBackup({
      version: WORKSPACE_VERSION,
      projects: [basic],
      activeProjectId: basic.id,
    });
    const fileInputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    expect(fileInputs.length).toBeGreaterThanOrEqual(2);
    const file = new File([backup], 'cuadrolab-backup.json', { type: 'application/json' });
    await user.upload(fileInputs[1]!, file);
    expect(await screen.findByText('Copia restaurada correctamente.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Vivienda · Grado básico',
    );
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(5);
  });

  it('falls back to the automatic backup when the main workspace is corrupted', async () => {
    const backupProject = createProjectFromTemplate('basic', new Date('2026-06-01T09:00:00.000Z'));
    backupProject.name = 'Copia automática';
    delete backupProject.nameKey;
    const backup = JSON.stringify({
      version: WORKSPACE_VERSION,
      projects: [backupProject],
      activeProjectId: backupProject.id,
    });
    localStorage.setItem('cuadrolab.workspace.v1', '{corrupted');
    localStorage.setItem('cuadrolab.backup.v1', backup);
    renderApp();
    expect(await screen.findByRole('heading', { level: 1, name: /Cuadro general/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cambiar de proyecto' })).toHaveTextContent(
      'Copia automática',
    );
    expect(screen.getAllByRole('button', { name: /^C\d+ · / })).toHaveLength(5);
  });

  it('warns when the browser storage rejects the save (quota or blocked)', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const spy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key.startsWith('cuadrolab.workspace') || key.startsWith('cuadrolab.backup')) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        originalSetItem.call(this, key, value);
      });
    try {
      renderApp();
      expect(
        await screen.findByText('No se pudo guardar: almacenamiento lleno o bloqueado.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No se pudo guardar: almacenamiento lleno o bloqueado.',
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('configures battery storage, extra MPPT groups and optimal tilt', async () => {
    const { user } = renderApp();
    await screen.findByRole('heading', { level: 1, name: /Cuadro general/ });
    await user.click(screen.getByRole('button', { name: 'Plantillas' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /Vivienda · Grado elevado \+ Solar/,
      }),
    );
    await user.click(screen.getByRole('tab', { name: 'Solar' }));
    await screen.findByRole('heading', { level: 1, name: 'Instalación solar fotovoltaica' });

    // Battery storage adds a comparison card and an 11th solar check.
    fireEvent.click(screen.getByLabelText('Almacenamiento con baterías'));
    expect(await screen.findByText('Batería y comparativa')).toBeInTheDocument();
    expect(screen.getByText('Sin batería')).toBeInTheDocument();
    expect(screen.getByText('Con batería')).toBeInTheDocument();
    expect(screen.getByText('11 de 11 comprobaciones solares superadas')).toBeInTheDocument();
    expect(screen.getByText('Batería', { selector: '.solar-flow-node strong' })).toBeInTheDocument();

    // Optimal tilt per zone.
    fireEvent.change(screen.getByLabelText(/Zona \(rendimiento orientativo\)/), {
      target: { value: 'seville' },
    });
    await user.click(screen.getByRole('button', { name: 'Inclinación óptima: 27°' }));
    expect(screen.getByLabelText(/^Inclinación/)).toHaveValue(27);

    // Additional string/MPPT group with its own orientation and shading.
    await user.click(screen.getByRole('button', { name: 'Añadir string / MPPT' }));
    expect(screen.getByText('Grupo 2')).toBeInTheDocument();
    expect(screen.getAllByText(/5,4 kWp/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('12 módulos FV').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Orientación').length).toBeGreaterThanOrEqual(2);

    // Exportable SVG diagram with the battery node.
    expect(screen.getByRole('img', { name: /Esquema del sistema/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar esquema solar SVG' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar esquema solar PNG' })).toBeInTheDocument();

    // The single-line diagram includes the solar branch.
    await user.click(screen.getByRole('tab', { name: 'Unifilar' }));
    expect(document.querySelector('.unifilar-solar')).not.toBeNull();
    expect(document.querySelector('.unifilar-solar')?.textContent).toContain('Generador FV');
  });
});
