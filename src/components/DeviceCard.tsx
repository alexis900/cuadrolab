import type { KeyboardEvent } from 'react';
import { deviceModules } from '../domain/calc';
import type { Device, SwitchState } from '../domain/types';
import { useI18n } from '../i18n';
import { devicePrimary, deviceTitle, mcbName, typeFullLabel } from '../i18n/display';
import { WarningTriangle } from './IconMCP';
import { MOVE_DRAG_MIME } from './dragTypes';

interface DeviceCardProps {
  device: Device;
  selected?: boolean;
  issue?: { fail: number; warn: number };
  mode: 'design' | 'simulation';
  switchState?: SwitchState;
  live?: boolean;
  onSelect?: (deviceId: string) => void;
  onToggle?: (deviceId: string) => void;
  onDragStartDevice?: (deviceId: string, modules: number) => void;
  onDragEndDevice?: () => void;
  onDeviceKeyDown?: (event: KeyboardEvent<HTMLButtonElement>, device: Device) => void;
}

function deviceMeta(device: Device): { top: string; bottom: string } {
  switch (device.type) {
    case 'iga':
      return {
        top: `${device.rating} A`,
        bottom: `${device.poles}P · ${device.breakingCapacity} kA`,
      };
    case 'rcd':
      return {
        top: `${device.rating} A`,
        bottom: `${device.sensitivity} mA · ${device.rcdType}`,
      };
    case 'mcb':
      return { top: `${device.rating} A · ${device.curve}`, bottom: '' };
    case 'spd':
      return { top: 'T2', bottom: `${device.uc} V · ${device.poles}P` };
    case 'contactor':
      return { top: `${device.rating} A`, bottom: `${device.coilVoltage} V · ${device.poles}P` };
  }
}

export function DeviceCard({
  device,
  selected = false,
  issue,
  mode,
  switchState = 'on',
  live = false,
  onSelect,
  onToggle,
  onDragStartDevice,
  onDragEndDevice,
  onDeviceKeyDown,
}: DeviceCardProps) {
  const { locale, t } = useI18n();
  const modules = deviceModules(device);
  const title = deviceTitle(device, locale, t);
  const typeLabel = typeFullLabel(device.type, t);
  const meta = deviceMeta(device);
  const subline = device.type === 'mcb' ? mcbName(device, locale, t) : meta.bottom;

  const failCount = issue?.fail ?? 0;
  const warnCount = issue?.warn ?? 0;
  const issueTone = failCount > 0 ? 'fail' : warnCount > 0 ? 'warn' : null;
  const issueText =
    issueTone === null
      ? ''
      : t(issueTone === 'fail' ? 'board.issueFail' : 'board.issueWarn', {
          count: issueTone === 'fail' ? failCount : warnCount,
        });

  const isSimulation = mode === 'simulation';
  const switchable = !isSimulation || device.type !== 'spd';
  const state = isSimulation ? switchState : 'on';

  const ariaLabel = isSimulation
    ? switchable
      ? t('sim.toggleAria', { name: title })
      : t('sim.passiveAria', { name: title })
    : `${t('board.deviceAria', { name: title, type: typeLabel })}${
        issueTone ? ` — ${issueText}` : ''
      }`;

  const handleClick = () => {
    if (isSimulation) {
      if (switchable) onToggle?.(device.id);
    } else {
      onSelect?.(device.id);
    }
  };

  return (
    <button
      type="button"
      className={[
        'device-card',
        `device-${device.type}`,
        selected && !isSimulation ? 'is-selected' : '',
        isSimulation ? 'is-sim' : '',
        live ? 'is-live' : '',
        issueTone ? `has-${issueTone}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ gridColumn: `${device.slot + 1} / span ${modules}` }}
      data-type={device.type}
      data-switch={state}
      data-modules={modules}
      draggable={!isSimulation}
      aria-label={ariaLabel}
      aria-pressed={switchable ? (isSimulation ? state === 'on' : selected) : undefined}
      disabled={!switchable}
      title={`${title} · ${typeLabel}${issueText ? ` · ${issueText}` : ''}`}
      onClick={handleClick}
      onKeyDown={(event) => onDeviceKeyDown?.(event, device)}
      onDragStart={(event) => {
        if (isSimulation) return;
        event.dataTransfer.setData(MOVE_DRAG_MIME, device.id);
        event.dataTransfer.setData('text/plain', device.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStartDevice?.(device.id, modules);
        const card = event.currentTarget;
        if (event.dataTransfer.setDragImage) {
          event.dataTransfer.setDragImage(card, card.offsetWidth / 2, card.offsetHeight / 2);
        }
      }}
      onDragEnd={() => onDragEndDevice?.()}
    >
      <span className="device-accent" aria-hidden="true" />
      <span className="device-top">
        <span className="device-code">{devicePrimary(device)}</span>
        {!isSimulation && issueTone ? (
          <span className={`device-issue device-issue-${issueTone}`} aria-hidden="true">
            <WarningTriangle size={11} />
          </span>
        ) : (
          <span className="device-led" data-on={live ? 'true' : 'false'} aria-hidden="true" />
        )}
      </span>

      {device.type === 'spd' ? (
        <span className="device-window" aria-hidden="true">
          <span className="device-window-dot" data-on={live ? 'true' : 'false'} />
        </span>
      ) : (
        <span className="device-lever" aria-hidden="true">
          <span className="lever-track">
            <span className="lever-knob">
              <span className="lever-grip" />
            </span>
          </span>
        </span>
      )}

      <span className="device-bottom">
        <span className="device-rating">{meta.top}</span>
        <span className="device-sub">{subline}</span>
      </span>
    </button>
  );
}
