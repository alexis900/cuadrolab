import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeProject } from './domain/compliance';
import { parseProjectLink, type DeepLinkResult } from './domain/deepLink';
import {
  WORKSPACE_VERSION,
  parseProjectFile,
  parseWorkspaceBackup,
  serializeProject,
  serializeWorkspaceBackup,
} from './domain/serialization';
import { isIgaLive } from './domain/simulation';
import { createProjectFromTemplate, type TemplateId } from './domain/templates';
import type {
  Device,
  DeviceType,
  Project,
  ProjectSettingsPatch,
  SettingsSection,
} from './domain/types';
import { useI18n } from './i18n';
import { projectDisplayName } from './i18n/display';
import { useWorkspace } from './state/useWorkspace';
import { BoardView } from './components/BoardView';
import { Header, type Theme } from './components/Header';
import { HelpModal } from './components/HelpModal';
import { Activity, Layers } from './components/IconMCP';
import { Inspector, type InspectorTab } from './components/Inspector';
import { LabelsView } from './components/LabelsView';
import { Library } from './components/Library';
import { LoadSimulatorView } from './components/LoadSimulatorView';
import { ReportView } from './components/ReportView';
import { SimulationPanel } from './components/SimulationPanel';
import { SolarView } from './components/SolarView';
import { StatusBar } from './components/StatusBar';
import { TemplatesModal } from './components/TemplatesModal';
import { Toasts, useToasts } from './components/Toasts';
import { Toolbar, type ViewId } from './components/Toolbar';
import { TourModal } from './components/TourModal';
import { EnclosureView } from './components/EnclosureView';
import { UnifilarView } from './components/UnifilarView';
import { VersionsView } from './components/VersionsView';
import { downloadBlob, slugify } from './utils/download';

const THEME_STORAGE_KEY = 'cuadrolab.theme';
const TOUR_STORAGE_KEY = 'cuadrolab.tour.v1';
const PRESENTATION_STORAGE_KEY = 'cuadrolab.presentation.v1';

