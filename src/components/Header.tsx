import { useEffect, useRef, useState } from 'react';
import { usedModules } from '../domain/calc';
import type { Analysis, Project } from '../domain/types';
import { LOCALES, useI18n } from '../i18n';
import { projectDisplayName } from '../i18n/display';
import {
  ChevronDown,
  CircleCheck,
  Close,
  Copy,
  Download,
  Folder,
  FuseBox,
  Grid,
  Help,
  Layers,
  Moon,
  Sun,
  Trash,
  WarningTriangle,
  XCircle,
} from './IconMCP';
import { Modal } from './Modal';

export type Theme = 'light' | 'dark';

interface HeaderProps {
  project: Project;
  projects: Project[];
  analysis: Analysis;
  theme: Theme;
  onToggleTheme: () => void;
  onSelectProject: (projectId: string) => void;
  onOpenTemplates: () => void;
  onDuplicateProject: () => void;
  onDeleteProject: (projectId: string) => void;
  onImportText: (text: string) => void;
  onExportBackup: () => void;
  onImportBackupText: (text: string) => void;
  presentation: boolean;
  onTogglePresentation: () => void;
  onOpenHelp: () => void;
  onOpenCompliance: () => void;
}

export function Header({
  project,
  projects,
  analysis,
  theme,
  onToggleTheme,
  onSelectProject,
  onOpenTemplates,
  onDuplicateProject,
  onDeleteProject,
  onImportText,
  onExportBackup,
  onImportBackupText,
  presentation,
  onTogglePresentation,
  onOpenHelp,
  onOpenCompliance,
}: HeaderProps) {
  const { locale, setLocale, t, formatDate } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const currentName = projectDisplayName(project, locale, t);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointer = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  const statusIcon =
    analysis.status === 'pass' ? (
      <CircleCheck size={17} />
    ) : analysis.status === 'warn' ? (
      <WarningTriangle size={17} />
    ) : (
      <XCircle size={17} />
    );

  return (
    <header className="app-header">
      <a className="skip-link" href="#main-content">
        {t('a11y.skip')}
      </a>
      <div className="brand" aria-label="CuadroLab">
        <span className="brand-mark" aria-hidden="true">
          <FuseBox size={24} />
        </span>
        <span className="brand-word">CuadroLab</span>
        <span className="brand-tag">{t('header.brandTag')}</span>
      </div>

      <div className="project-switcher" ref={menuRef}>
        <button
          type="button"
          className="project-trigger"
          onClick={() => setMenuOpen((open) => !open)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={t('header.projectMenuAria')}
        >
          <Folder size={17} />
          <span className="project-trigger-text">
            <span className="project-trigger-label">{t('projects.current')}</span>
            <span className="project-trigger-name">{currentName}</span>
          </span>
          <ChevronDown size={15} className={menuOpen ? 'rotated' : ''} />
        </button>

        {menuOpen ? (
          <div className="project-menu" role="menu" aria-label={t('projects.title')}>
            <p className="menu-heading">{t('projects.title')}</p>
            <div className="project-list">
              {projects.map((item) => {
                const active = item.id === project.id;
                const circuits = item.devices.filter((device) => device.type === 'mcb').length;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`project-item${active ? ' active' : ''}`}
                    onClick={() => {
                      onSelectProject(item.id);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="project-item-main">
                      <span className="project-item-name">
                        {projectDisplayName(item, locale, t)}
                      </span>
                      {active ? (
                        <span className="project-item-badge">{t('projects.current')}</span>
                      ) : null}
                    </span>
                    <span className="project-item-meta">
                      {t('projects.summary', { count: circuits, circuits, modules: usedModules(item) })}
                      {' · '}
                      {formatDate(item.updatedAt, { dateStyle: 'medium' })}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="menu-divider" />
            <button
              type="button"
              role="menuitem"
              className="menu-action"
              onClick={() => {
                setMenuOpen(false);
                onOpenTemplates();
              }}
            >
              <Grid size={17} />
              {t('projects.newFromTemplate')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-action"
              onClick={() => {
                setMenuOpen(false);
                onDuplicateProject();
              }}
            >
              <Copy size={17} />
              {t('projects.duplicate')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-action"
              onClick={() => {
                setMenuOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <Download size={17} />
              {t('projects.import')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-action"
              onClick={() => {
                setMenuOpen(false);
                onExportBackup();
              }}
            >
              <Download size={17} />
              {t('projects.exportBackup')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-action"
              onClick={() => {
                setMenuOpen(false);
                backupInputRef.current?.click();
              }}
            >
              <Layers size={17} />
              {t('projects.importBackup')}
            </button>
            <button
              type="button"
              role="menuitem"
              className="menu-action menu-action-danger"
              disabled={projects.length <= 1}
              title={projects.length <= 1 ? t('projects.lastProject') : undefined}
              onClick={() => {
                setMenuOpen(false);
                setConfirmDelete(true);
              }}
            >
              <Trash size={17} />
              {t('projects.delete')}
            </button>
            <p className="menu-note">{t('projects.localNote')}</p>
          </div>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          tabIndex={-1}
          aria-label={t('projects.import')}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              onImportText(await file.text());
            } catch {
              onImportText('');
            }
          }}
        />
        <input
          ref={backupInputRef}
          type="file"
          accept="application/json,.json"
          className="visually-hidden"
          tabIndex={-1}
          aria-label={t('projects.importBackup')}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            try {
              onImportBackupText(await file.text());
            } catch {
              onImportBackupText('');
            }
          }}
        />
      </div>

      <div className="header-spacer" />

      <div className="header-actions">
        <button
          type="button"
          className={`compliance-pill compliance-${analysis.status}`}
          onClick={onOpenCompliance}
          aria-label={t('header.complianceAria')}
        >
          {statusIcon}
          <span>{t(`status.${analysis.status}`)}</span>
        </button>

        <div className="lang-switch" role="group" aria-label={t('header.languageAria')}>
          {LOCALES.map((code) => (
            <button
              key={code}
              type="button"
              className={locale === code ? 'active' : ''}
              aria-pressed={locale === code}
              onClick={() => setLocale(code)}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`header-icon-btn${presentation ? ' active' : ''}`}
          onClick={onTogglePresentation}
          aria-pressed={presentation}
          aria-label={
            presentation ? t('header.presentationOn') : t('header.presentationOff')
          }
          title={presentation ? t('header.presentationOn') : t('header.presentationOff')}
        >
          <Layers size={19} />
        </button>
        <button
          type="button"
          className="header-icon-btn"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark')}
          title={theme === 'dark' ? t('header.themeToLight') : t('header.themeToDark')}
        >
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          type="button"
          className="header-icon-btn"
          onClick={onOpenHelp}
          aria-label={t('header.helpAria')}
          title={t('header.helpAria')}
        >
          <Help size={19} />
        </button>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t('projects.deleteTitle')}
        size="sm"
      >
        <p className="modal-copy">{t('projects.deleteBody', { name: currentName })}</p>
        <div className="modal-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirmDelete(false)}
          >
            <Close size={16} />
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              onDeleteProject(project.id);
              setConfirmDelete(false);
            }}
          >
            <Trash size={16} />
            {t('projects.deleteConfirm')}
          </button>
        </div>
      </Modal>
    </header>
  );
}
