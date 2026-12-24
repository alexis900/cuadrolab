import type { RefObject } from 'react';
import { analyzeSolar } from '../domain/solar';
import type { Project } from '../domain/types';
import { useI18n } from '../i18n';
import { projectDisplayName } from '../i18n/display';

interface SolarDiagramProps {
  project: Project;
  svgRef?: RefObject<SVGSVGElement | null>;
}

const COLORS = {
  ink: '#1b2735',
  muted: '#677585',
  amber: '#b07a08',
  amberSoft: '#fff6df',
  teal: '#23698a',
  tealSoft: '#e6f4f8',
  line: '#d9d2c5',
  paper: '#fbfaf6',
  green: '#2f7d52',
  greenSoft: '#e8f4ed',
};

/** Self-contained SVG schema of the PV installation, used on screen and for export. */
export function SolarDiagram({ project, svgRef }: SolarDiagramProps) {
  const { t, formatNumber, locale } = useI18n();
  const solar = project.solar;
  const analysis = analyzeSolar(solar);
  const battery = solar.batteryEnabled;
  const nodes = battery
    ? [
        { key: 'gen' },
        { key: 'dc' },
        { key: 'inv' },
        { key: 'bat' },
        { key: 'ac' },
        { key: 'panel' },
        { key: 'grid' },
      ]
    : [
        { key: 'gen' },
        { key: 'dc' },
        { key: 'inv' },
        { key: 'ac' },
        { key: 'panel' },
        { key: 'grid' },
      ];
  const width = Math.max(980, nodes.length * 152);
  const gap = (width - 36) / nodes.length;
  const boxW = Math.min(134, gap - 14);
  const y = 50;
  const boxH = 104;
  const fmt = (value: number, decimals = 0) =>
    formatNumber(value, { maximumFractionDigits: decimals });

  const nodeLabel = (key: string) => {
    switch (key) {
      case 'gen':
        return {
          title: t('solar.block.generator'),
          line1: `${fmt(analysis.installedKwp, 2)} kWp`,
          line2: t('solar.caption.modules', { count: analysis.totalModules }),
          fill: COLORS.amberSoft,
          stroke: COLORS.amber,
        };
      case 'dc':
        return {
          title: t('solar.block.dc'),
          line1: `${fmt(solar.dcIsolatorCurrentA)} A · ${fmt(solar.dcFuseRatingA)} A`,
          line2: `DPS ${fmt(solar.dcSpdImaxKa)} kA`,
          fill: COLORS.amberSoft,
          stroke: COLORS.amber,
        };
      case 'inv':
        return {
          title: t('solar.block.inverter'),
          line1: `${fmt(solar.inverterAcKw, 1)} kW`,
          line2: `${fmt(analysis.acCurrent, 1)} A AC`,
          fill: COLORS.tealSoft,
          stroke: COLORS.teal,
        };
      case 'bat':
        return {
          title: t('solar.block.battery'),
          line1: `${fmt(solar.batteryCapacityKwh, 1)} kWh`,
          line2: `${fmt(solar.batteryEfficiencyPercent)} % · ${fmt(solar.batteryCycles)}`,
          fill: COLORS.greenSoft,
          stroke: COLORS.green,
        };
      case 'ac':
        return {
          title: t('solar.block.ac'),
          line1: `${fmt(solar.acBreakerRatingA)} A`,
          line2: 'anti-islanding',
          fill: COLORS.tealSoft,
          stroke: COLORS.teal,
        };
      case 'panel':
        return {
          title: t('solar.block.panel'),
          line1: t('solar.block.panelValue'),
          line2: '',
          fill: '#f2efe8',
          stroke: COLORS.line,
        };
      default:
        return {
          title: t('solar.block.grid'),
          line1: t('solar.block.gridValue'),
          line2: '',
          fill: '#f2efe8',
          stroke: COLORS.line,
        };
    }
  };

  return (
    <svg
      ref={svgRef}
      className="solar-diagram-svg"
      viewBox={`0 0 ${width} 230`}
      role="img"
      aria-label={`${t('solar.section.system')} · ${projectDisplayName(project, locale, t)}`}
    >
      <rect x="0" y="0" width={width} height="230" fill={COLORS.paper} />
      <text
        x="18"
        y="26"
        fontFamily="'Space Grotesk Variable', sans-serif"
        fontSize="14"
        fontWeight="700"
        fill={COLORS.ink}
      >
        {t('solar.title')}
      </text>
      <text
        x={width - 18}
        y="26"
        textAnchor="end"
        fontFamily="'IBM Plex Mono', monospace"
        fontSize="10"
        fill={COLORS.muted}
      >
        {projectDisplayName(project, locale, t)}
      </text>
      {nodes.map((node, index) => {
        const info = nodeLabel(node.key);
        const x = 18 + index * gap + (gap - boxW) / 2;
        const centerX = x + boxW / 2;
        const shortLine1 = info.line1.length > 22 ? `${info.line1.slice(0, 21)}…` : info.line1;
        return (
          <g key={node.key}>
            {index > 0 ? (
              <g>
                <line
                  x1={x - 16}
                  y1={y + boxH / 2}
                  x2={x - 2}
                  y2={y + boxH / 2}
                  stroke={COLORS.muted}
                  strokeWidth="1.6"
                />
                <path
                  d={`M ${x - 2} ${y + boxH / 2} l -6 -4 v 8 z`}
                  fill={COLORS.muted}
                />
              </g>
            ) : null}
            <rect
              x={x}
              y={y}
              width={boxW}
              height={boxH}
              rx="12"
              fill={info.fill}
              stroke={info.stroke}
              strokeWidth="1.4"
            />
            <text
              x={centerX}
              y={y + 25}
              textAnchor="middle"
              fontFamily="'Space Grotesk Variable', sans-serif"
              fontSize="11.5"
              fontWeight="700"
              fill={COLORS.ink}
            >
              {info.title}
            </text>
            <text
              x={centerX}
              y={y + 49}
              textAnchor="middle"
              fontFamily="'IBM Plex Mono', monospace"
              fontSize="10.2"
              fontWeight="600"
              fill={COLORS.ink}
            >
              {shortLine1}
            </text>
            {info.line2 ? (
              <text
                x={centerX}
                y={y + 69}
                textAnchor="middle"
                fontFamily="'IBM Plex Mono', monospace"
                fontSize="8.8"
                fill={COLORS.muted}
              >
                {info.line2}
              </text>
            ) : null}
          </g>
        );
      })}
      <text
        x="18"
        y="196"
        fontFamily="'IBM Plex Mono', monospace"
        fontSize="9.5"
        fill={COLORS.muted}
      >
        {t('solar.unit.kwhYear', { value: fmt(analysis.annualProductionKwh) })} ·{' '}
        {fmt(analysis.installedKwp, 2)} kWp · {fmt(analysis.dcAcRatio, 2)} DC/AC
      </text>
    </svg>
  );
}