function detectPresentation(): boolean {
  try {
    return localStorage.getItem(PRESENTATION_STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

function detectTourPending(): boolean {
  try {
    return localStorage.getItem(TOUR_STORAGE_KEY) !== 'seen';
  } catch {
    return true;
  }
}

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

export default function App() {
  const { locale, t } = useI18n();
  const workspace = useWorkspace();
  const { projects, activeProject: project, saveState, simEvents } = workspace;
  const projectName = projectDisplayName(project, locale, t);

  const [theme, setTheme] = useState<Theme>(detectTheme);
  const deepLinkRef = useRef<{ link: DeepLinkResult | null; invalid: boolean } | null>(null);
  if (deepLinkRef.current === null) {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    const link = parseProjectLink(hash);
    const looksLikeDeepLink = hash.startsWith('#project=') || hash.startsWith('#report=');
    deepLinkRef.current = { link, invalid: looksLikeDeepLink && !link };
  }
  const deepLinkHandledRef = useRef(false);

  const [activeView, setActiveView] = useState<ViewId>(() =>
    deepLinkRef.current?.link?.target === 'report' ? 'report' : 'design',
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('props');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState<boolean>(detectTourPending);
  const [presentation, setPresentation] = useState<boolean>(detectPresentation);
  const [settingsFocus, setSettingsFocus] = useState<{
    section: SettingsSection;
    nonce: number;
  } | null>(null);
  const [clipboard, setClipboard] = useState<Device | null>(null);
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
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
    try {
      localStorage.setItem(PRESENTATION_STORAGE_KEY, presentation ? 'on' : 'off');
    } catch {
      // Presentation mode still applies for the session.
    }
  }, [presentation]);

  const closeTour = () => {
    setTourOpen(false);
    try {
      localStorage.setItem(TOUR_STORAGE_KEY, 'seen');
    } catch {
      // Ignore unavailable storage.
    }
  };

  useEffect(() => {
    document.title = t('app.documentTitle', { project: projectName });
  }, [projectName, t]);

  useEffect(() => {
    if (selectedId && !selectedDevice) setSelectedId(null);
  }, [selectedId, selectedDevice]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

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

  const handleOpenSettings = (section: SettingsSection) => {
    if (activeView !== 'design') setActiveView('design');
    setSelectedId(null);
    setInspectorTab('props');
    setSettingsFocus((previous) => ({
      section,
      nonce: (previous?.nonce ?? 0) + 1,
    }));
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

  // Import a self-contained QR deep link once on mount.
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    const pending = deepLinkRef.current;
    if (!pending || (!pending.link && !pending.invalid)) return;
    deepLinkHandledRef.current = true;
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    if (pending.invalid) {
      push('toast.deepLinkInvalid', 'error');
      window.history.replaceState(null, '', cleanUrl);
      return;
    }
    const link = pending.link;
    if (!link) return;
    const imported = link.project;
    const baseName = projectDisplayName(imported, locale, t);
    const finalName = uniqueName(baseName);
    if (finalName !== baseName) {
      imported.name = finalName;
      delete imported.nameKey;
    }
    workspace.addProject(imported);
    setSelectedId(null);
    setInspectorTab('props');
    setActiveView(link.target === 'report' ? 'report' : 'design');
    window.history.replaceState(null, '', cleanUrl);
    push('toast.deepLinkOpened', 'success');
    // Only run once on mount; the ref guards React StrictMode double effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    downloadBlob(
      new Blob([json], { type: 'application/json' }),
      `cuadrolab-${slugify(projectName)}.json`,
    );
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

  const handleExportBackup = () => {
    const json = serializeWorkspaceBackup({
      version: WORKSPACE_VERSION,
      projects,
      activeProjectId: workspace.activeProjectId,
    });
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(
      new Blob([json], { type: 'application/json' }),
      `cuadrolab-backup-${date}.json`,
    );
    push('toast.backupExported', 'success');
  };

  const handleImportBackupText = (text: string) => {
    const parsed = parseWorkspaceBackup(text);
    if (!parsed) {
      push('toast.backupInvalid', 'error');
      return;
    }
    workspace.restoreWorkspace(parsed);
    setSelectedId(null);
    setInspectorTab('props');
    setActiveView('design');
    setSettingsFocus(null);
    push('toast.backupImported', 'success');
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

  const handleCopyDevice = () => {
    if (!selectedDevice) return;
    setClipboard(selectedDevice);
    push('toast.deviceCopied', 'info');
  };

  const handlePasteDevice = () => {
    if (!clipboard) return;
    const result = workspace.pasteDevice(clipboard);
    if (!result.ok) {
      showError(result.error);
      return;
    }
    selectDevice(result.device.id);
  };

  const copyActionRef = useRef(handleCopyDevice);
  copyActionRef.current = handleCopyDevice;
  const pasteActionRef = useRef(handlePasteDevice);
  pasteActionRef.current = handlePasteDevice;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (templatesOpen || helpOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return;
      }
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) workspace.redo();
        else workspace.undo();
        return;
      }
      if (key === 'y') {
        event.preventDefault();
        workspace.redo();
        return;
      }
      if (activeView !== 'design') return;
      if (key === 'c' && selectedDevice) {
        event.preventDefault();
        copyActionRef.current();
      } else if (key === 'v' && clipboard) {
        event.preventDefault();
        pasteActionRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeView,
    clipboard,
    helpOpen,
    selectedDevice,
    templatesOpen,
    workspace,
    workspace.redo,
    workspace.undo,
  ]);

  const simLive = isIgaLive(project);

  return (
    <div className={`app-shell${presentation ? ' presentation-mode' : ''}`}>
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
        onExportBackup={handleExportBackup}
        onImportBackupText={handleImportBackupText}
        presentation={presentation}
        onTogglePresentation={() => setPresentation((current) => !current)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenCompliance={openCompliance}
      />
      {presentation ? (
        <div className="presentation-banner" role="status">
          <Layers size={15} />
          <span>{t('presentation.badge')}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPresentation(false)}>
            {t('presentation.exit')}
          </button>
        </div>
      ) : null}

      <Toolbar
        activeView={activeView}
        onChangeView={setActiveView}
        onOpenTemplates={() => setTemplatesOpen(true)}
        onExport={handleExport}
        onPrint={() => window.print()}
        canUndo={workspace.canUndo}
        canRedo={workspace.canRedo}
        onUndo={workspace.undo}
        onRedo={workspace.redo}
        canCopy={activeView === 'design' && selectedDevice !== null}
        canPaste={activeView === 'design' && clipboard !== null}
        onCopy={handleCopyDevice}
        onPaste={handlePasteDevice}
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
                onApplyRecommendedSection={workspace.applyRecommendedSection}
                onClearSelection={() => setSelectedId(null)}
                onOpenDevice={(deviceId) => selectDevice(deviceId)}
                onOpenSettings={handleOpenSettings}
                settingsFocus={settingsFocus}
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

          {activeView === 'solar' ? (
            <SolarView project={project} onUpdateSolar={workspace.updateSolarConfig} />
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

          {activeView === 'labels' ? (
            <LabelsView project={project} onGoToDesign={() => setActiveView('design')} />
          ) : null}

          {activeView === 'versions' ? (
            <VersionsView
              project={project}
              projects={projects}
              onCreateSnapshot={workspace.createSnapshot}
              onDeleteSnapshot={workspace.deleteSnapshot}
              onRestoreSnapshot={workspace.restoreSnapshot}
              onNotify={(key, tone) => push(key, tone)}
            />
          ) : null}
        </div>
      </main>

      <StatusBar saveState={saveState} online={online} storageError={workspace.storageError} />
      <Toasts toasts={toasts} dismiss={dismiss} />

      <TemplatesModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onSelectTemplate={handleSelectTemplate}
      />
      <HelpModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onOpenTour={() => {
          setHelpOpen(false);
          setTourOpen(true);
        }}
      />
      <TourModal open={tourOpen} onClose={closeTour} />
    </div>
  );
}
