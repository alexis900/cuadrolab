import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from './App';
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
    // 22 of 25 checks still pass: overload, voltage drop and IGA rating fail.
    expect(screen.getByText('88%')).toBeInTheDocument();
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
    // Four template cards plus the modal close button.
    expect(within(dialog).getAllByRole('button')).toHaveLength(5);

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
    expect(screen.getByText(/25 de 25 comprobaciones superadas/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Relación de materiales/ })).toBeInTheDocument();
  });
});
