import { useEffect, useMemo, useState } from 'react';
import { analyzeProject } from './domain/compliance';
import { parseProjectFile, serializeProject } from './domain/serialization';
import { isIgaLive } from './domain/simulation';
import { createProjectFromTemplate, type TemplateId } from './domain/templates';
import type {
  Device,
  DeviceType,
  Project,
  ProjectSettingsPatch,
} from './domain/types';
import { useI18n } from './i18n';
import { projectDisplayName } from './i18n/display';
import { useWorkspace } from './state/useWorkspace';
import { BoardView } from './components/BoardView';
import { Header, type Theme } from './components/Header';
import { HelpModal } from './components/HelpModal';
import { Activity } from './components/IconMCP';
import { Inspector, type InspectorTab } from './components/Inspector';
import { Library } from './components/Library';
import { LoadSimulatorView } from './components/LoadSimulatorView';
import { ReportView } from './components/ReportView';
import { SimulationPanel } from './components/SimulationPanel';
import { StatusBar } from './components/StatusBar';
import { TemplatesModal } from './components/TemplatesModal';
import { Toasts, useToasts } from './components/Toasts';
import { Toolbar, type ViewId } from './components/Toolbar';
import { EnclosureView } from './components/EnclosureView';
import { UnifilarView } from './components/UnifilarView';

const THEME_STORAGE_KEY = 'cuadrolab.theme';

function detectTheme(): Theme {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Ignore unavailable storage.
  }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'cuadrolab';
}

