import type { Device, DeviceType, McbDevice, Project } from '../domain/types';
import { hasTranslation, type Locale, type TranslateParams } from './index';

export type Translator = (key: string, params?: TranslateParams) => string;

export function devicePrimary(device: Device): string {
  return device.type === 'mcb' ? device.code : device.label;
}

export function mcbName(mcb: McbDevice, locale: Locale, t: Translator): string {
  if (mcb.nameKey && hasTranslation(locale, mcb.nameKey)) return t(mcb.nameKey);
  return mcb.name?.trim() || t('circuits.extra');
}

export function deviceDescription(device: Device, locale: Locale, t: Translator): string {
  if (device.type === 'mcb') return mcbName(device, locale, t);
  return t(`deviceTypes.${device.type}.full`);
}

export function deviceTitle(device: Device, locale: Locale, t: Translator): string {
  if (device.type === 'mcb') return `${device.code} · ${mcbName(device, locale, t)}`;
  return device.label;
}

export function typeLabel(type: DeviceType, t: Translator): string {
  return t(`deviceTypes.${type}`);
}

export function typeFullLabel(type: DeviceType, t: Translator): string {
  return t(`deviceTypes.${type}.full`);
}

export function projectDisplayName(
  project: Pick<Project, 'name' | 'nameKey'>,
  locale: Locale,
  t: Translator,
): string {
  if (project.nameKey && hasTranslation(locale, project.nameKey)) return t(project.nameKey);
  const name = project.name?.trim();
  return name && name.length > 0 ? name : t('projects.untitled');
}
