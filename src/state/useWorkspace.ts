import { useCallback, useEffect, useRef, useState } from 'react';
import { createId } from '../domain/ids';
import {
  addDevice as addDeviceOp,
  addDeviceAt as addDeviceAtOp,
  applyRecommendedSection as applyRecommendedSectionOp,
  applySettings,
  duplicateDevice as duplicateDeviceOp,
  duplicateProject,
  pasteDevice as pasteDeviceOp,
  removeDevice as removeDeviceOp,
  setCircuitRcd as setCircuitRcdOp,
  type AddDeviceResult,
  type OperationResult,
} from '../domain/operations';
import {
  moveDevice as moveDeviceOp,
  nudgeDevice as nudgeDeviceOp,
  tryUpdateDevice,
  type LayoutResult,
} from '../domain/layout';
import {
  BACKUP_STORAGE_KEY,
  MAX_PROJECTS,
  WORKSPACE_VERSION,
  WORKSPACE_STORAGE_KEY,
  parseStoredWorkspace,
  type StoredWorkspace,
} from '../domain/serialization';
import {
  applySimulationAction,
  type SimulationAction,
  type SimulationResult,
} from '../domain/simulation';
import {
  applyLoadPreset as applyLoadPresetOp,
  plugTypicalLoad as plugTypicalLoadOp,
  setLoadConnected as setLoadConnectedOp,
  setSimulatedPower as setSimulatedPowerOp,
  type LoadPreset,
} from '../domain/loadSimulator';
import { createProjectFromTemplate } from '../domain/templates';
import type {
  Device,
  DeviceType,
  Project,
  ProjectSettingsPatch,
  SimEvent,
  SolarConfig,
} from '../domain/types';

export type SaveState = 'saved' | 'saving';

const MAX_HISTORY = 60;

interface WorkspaceHistory {
  past: StoredWorkspace[];
  present: StoredWorkspace;
  future: StoredWorkspace[];
}

function loadStoredWorkspace(): StoredWorkspace | null {
  for (const key of [WORKSPACE_STORAGE_KEY, BACKUP_STORAGE_KEY]) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = parseStoredWorkspace(JSON.parse(raw) as unknown);
      if (parsed) return parsed;
    } catch {
      // Corrupted or unavailable storage: try the automatic backup next.
    }
  }
  return null;
}

function initialWorkspace(): StoredWorkspace {
  const stored = loadStoredWorkspace();
  if (stored) return stored;
  const project = createProjectFromTemplate('elevated');
  return { version: WORKSPACE_VERSION, projects: [project], activeProjectId: project.id };
}

function latestProject(workspace: StoredWorkspace): Project {
  return (
    workspace.projects.find((project) => project.id === workspace.activeProjectId) ??
    workspace.projects[0]!
  );
}

export interface WorkspaceApi {
  projects: Project[];
  activeProject: Project;
  activeProjectId: string;
  saveState: SaveState;
  storageError: boolean;
  simEvents: SimEvent[];
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  selectProject: (projectId: string) => void;
  addProject: (project: Project) => void;
  duplicateActiveProject: (newName: string) => Project | null;
  deleteProject: (projectId: string) => boolean;
  updateSettings: (patch: ProjectSettingsPatch) => OperationResult;
  renameActiveProject: (name: string) => void;
  addDevice: (type: DeviceType) => AddDeviceResult;
  addDeviceAt: (type: DeviceType, rail: number, desiredSlot: number) => AddDeviceResult;
  duplicateDevice: (deviceId: string) => AddDeviceResult;
  pasteDevice: (source: Device) => AddDeviceResult;
  removeDevice: (deviceId: string) => OperationResult;
  updateDevice: (device: Device) => LayoutResult;
  moveDevice: (deviceId: string, rail: number, slot: number) => LayoutResult;
  nudgeDevice: (deviceId: string, dx: number, dy: number) => LayoutResult;
  setCircuitRcd: (mcbId: string, rcdId: string | null) => OperationResult;
  simulate: (action: SimulationAction) => SimulationResult;
  clearSimEvents: () => void;
  setSimulatedPower: (mcbId: string, power: number) => void;
  setLoadConnected: (mcbId: string, connected: boolean) => void;
  plugTypicalLoad: (mcbId: string, watts: number) => void;
  applyLoadPreset: (preset: LoadPreset) => void;
  updateSolarConfig: (patch: Partial<SolarConfig>) => void;
  applyRecommendedSection: (mcbId: string) => void;
  createSnapshot: (name: string) => void;
  deleteSnapshot: (snapshotId: string) => void;
  restoreSnapshot: (snapshotId: string) => void;
  restoreWorkspace: (workspace: StoredWorkspace) => void;
}

