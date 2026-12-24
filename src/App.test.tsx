import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
import { encodeProjectLink } from './domain/deepLink';
import { createProjectFromTemplate } from './domain/templates';
import { I18nProvider } from './i18n';

function renderApp(locale: 'es' | 'en' = 'es') {
  localStorage.setItem('cuadrolab.locale', locale);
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
    // 28 of 31 checks still pass: overload, voltage drop and IGA rating fail.
    expect(screen.getByText('90%')).toBeInTheDocument();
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
      await screen.findByRole('heading', { name: 'C13 · Circuito adicional' }),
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
    expect(screen.getByText('2,7 kWp')).toBeInTheDocument();
    expect(screen.getByText('3715 kWh')).toBeInTheDocument();
    expect(screen.getByText('10 de 10 comprobaciones solares superadas')).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Perfil horario de generación solar y consumo' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Generador FV').length).toBeGreaterThan(0);
    expect(screen.getByText('Seccionador + DPS DC')).toBeInTheDocument();
    expect(screen.getByText('Protección AC + anti-islanding')).toBeInTheDocument();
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

    // Missing DC protections also fail; undo restores the previous value.
    fireEvent.click(screen.getByLabelText('Seccionador y DPS DC'));
    expect(await screen.findByText(/Faltan protecciones DC/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Seccionador y DPS DC')).toBeChecked(),
    );
    expect(screen.queryByText(/Faltan protecciones DC/)).toBeNull();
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
    expect(screen.getByText(/31 de 31 comprobaciones superadas/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Relación de materiales/ })).toBeInTheDocument();
  });
});
