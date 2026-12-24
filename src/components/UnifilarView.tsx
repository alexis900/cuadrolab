import { useId, useMemo, useRef, useState } from 'react';
import { calculateCircuit, getMcbs, getRcds } from '../domain/calc';
import { analyzeSolar } from '../domain/solar';
import type {
  ContactorDevice,
  Device,
  IgaDevice,
  McbDevice,
  Project,
  RcdDevice,
  SpdDevice,
} from '../domain/types';
import { useI18n } from '../i18n';
import { mcbName, projectDisplayName } from '../i18n/display';
import {
  downloadUnifilarPng,
  downloadUnifilarSvg,
} from '../utils/exportUnifilar';
import { Download, Hierarchy } from './IconMCP';

interface UnifilarViewProps {
  project: Project;
  onGoToDesign: () => void;
}

const LEAF_W = 120;
const GROUP_GAP = 34;
const SIDE_W = 140;
const RCD_W = 124;
const PIA_W = 100;
const SPD_W = 136;
const Y_INCOMING = 36;
const Y_IGA = 60;
const H_IGA = 58;
const Y_BUS = 152;
const Y_RCD = 194;
const H_RCD = 52;
const Y_GBUS = 278;
const Y_PIA = 310;
const H_PIA = 46;
const Y_LOAD = 390;

const COLORS = {
  ink: '#1b2735',
  muted: '#677585',
  bus: '#26384b',
  iga: '#e35d1f',
  rcd: '#23698a',
  pia: '#455568',
  spd: '#b07a08',
  danger: '#c92a2a',
  contactor: '#6d5bd0',
  paper: '#fbfaf6',
};