export default function App() {
  const { locale, t } = useI18n();
  const workspace = useWorkspace();
  const { projects, activeProject: project, saveState, simEvents } = workspace;
  const projectName = projectDisplayName(project, locale, t);

  const [theme, setTheme] = useState<Theme>(detectTheme);
  const [activeView, setActiveView] = useState<ViewId>('design');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('props');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const { toasts, push, dismiss } = useToasts();

  const analysis = useMemo(() => analyzeProject(project), [project]);
  const selectedDevice = project.devices.find((device) => device.id === selectedId) ?? null;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Theme still applies for the session.
    }
  }, [theme]);

  useEffect(() => {
    document.title = t('app.documentTitle', { project: projectName });
  }, [projectName, t]);

  useEffect(() => {
    if (selectedId && !selectedDevice) setSelectedId(null);
  }, [selectedId, selectedDevice]);

  const showError = (error: string, resize = false) => {
    if (error === 'noSpace') {
      push(resize ? 'toast.deviceResizeNoSpace' : 'toast.noSpace', 'error');
    } else if (error === 'enclosureInUse') {
      push('toast.enclosureInUse', 'error');
    }
  };

  const selectDevice = (deviceId: string | null) => {
    setSelectedId(deviceId);
    setInspectorTab('props');
  };

  const openCompliance = () => {
    if (activeView !== 'design') setActiveView('design');
    setInspectorTab('rebt');
  };

  const handleSelectProject = (projectId: string) => {
    workspace.selectProject(projectId);
    setSelectedId(null);
    setInspectorTab('props');
  };

  const handleAddDevice = (type: DeviceType) => {
    const result = workspace.addDevice(type);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    selectDevice(result.device.id);
  };

  const handleAddDeviceAt = (type: DeviceType, rail: number, desiredSlot: number) => {
    const result = workspace.addDeviceAt(type, rail, desiredSlot);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    selectDevice(result.device.id);
  };

  const handleMoveDevice = (deviceId: string, rail: number, slot: number) => {
    const result = workspace.moveDevice(deviceId, rail, slot);
    if (!result.ok) showError(result.error);
  };

  const handleNudgeDevice = (deviceId: string, dx: number, dy: number) => {
    workspace.nudgeDevice(deviceId, dx, dy);
  };

  const handleUpdateDevice = (updated: Device) => {
    const result = workspace.updateDevice(updated);
    if (!result.ok) showError(result.error, true);
  };

  const handleDuplicateDevice = (deviceId: string) => {
    const result = workspace.duplicateDevice(deviceId);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    selectDevice(result.device.id);
  };

  const handleDeleteDevice = (deviceId: string) => {
    const result = workspace.removeDevice(deviceId);
    if (!result.ok) return;
    if (selectedId === deviceId) setSelectedId(null);
  };

  const handleMoveToRow = (deviceId: string, rail: number, slot: number) => {
    const result = workspace.moveDevice(deviceId, rail, slot);
    if (!result.ok) showError(result.error);
  };

  const handleUpdateSettings = (patch: ProjectSettingsPatch) => {
    const result = workspace.updateSettings(patch);
    if (!result.ok) showError(result.error);
  };

  const handleSetCircuitRcd = (mcbId: string, rcdId: string | null) => {
    const result = workspace.setCircuitRcd(mcbId, rcdId);
    if (!result.ok) showError(result.error);
  };

  const uniqueName = (wanted: string, excludeId?: string): string => {
    const existing = new Set(
      projects
        .filter((item) => item.id !== excludeId)
        .map((item) => projectDisplayName(item, locale, t)),
    );
    if (!existing.has(wanted)) return wanted;
    let index = 2;
    while (existing.has(`${wanted} (${index})`)) index += 1;
    return `${wanted} (${index})`;
  };

  const handleSelectTemplate = (templateId: TemplateId) => {
    const created = createProjectFromTemplate(templateId);
    const baseName = projectDisplayName(created, locale, t);
    const finalName = uniqueName(baseName);
    if (finalName !== baseName) {
      created.name = finalName;
      delete created.nameKey;
    }
    workspace.addProject(created);
    setSelectedId(null);
    setInspectorTab('props');
    setActiveView('design');
    setTemplatesOpen(false);
    push('toast.templateCreated', 'success');
  };

  const handleDuplicateProject = () => {
    const copyName = `${projectName} (${t('common.copy')})`;
    const copy = workspace.duplicateActiveProject(copyName);
    if (!copy) return;
    setSelectedId(null);
    setInspectorTab('props');
    push('toast.projectDuplicated', 'success');
  };

  const handleDeleteProject = (projectId: string) => {
    const deleted = workspace.deleteProject(projectId);
    if (deleted) {
      setSelectedId(null);
      setInspectorTab('props');
      push('toast.projectDeleted', 'success');
    } else {
      push('toast.lastProject', 'error');
    }
  };

  const handleExport = () => {
    const json = serializeProject(project, projectName);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `cuadrolab-${slugify(projectName)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    push('toast.exported', 'success');
  };

  const handleImportText = (text: string) => {
    const result = parseProjectFile(text);
    if (!result.ok) {
      push(
        result.error === 'invalidJson'
          ? 'toast.importInvalidJson'
          : 'toast.importInvalidProject',
        'error',
      );
      return;
    }
    const imported: Project = result.project;
    if (!imported.name?.trim() && !imported.nameKey) {
      imported.name = t('projects.untitled');
    }
    const baseName = projectDisplayName(imported, locale, t);
    const finalName = uniqueName(baseName);
    if (finalName !== baseName) {
      imported.name = finalName;
      delete imported.nameKey;
    }
    workspace.addProject(imported);
    setSelectedId(null);
    setInspectorTab('props');
    setActiveView('design');
    push('toast.imported', 'success');
  };

  const handleSimToggle = (deviceId: string) => {
    workspace.simulate({ type: 'toggle', deviceId });
  };

  const handleSimLoad = (loadFactor: number) => {
    workspace.simulate({ type: 'setLoadFactor', loadFactor });
  };

  const handleSimReset = () => {
    workspace.simulate({ type: 'reset' });
    push('toast.simReset', 'info');
  };

  const simLive = isIgaLive(project);

  return (
    <div className="app-shell">
      <Header
        project={project}
        projects={projects}
        analysis={analysis}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onSelectProject={handleSelectProject}
        onOpenTemplates={() => setTemplatesOpen(true)}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onImportText={handleImportText}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenCompliance={openCompliance}
      />

      <Toolbar
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenTemplates={() => setTemplatesOpen(true)}
        onExport={handleExport}
        onPrint={() => window.print()}
      />

      <main id="main-content" className="workspace" tabIndex={-1}>
        <div
          id={`view-panel-${activeView}`}
          className={`view-panel view-${activeView}`}
          role="tabpanel"
          aria-labelledby={`view-tab-${activeView}`}
        >
          {activeView === 'design' ? (
            <div className="design-layout">
              <Library onAdd={handleAddDevice} onOpenCompliance={openCompliance} />
              <BoardView
                project={project}
                analysis={analysis}
                selectedId={selectedId}
                onSelectDevice={selectDevice}
                onAddDeviceAt={handleAddDeviceAt}
                onMoveDevice={handleMoveDevice}
                onNudgeDevice={handleNudgeDevice}
                onDeleteDevice={handleDeleteDevice}
                onDuplicateDevice={handleDuplicateDevice}
              />
              <Inspector
                project={project}
                analysis={analysis}
                selectedDevice={selectedDevice}
                tab={inspectorTab}
                onChangeTab={setInspectorTab}
                onUpdateSettings={handleUpdateSettings}
                onUpdateDevice={handleUpdateDevice}
                onMoveToRow={handleMoveToRow}
                onDuplicateDevice={handleDuplicateDevice}
                onDeleteDevice={handleDeleteDevice}
                onSetCircuitRcd={handleSetCircuitRcd}
                onClearSelection={() => setSelectedId(null)}
                onOpenDevice={(deviceId) => selectDevice(deviceId)}
              />
            </div>
          ) : null}

          {activeView === 'schematic' ? (
            <UnifilarView project={project} onGoToDesign={() => setActiveView('design')} />
          ) : null}

          {activeView === 'loads' ? (
            <LoadSimulatorView
              project={project}
              onSetSimulatedPower={workspace.setSimulatedPower}
              onSetLoadConnected={workspace.setLoadConnected}
              onPlugTypicalLoad={workspace.plugTypicalLoad}
              onApplyPreset={workspace.applyLoadPreset}
              onGoToDesign={() => setActiveView('design')}
            />
          ) : null}

          {activeView === 'simulation' ? (
            <div className="simulation-layout">
              <section className="board-column sim-board-column">
                <div className="board-heading">
                  <div>
                    <p className="board-kicker">{t('views.simulation')} · {t('header.brandTag')}</p>
                    <h1 className="board-title">{t('board.title')}</h1>
                    <p className="board-subtitle">{projectName}</p>
                  </div>
                  <span className={`board-chip sim-head-chip ${simLive ? 'live' : 'dead'}`}>
                    <Activity size={16} />
                    {simLive ? t('sim.tagLive') : t('sim.tagDead')}
                  </span>
                </div>
                <EnclosureView
                  project={project}
                  analysis={analysis}
                  mode="simulation"
                  onToggleDevice={handleSimToggle}
                />
              </section>
              <SimulationPanel
                project={project}
                simEvents={simEvents}
                onToggleDevice={handleSimToggle}
                onSetLoadFactor={handleSimLoad}
                onReset={handleSimReset}
              />
            </div>
          ) : null}

          {activeView === 'report' ? <ReportView project={project} analysis={analysis} /> : null}
        </div>
      </main>

      <StatusBar saveState={saveState} />
      <Toasts toasts={toasts} dismiss={dismiss} />

      <TemplatesModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onSelectTemplate={handleSelectTemplate}
      />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