export function useWorkspace(): WorkspaceApi {
  const initialRef = useRef<StoredWorkspace | null>(null);
  if (initialRef.current === null) initialRef.current = initialWorkspace();

  const [history, setHistory] = useState<WorkspaceHistory>(() => ({
    past: [],
    present: initialRef.current!,
    future: [],
  }));
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [storageError, setStorageError] = useState(false);
  const [simEvents, setSimEvents] = useState<SimEvent[]>([]);
  const saveTimer = useRef<number | null>(null);

  const workspace = history.present;

  useEffect(() => {
    try {
      const serialized = JSON.stringify(workspace);
      localStorage.setItem(WORKSPACE_STORAGE_KEY, serialized);
      localStorage.setItem(BACKUP_STORAGE_KEY, serialized);
      setStorageError(false);
    } catch {
      // Storage may be full or blocked; keep the in-memory workspace alive and
      // surface a visible warning in the status bar.
      setStorageError(true);
    }
    setSaveState('saving');
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      setSaveState('saved');
      saveTimer.current = null;
    }, 320);
    return () => {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
    };
  }, [workspace]);

  const activeProject = latestProject(workspace);

  const clearSimEvents = useCallback(() => setSimEvents([]), []);

  /** Replaces one project in the present workspace. */
  const commitProject = useCallback((project: Project, recordHistory = true) => {
    setHistory((prev) => {
      if (!prev.present.projects.some((item) => item.id === project.id)) return prev;
      const next: StoredWorkspace = {
        ...prev.present,
        projects: prev.present.projects.map((item) => (item.id === project.id ? project : item)),
      };
      if (!recordHistory) return { ...prev, present: next, future: [] };
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: [],
      };
    });
  }, []);

  const replaceProject = useCallback(
    (project: Project) => commitProject(project, true),
    [commitProject],
  );

  /** Updates the active project with an undoable history entry. */
  const updateActive = useCallback((updater: (project: Project) => Project) => {
    setHistory((prev) => {
      const active = latestProject(prev.present);
      const updated = updater(active);
      if (updated === active) return prev;
      const next: StoredWorkspace = {
        ...prev.present,
        projects: prev.present.projects.map((item) => (item.id === active.id ? updated : item)),
      };
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: [],
      };
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1]!;
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
    setSimEvents([]);
  }, []);

  const redo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0]!;
      return {
        past: [...prev.past, prev.present].slice(-MAX_HISTORY),
        present: next,
        future: prev.future.slice(1),
      };
    });
    setSimEvents([]);
  }, []);

  const selectProject = useCallback((projectId: string) => {
    setSimEvents([]);
    setHistory((prev) =>
      prev.present.projects.some((project) => project.id === projectId)
        ? {
            past: [],
            present: { ...prev.present, activeProjectId: projectId },
            future: [],
          }
        : prev,
    );
  }, []);

  const addProject = useCallback((project: Project) => {
    setSimEvents([]);
    setHistory((prev) => ({
      past: [],
      present: {
        ...prev.present,
        projects: [project, ...prev.present.projects].slice(0, MAX_PROJECTS),
        activeProjectId: project.id,
      },
      future: [],
    }));
  }, []);

  const duplicateActiveProject = useCallback(
    (newName: string): Project | null => {
      const current = latestProject(workspace);
      if (workspace.projects.length >= MAX_PROJECTS) return null;
      const copy = duplicateProject(current, newName);
      addProject(copy);
      return copy;
    },
    [workspace, addProject],
  );

  const deleteProject = useCallback(
    (projectId: string): boolean => {
      if (workspace.projects.length <= 1) return false;
      if (!workspace.projects.some((project) => project.id === projectId)) return false;
      const remaining = workspace.projects.filter((project) => project.id !== projectId);
      const activeProjectId =
        workspace.activeProjectId === projectId
          ? remaining[0]!.id
          : workspace.activeProjectId;
      setSimEvents([]);
      setHistory((prev) => ({
        past: [],
        present: { ...prev.present, projects: remaining, activeProjectId },
        future: [],
      }));
      return true;
    },
    [workspace],
  );

  const updateSettings = useCallback(
    (patch: ProjectSettingsPatch): OperationResult => {
      const current = latestProject(workspace);
      const result = applySettings(current, patch);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const renameActiveProject = useCallback(
    (name: string) => {
      updateActive((project) => {
        const result = applySettings(project, { name });
        return result.ok ? result.project : project;
      });
    },
    [updateActive],
  );

  const addDevice = useCallback(
    (type: DeviceType): AddDeviceResult => {
      const current = latestProject(workspace);
      const result = addDeviceOp(current, type);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const addDeviceAt = useCallback(
    (type: DeviceType, rail: number, desiredSlot: number): AddDeviceResult => {
      const current = latestProject(workspace);
      const result = addDeviceAtOp(current, type, rail, desiredSlot);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const duplicateDevice = useCallback(
    (deviceId: string): AddDeviceResult => {
      const current = latestProject(workspace);
      const result = duplicateDeviceOp(current, deviceId);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const pasteDevice = useCallback(
    (source: Device): AddDeviceResult => {
      const current = latestProject(workspace);
      const result = pasteDeviceOp(current, source);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const removeDevice = useCallback(
    (deviceId: string): OperationResult => {
      const current = latestProject(workspace);
      const result = removeDeviceOp(current, deviceId);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const updateDevice = useCallback(
    (device: Device): LayoutResult => {
      const current = latestProject(workspace);
      const result = tryUpdateDevice(current, device);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const moveDevice = useCallback(
    (deviceId: string, rail: number, slot: number): LayoutResult => {
      const current = latestProject(workspace);
      const result = moveDeviceOp(current, deviceId, rail, slot);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const nudgeDevice = useCallback(
    (deviceId: string, dx: number, dy: number): LayoutResult => {
      const current = latestProject(workspace);
      const result = nudgeDeviceOp(current, deviceId, dx, dy);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const setCircuitRcd = useCallback(
    (mcbId: string, rcdId: string | null): OperationResult => {
      const current = latestProject(workspace);
      const result = setCircuitRcdOp(current, mcbId, rcdId);
      if (result.ok) {
        replaceProject(result.project);
        setSimEvents([]);
      }
      return result;
    },
    [workspace, replaceProject],
  );

  const simulate = useCallback(
    (action: SimulationAction): SimulationResult => {
      const current = latestProject(workspace);
      const result = applySimulationAction(current, action);
      commitProject(result.project, false);
      if (action.type === 'reset') {
        setSimEvents(result.events);
      } else if (result.events.length > 0) {
        setSimEvents((events) => [...result.events, ...events].slice(0, 30));
      }
      return result;
    },
    [workspace, commitProject],
  );

  const setSimulatedPower = useCallback(
    (mcbId: string, power: number) => {
      updateActive((project) => setSimulatedPowerOp(project, mcbId, power));
    },
    [updateActive],
  );

  const setLoadConnected = useCallback(
    (mcbId: string, connected: boolean) => {
      updateActive((project) => setLoadConnectedOp(project, mcbId, connected));
    },
    [updateActive],
  );

  const plugTypicalLoad = useCallback(
    (mcbId: string, watts: number) => {
      updateActive((project) => plugTypicalLoadOp(project, mcbId, watts));
    },
    [updateActive],
  );

  const applyLoadPreset = useCallback(
    (preset: LoadPreset) => {
      updateActive((project) => applyLoadPresetOp(project, preset));
    },
    [updateActive],
  );

  const updateSolarConfig = useCallback(
    (patch: Partial<SolarConfig>) => {
      updateActive((project) => ({
        ...project,
        solar: { ...project.solar, ...patch },
        updatedAt: new Date().toISOString(),
      }));
    },
    [updateActive],
  );

  const applyRecommendedSection = useCallback(
    (mcbId: string) => {
      updateActive((project) => {
        const result = applyRecommendedSectionOp(project, mcbId);
        return result.ok ? result.project : project;
      });
    },
    [updateActive],
  );

  const createSnapshot = useCallback(
    (name: string) => {
      const trimmed = name.trim().slice(0, 60) || 'Snapshot';
      updateActive((project) => {
        const { snapshots: _snapshots, ...content } = project;
        void _snapshots;
        const snapshot = {
          id: createId('snp'),
          name: trimmed,
          createdAt: new Date().toISOString(),
          project: structuredClone(content),
        };
        return {
          ...project,
          snapshots: [...project.snapshots, snapshot].slice(-20),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateActive],
  );

  const deleteSnapshot = useCallback(
    (snapshotId: string) => {
      updateActive((project) => {
        if (!project.snapshots.some((snapshot) => snapshot.id === snapshotId)) return project;
        return {
          ...project,
          snapshots: project.snapshots.filter((snapshot) => snapshot.id !== snapshotId),
          updatedAt: new Date().toISOString(),
        };
      });
    },
    [updateActive],
  );

  const restoreSnapshot = useCallback(
    (snapshotId: string) => {
      updateActive((project) => {
        const snapshot = project.snapshots.find((item) => item.id === snapshotId);
        if (!snapshot) return project;
        return {
          ...structuredClone(snapshot.project),
          id: project.id,
          createdAt: project.createdAt,
          updatedAt: new Date().toISOString(),
          snapshots: project.snapshots,
        };
      });
    },
    [updateActive],
  );

  const restoreWorkspace = useCallback((imported: StoredWorkspace) => {
    setSimEvents([]);
    setHistory({
      past: [],
      present: imported,
      future: [],
    });
  }, []);

  return {
    projects: workspace.projects,
    activeProject,
    activeProjectId: workspace.activeProjectId,
    saveState,
    storageError,
    simEvents,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    selectProject,
    addProject,
    duplicateActiveProject,
    deleteProject,
    updateSettings,
    renameActiveProject,
    addDevice,
    addDeviceAt,
    duplicateDevice,
    pasteDevice,
    removeDevice,
    updateDevice,
    moveDevice,
    nudgeDevice,
    setCircuitRcd,
    simulate,
    clearSimEvents,
    setSimulatedPower,
    setLoadConnected,
    plugTypicalLoad,
    applyLoadPreset,
    updateSolarConfig,
    applyRecommendedSection,
    createSnapshot,
    deleteSnapshot,
    restoreSnapshot,
    restoreWorkspace,
  };
}