function byPosition<T extends Device>(devices: T[]): T[] {
  return [...devices].sort((a, b) => a.rail - b.rail || a.slot - b.slot);
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

interface Group {
  rcd: RcdDevice | null;
  mcbs: McbDevice[];
}

interface GroupLayout extends Group {
  leafXs: number[];
  centerX: number;
}

export function UnifilarView({ project, onGoToDesign }: UnifilarViewProps) {
  const { locale, t, formatNumber, formatDate } = useI18n();
  const gridId = useId().replace(/:/g, '');
  const projectName = projectDisplayName(project, locale, t);
  const hasDevices = project.devices.length > 0;
  const svgRef = useRef<SVGSVGElement>(null);
  const [exporting, setExporting] = useState<'svg' | 'png' | null>(null);

  const handleExportSvg = async () => {
    if (!svgRef.current || exporting) return;
    setExporting('svg');
    try {
      await downloadUnifilarSvg(svgRef.current, projectName);
    } catch (error) {
      console.error('SVG export failed', error);
    } finally {
      setExporting(null);
    }
  };

  const handleExportPng = async () => {
    if (!svgRef.current || exporting) return;
    setExporting('png');
    try {
      await downloadUnifilarPng(svgRef.current, projectName);
    } catch (error) {
      console.error('PNG export failed', error);
    } finally {
      setExporting(null);
    }
  };

  const geometry = useMemo(() => {
    const rcds = byPosition(getRcds(project));
    const allMcbs = byPosition(getMcbs(project));
    const iga =
      byPosition(project.devices.filter((device): device is IgaDevice => device.type === 'iga'))[0] ??
      null;
    const spds = byPosition(
      project.devices.filter((device): device is SpdDevice => device.type === 'spd'),
    );
    const spd = spds[0] ?? null;
    const contactors = byPosition(
      project.devices.filter((device): device is ContactorDevice => device.type === 'contactor'),
    );

    const rcdIds = new Set(rcds.map((rcd) => rcd.id));
    const groups: Group[] = rcds
      .map((rcd) => ({ rcd, mcbs: allMcbs.filter((mcb) => mcb.rcdId === rcd.id) }))
      .filter((group) => group.mcbs.length > 0);
    const unassigned = allMcbs.filter((mcb) => !mcb.rcdId || !rcdIds.has(mcb.rcdId));
    if (unassigned.length > 0) groups.push({ rcd: null, mcbs: unassigned });

    const hasSide = spd !== null || contactors.length > 0;

    let cursor = 0;
    const localGroups: GroupLayout[] = groups.map((group) => {
      const leafXs = group.mcbs.map((_, index) => cursor + index * LEAF_W + LEAF_W / 2);
      cursor += group.mcbs.length * LEAF_W + GROUP_GAP;
      const centerX = leafXs.reduce((sum, x) => sum + x, 0) / leafXs.length;
      return { ...group, leafXs, centerX };
    });

    let contentRight = localGroups.length > 0 ? cursor - GROUP_GAP : 0;
    let sideLocalX: number | null = null;
    let igaLocalX: number;

    if (localGroups.length > 0) {
      if (hasSide) {
        sideLocalX = contentRight + 36 + SIDE_W / 2;
        contentRight = sideLocalX + SIDE_W / 2;
      }
      const branches = [
        ...localGroups.map((group) => group.centerX),
        ...(spd && sideLocalX !== null ? [sideLocalX] : []),
      ];
      igaLocalX = (Math.min(...branches) + Math.max(...branches)) / 2;
    } else {
      igaLocalX = 100;
      if (hasSide) {
        sideLocalX = 300;
        contentRight = sideLocalX + SIDE_W / 2;
      } else {
        contentRight = 200;
      }
    }

    const width = Math.max(1040, Math.ceil(Math.max(contentRight, igaLocalX + 80) + 120));
    const offsetX = (width - contentRight) / 2;
    const igaX = offsetX + igaLocalX;
    const groupsAbs = localGroups.map((group) => ({
      ...group,
      leafXs: group.leafXs.map((x) => x + offsetX),
      centerX: group.centerX + offsetX,
    }));
    const sideX = sideLocalX === null ? null : sideLocalX + offsetX;

    const branches = [
      ...groupsAbs.map((group) => group.centerX),
      ...(spd && sideX !== null ? [sideX] : []),
    ];
    let busStart = igaX;
    let busEnd = igaX;
    if (branches.length > 0) {
      busStart = Math.min(igaX, ...branches);
      busEnd = Math.max(igaX, ...branches);
    }

    const contactorTop = spd ? 330 : 194;
    const contactorHeight = 30 + contactors.length * 16;
    const hasLeaves = groupsAbs.length > 0;
    let height = hasLeaves ? 500 : 420;
    if (contactors.length > 0) {
      height = Math.max(height, contactorTop + contactorHeight + 26);
    }
    if (project.solar.enabled) height += 120;

    return {
      iga,
      spd,
      contactors,
      groups: groupsAbs,
      sideX,
      igaX,
      busStart,
      busEnd,
      width,
      height,
      hasLeaves,
      contactorTop,
      contactorHeight,
    };
  }, [project]);

  const {
    iga,
    spd,
    contactors,
    groups,
    sideX,
    igaX,
    busStart,
    busEnd,
    width,
    height,
    contactorTop,
    contactorHeight,
  } = geometry;
  const solarAnalysis = project.solar.enabled ? analyzeSolar(project.solar) : null;
  const solarY = height - 106;

  const sheetHead = (
    <header className="sheet-head">
      <div className="sheet-head-left">
        <span className="sheet-icon" aria-hidden="true">
          <Hierarchy size={20} />
        </span>
        <div>
          <p className="sheet-kicker">{projectName}</p>
          <h2>{t('rebt.sim.sheetTitle')}</h2>
        </div>
      </div>
      <div className="sheet-head-right">
        <div className="sheet-head-meta">
          <span>{formatDate(project.updatedAt, { dateStyle: 'medium' })}</span>
          <span>{t('rebt.sim.titleBlockStandardValue')}</span>
        </div>
        {hasDevices ? (
          <div className="sheet-export no-print">
            <button
              type="button"
              className="sheet-export-btn"
              onClick={handleExportSvg}
              disabled={exporting !== null}
              aria-label={t('rebt.sim.exportSvg')}
              title={t('rebt.sim.exportSvg')}
            >
              <Download size={13} />
              SVG
            </button>
            <button
              type="button"
              className="sheet-export-btn"
              onClick={handleExportPng}
              disabled={exporting !== null}
              aria-label={t('rebt.sim.exportPng')}
              title={t('rebt.sim.exportPng')}
            >
              <Download size={13} />
              PNG
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );

  if (!hasDevices) {
    return (
      <div className="schematic-view">
        <article className="drawing-sheet">
          {sheetHead}
          <div className="sheet-empty">
            <span className="sheet-empty-icon" aria-hidden="true">
              <Hierarchy size={28} />
            </span>
            <h3>{t('rebt.sim.emptyTitle')}</h3>
            <p>{t('rebt.sim.emptyBody')}</p>
            <button type="button" className="btn btn-primary" onClick={onGoToDesign}>
              {t('rebt.sim.goDesign')}
            </button>
          </div>
        </article>
      </div>
    );
  }

  const busSingle = Math.abs(busEnd - busStart) < 1;
  const busX1 = busSingle ? busStart - 22 : busStart;
  const busX2 = busSingle ? busEnd + 22 : busEnd;

  return (
    <div className="schematic-view">
      <article className="drawing-sheet">
        {sheetHead}

        <div className="diagram-scroll">
          <svg
            ref={svgRef}
            className="unifilar-svg"
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            role="img"
            aria-label={t('rebt.sim.aria', { project: projectName })}
            style={{ minWidth: Math.min(width, 1180) }}
          >
            <defs>
              <pattern id={gridId} width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e8e2d7" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect x="0" y="0" width={width} height={height} fill={COLORS.paper} />
            <rect x="0" y="0" width={width} height={height} fill={`url(#${gridId})`} />

            {/* Incoming supply */}
            <text
              x={igaX}
              y="14"
              textAnchor="middle"
              fontFamily="'Space Grotesk Variable', sans-serif"
              fontSize="11"
              fontWeight="600"
              fill={COLORS.ink}
            >
              {t('rebt.sim.incoming', {
                line: (project.supplyLine === 'overhead'
                  ? t('supply.overhead')
                  : t('supply.underground')
                ).toLowerCase(),
              })}
            </text>
            <text
              x={igaX}
              y="28"
              textAnchor="middle"
              fontFamily="'IBM Plex Mono', monospace"
              fontSize="9.5"
              fill={COLORS.muted}
            >
              {t('rebt.sim.incomingValue', {
                system: project.system === 'tri' ? t('systems.tri') : t('systems.mono'),
              })}
            </text>
            <line
              x1={igaX}
              y1={Y_INCOMING}
              x2={igaX}
              y2={Y_IGA}
              stroke={COLORS.bus}
              strokeWidth="2.2"
              strokeDasharray={iga ? undefined : '6 5'}
            />

            {/* Main breaker */}
            {iga ? (
              <g>
                <title>{t('rebt.sim.igaAria', { label: iga.label, rating: iga.rating })}</title>
                <rect
                  x={igaX - 68}
                  y={Y_IGA}
                  width="136"
                  height={H_IGA}
                  rx="8"
                  fill="#ffffff"
                  stroke={COLORS.iga}
                  strokeWidth="1.7"
                />
                <rect x={igaX - 68} y={Y_IGA} width="5" height={H_IGA} rx="2.5" fill={COLORS.iga} />
                <text
                  x={igaX - 54}
                  y={Y_IGA + 25}
                  fontFamily="'Space Grotesk Variable', sans-serif"
                  fontSize="14"
                  fontWeight="700"
                  fill={COLORS.ink}
                >
                  {iga.label}
                </text>
                <text
                  x={igaX + 54}
                  y={Y_IGA + 24}
                  textAnchor="end"
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="11"
                  fontWeight="600"
                  fill={COLORS.iga}
                >
                  {formatNumber(iga.rating)} A
                </text>
                <text
                  x={igaX - 54}
                  y={Y_IGA + 44}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="9.3"
                  fill={COLORS.muted}
                >
                  {iga.poles}P · C · {formatNumber(iga.breakingCapacity)} kA
                </text>
              </g>
            ) : (
              <g>
                <rect
                  x={igaX - 66}
                  y={Y_IGA}
                  width="132"
                  height={H_IGA}
                  rx="8"
                  fill="#fff4f2"
                  stroke={COLORS.danger}
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x={igaX}
                  y={Y_IGA + 34}
                  textAnchor="middle"
                  fontFamily="'Space Grotesk Variable', sans-serif"
                  fontSize="12.5"
                  fontWeight="700"
                  fill={COLORS.danger}
                >
                  {t('rebt.sim.missingIga')}
                </text>
              </g>
            )}

            <line
              x1={igaX}
              y1={Y_IGA + H_IGA}
              x2={igaX}
              y2={Y_BUS}
              stroke={COLORS.bus}
              strokeWidth="2.2"
            />

            {/* Solar PV generation branch */}
            {solarAnalysis ? (
              <g className="unifilar-solar">
                <path
                  d={`M 198 ${solarY + 48} H ${Math.max(220, busX1 - 28)} V ${Y_BUS} H ${busX1}`}
                  fill="none"
                  stroke={COLORS.spd}
                  strokeWidth="1.6"
                  strokeDasharray="5 3"
                />
                <circle cx={busX1} cy={Y_BUS} r="3.6" fill={COLORS.spd} />
                <rect
                  x="18"
                  y={solarY}
                  width="180"
                  height="96"
                  rx="10"
                  fill="#fff8e6"
                  stroke={COLORS.spd}
                  strokeWidth="1.4"
                />
                <text
                  x="30"
                  y={solarY + 23}
                  fontFamily="'Space Grotesk Variable', sans-serif"
                  fontSize="12.5"
                  fontWeight="700"
                  fill={COLORS.ink}
                >
                  {t('solar.block.generator')}
                </text>
                <text
                  x="30"
                  y={solarY + 43}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="9.5"
                  fill={COLORS.ink}
                >
                  {formatNumber(solarAnalysis.installedKwp, { maximumFractionDigits: 2 })} kWp
                </text>
                <text
                  x="30"
                  y={solarY + 59}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="9.5"
                  fill={COLORS.muted}
                >
                  {formatNumber(project.solar.inverterAcKw, { maximumFractionDigits: 1 })} kW AC
                </text>
                {project.solar.batteryEnabled ? (
                  <text
                    x="30"
                    y={solarY + 77}
                    fontFamily="'IBM Plex Mono', monospace"
                    fontSize="9"
                    fill={COLORS.muted}
                  >
                    {t('solar.block.battery')} · {formatNumber(project.solar.batteryCapacityKwh, { maximumFractionDigits: 1 })} kWh
                  </text>
                ) : (
                  <text
                    x="30"
                    y={solarY + 77}
                    fontFamily="'IBM Plex Mono', monospace"
                    fontSize="9"
                    fill={COLORS.muted}
                  >
                    {t('solar.title')}
                  </text>
                )}
              </g>
            ) : null}

            {/* Main busbar */}
            <line
              x1={busX1}
              y1={Y_BUS}
              x2={busX2}
              y2={Y_BUS}
              stroke={COLORS.bus}
              strokeWidth="3"
              strokeLinecap="round"
            />
            <circle cx={igaX} cy={Y_BUS} r="4" fill={COLORS.bus} />
            {[...groups.map((group) => group.centerX), ...(spd && sideX !== null ? [sideX] : [])].map(
              (x, index) => (
                <circle key={`junction-${index}`} cx={x} cy={Y_BUS} r="3.6" fill={COLORS.bus} />
              ),
            )}

            {/* RCD groups and circuits */}
            {groups.map((group, groupIndex) => {
              const isUnassigned = group.rcd === null;
              const groupColor = isUnassigned ? COLORS.danger : COLORS.rcd;
              const branchDash = isUnassigned ? '6 5' : undefined;
              const firstX = group.leafXs[0] ?? group.centerX;
              const lastX = group.leafXs[group.leafXs.length - 1] ?? group.centerX;

              return (
                <g key={group.rcd?.id ?? `unassigned-${groupIndex}`}>
                  <line
                    x1={group.centerX}
                    y1={Y_BUS}
                    x2={group.centerX}
                    y2={Y_RCD}
                    stroke={COLORS.bus}
                    strokeWidth="2"
                    strokeDasharray={branchDash}
                  />

                  {group.rcd ? (
                    <g>
                      <title>
                        {t('rebt.sim.rcdAria', {
                          label: group.rcd.label,
                          rating: group.rcd.rating,
                          sensitivity: group.rcd.sensitivity,
                        })}
                      </title>
                      <rect
                        x={group.centerX - RCD_W / 2}
                        y={Y_RCD}
                        width={RCD_W}
                        height={H_RCD}
                        rx="8"
                        fill="#ffffff"
                        stroke={COLORS.rcd}
                        strokeWidth="1.6"
                      />
                      <rect
                        x={group.centerX - RCD_W / 2}
                        y={Y_RCD}
                        width="5"
                        height={H_RCD}
                        rx="2.5"
                        fill={COLORS.rcd}
                      />
                      <text
                        x={group.centerX - RCD_W / 2 + 14}
                        y={Y_RCD + 22}
                        fontFamily="'Space Grotesk Variable', sans-serif"
                        fontSize="13"
                        fontWeight="700"
                        fill={COLORS.ink}
                      >
                        {group.rcd.label}
                      </text>
                      <text
                        x={group.centerX - RCD_W / 2 + 14}
                        y={Y_RCD + 39}
                        fontFamily="'IBM Plex Mono', monospace"
                        fontSize="9.4"
                        fill={COLORS.muted}
                      >
                        {formatNumber(group.rcd.rating)} A · {group.rcd.sensitivity} mA ·{' '}
                        {group.rcd.rcdType}
                      </text>
                    </g>
                  ) : (
                    <g>
                      <rect
                        x={group.centerX - RCD_W / 2}
                        y={Y_RCD}
                        width={RCD_W}
                        height={H_RCD}
                        rx="8"
                        fill="#fff4f2"
                        stroke={COLORS.danger}
                        strokeWidth="1.5"
                        strokeDasharray="6 4"
                      />
                      <text
                        x={group.centerX}
                        y={Y_RCD + 31}
                        textAnchor="middle"
                        fontFamily="'Space Grotesk Variable', sans-serif"
                        fontSize="12"
                        fontWeight="700"
                        fill={COLORS.danger}
                      >
                        {t('rebt.sim.noRcd')}
                      </text>
                    </g>
                  )}

                  <line
                    x1={group.centerX}
                    y1={Y_RCD + H_RCD}
                    x2={group.centerX}
                    y2={Y_GBUS}
                    stroke={groupColor}
                    strokeWidth="2"
                    strokeDasharray={branchDash}
                  />
                  <line
                    x1={firstX}
                    y1={Y_GBUS}
                    x2={lastX}
                    y2={Y_GBUS}
                    stroke={groupColor}
                    strokeWidth="2"
                    strokeDasharray={branchDash}
                  />

                  {group.mcbs.map((mcb, index) => {
                    const leafX = group.leafXs[index]!;
                    const name = mcbName(mcb, locale, t);
                    const calc = calculateCircuit(mcb);
                    const ok =
                      calc.current <= mcb.rating + 0.001 &&
                      mcb.rating <= calc.ampacity + 0.001 &&
                      calc.dropPercent <= calc.dropLimitPercent + 0.001;
                    const stroke = isUnassigned || !ok ? COLORS.danger : COLORS.pia;
                    return (
                      <g key={mcb.id}>
                        <title>{`${mcb.code} · ${name}`}</title>
                        <line
                          x1={leafX}
                          y1={Y_GBUS}
                          x2={leafX}
                          y2={Y_PIA}
                          stroke={groupColor}
                          strokeWidth="2"
                          strokeDasharray={branchDash}
                        />
                        <circle cx={leafX} cy={Y_GBUS} r="2.8" fill={groupColor} />
                        <rect
                          x={leafX - PIA_W / 2}
                          y={Y_PIA}
                          width={PIA_W}
                          height={H_PIA}
                          rx="7"
                          fill="#ffffff"
                          stroke={stroke}
                          strokeWidth="1.5"
                        />
                        <rect
                          x={leafX - PIA_W / 2}
                          y={Y_PIA}
                          width="4"
                          height={H_PIA}
                          rx="2"
                          fill={stroke}
                        />
                        <text
                          x={leafX - PIA_W / 2 + 12}
                          y={Y_PIA + 20}
                          fontFamily="'IBM Plex Mono', monospace"
                          fontSize="11"
                          fontWeight="600"
                          fill={COLORS.ink}
                        >
                          {mcb.code} · {formatNumber(mcb.rating)} A
                        </text>
                        <text
                          x={leafX - PIA_W / 2 + 12}
                          y={Y_PIA + 35}
                          fontFamily="'IBM Plex Mono', monospace"
                          fontSize="8.7"
                          fill={COLORS.muted}
                        >
                          {mcb.curve} · {formatNumber(mcb.section)} mm²
                        </text>
                        <line
                          x1={leafX}
                          y1={Y_PIA + H_PIA}
                          x2={leafX}
                          y2={Y_LOAD - 7}
                          stroke={COLORS.bus}
                          strokeWidth="2"
                        />
                        <circle
                          cx={leafX}
                          cy={Y_LOAD}
                          r="7"
                          fill={COLORS.paper}
                          stroke={COLORS.ink}
                          strokeWidth="1.7"
                        />
                        <circle cx={leafX} cy={Y_LOAD} r="2.4" fill={COLORS.ink} />
                        <text
                          x={leafX}
                          y={Y_LOAD + 26}
                          textAnchor="middle"
                          fontFamily="'Space Grotesk Variable', sans-serif"
                          fontSize="11"
                          fontWeight="600"
                          fill={COLORS.ink}
                        >
                          {truncate(name, 18)}
                        </text>
                        <text
                          x={leafX}
                          y={Y_LOAD + 41}
                          textAnchor="middle"
                          fontFamily="'IBM Plex Mono', monospace"
                          fontSize="9.2"
                          fill={COLORS.muted}
                        >
                          {formatNumber(mcb.power, { maximumFractionDigits: 0 })} W ·{' '}
                          {formatNumber(mcb.length)} m
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Surge protective device */}
            {spd && sideX !== null ? (
              <g>
                <title>{t('rebt.sim.spd')}</title>
                <line
                  x1={sideX}
                  y1={Y_BUS}
                  x2={sideX}
                  y2={Y_RCD}
                  stroke={COLORS.bus}
                  strokeWidth="2"
                />
                <rect
                  x={sideX - SPD_W / 2}
                  y={Y_RCD}
                  width={SPD_W}
                  height="64"
                  rx="8"
                  fill="#ffffff"
                  stroke={COLORS.spd}
                  strokeWidth="1.6"
                />
                <rect
                  x={sideX - SPD_W / 2}
                  y={Y_RCD}
                  width="5"
                  height="64"
                  rx="2.5"
                  fill={COLORS.spd}
                />
                <text
                  x={sideX - SPD_W / 2 + 13}
                  y={Y_RCD + 20}
                  fontFamily="'Space Grotesk Variable', sans-serif"
                  fontSize="13"
                  fontWeight="700"
                  fill={COLORS.ink}
                >
                  {spd.label}
                </text>
                <text
                  x={sideX - SPD_W / 2 + 13}
                  y={Y_RCD + 37}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="8.8"
                  fill={COLORS.muted}
                >
                  T2 · Uc {formatNumber(spd.uc)} V · {spd.poles}P
                </text>
                <text
                  x={sideX - SPD_W / 2 + 13}
                  y={Y_RCD + 52}
                  fontFamily="'IBM Plex Mono', monospace"
                  fontSize="8.8"
                  fill={COLORS.muted}
                >
                  Imax {formatNumber(spd.imax)} kA · Up {formatNumber(spd.up)} kV
                </text>
                <line
                  x1={sideX}
                  y1={Y_RCD + 64}
                  x2={sideX}
                  y2="282"
                  stroke={COLORS.bus}
                  strokeWidth="2"
                />
                <line x1={sideX - 14} y1="282" x2={sideX + 14} y2="282" stroke={COLORS.bus} strokeWidth="2.4" />
                <line x1={sideX - 9} y1="289" x2={sideX + 9} y2="289" stroke={COLORS.bus} strokeWidth="2.4" />
                <line x1={sideX - 4} y1="296" x2={sideX + 4} y2="296" stroke={COLORS.bus} strokeWidth="2.4" />
              </g>
            ) : null}

            {/* Control devices (not in the power path) */}
            {contactors.length > 0 && sideX !== null ? (
              <g>
                <title>{t('rebt.sim.contactorNote')}</title>
                <rect
                  x={sideX - SPD_W / 2}
                  y={contactorTop}
                  width={SPD_W}
                  height={contactorHeight}
                  rx="8"
                  fill="#f6f3ff"
                  stroke={COLORS.contactor}
                  strokeWidth="1.4"
                  strokeDasharray="5 4"
                />
                <text
                  x={sideX - SPD_W / 2 + 12}
                  y={contactorTop + 19}
                  fontFamily="'Space Grotesk Variable', sans-serif"
                  fontSize="10.5"
                  fontWeight="700"
                  fill={COLORS.contactor}
                >
                  {t('rebt.sim.contactorBlock')}
                </text>
                {contactors.map((contactor, index) => (
                  <text
                    key={contactor.id}
                    x={sideX - SPD_W / 2 + 12}
                    y={contactorTop + 37 + index * 16}
                    fontFamily="'IBM Plex Mono', monospace"
                    fontSize="9.4"
                    fill={COLORS.ink}
                  >
                    {contactor.label} · {formatNumber(contactor.rating)} A · {contactor.poles}P
                  </text>
                ))}
              </g>
            ) : null}
          </svg>
        </div>

        <div className="sheet-legend">
          <span className="sheet-legend-title">{t('rebt.sim.legend')}</span>
          <span className="legend-item">
            <span className="legend-swatch legend-line" aria-hidden="true" />
            {t('rebt.sim.legendLine')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-block" aria-hidden="true" />
            {t('rebt.sim.legendProtection')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-load" aria-hidden="true" />
            {t('rebt.sim.legendLoad')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch legend-earth" aria-hidden="true" />
            {t('rebt.sim.legendGround')}
          </span>
        </div>

        <footer className="sheet-footer">
          <div className="title-block">
            <div className="title-cell title-cell-wide">
              <span>{t('rebt.sim.titleBlockProject')}</span>
              <strong>{projectName}</strong>
            </div>
            <div className="title-cell">
              <span>{t('rebt.sim.titleBlockSheet')}</span>
              <strong>{t('rebt.sim.titleBlockSheetValue')}</strong>
            </div>
            <div className="title-cell">
              <span>{t('rebt.sim.titleBlockDate')}</span>
              <strong>{formatDate(project.updatedAt, { dateStyle: 'medium' })}</strong>
            </div>
            <div className="title-cell">
              <span>{t('rebt.sim.titleBlockStandard')}</span>
              <strong>{t('rebt.sim.titleBlockStandardValue')}</strong>
            </div>
            <div className="title-cell">
              <span>{t('rebt.sim.titleBlockScale')}</span>
              <strong>{t('rebt.sim.titleBlockScaleValue')}</strong>
            </div>
          </div>
          <p className="sheet-notes">
            <strong>{t('rebt.sim.notesTitle')}:</strong> {t('rebt.sim.notes')}
          </p>
        </footer>
      </article>
    </div>
  );
}
