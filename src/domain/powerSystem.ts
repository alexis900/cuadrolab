import { getMcbs } from './calc';
import { COPPER_GAMMA, nominalVoltage } from './rebt';
import type { Curve, EarthingScheme, Project, Section } from './types';

/**
 * Short-circuit, protective conductor and earth electrode helpers.
 *
 * Scope: orientative low-voltage checks under RD 842/2002 (REBT), ITC-BT-08
 * (earthing schemes), ITC-BT-18 (protective conductors and electrodes),
 * ITC-BT-22 (overcurrent protection) and ITC-BT-24 (indirect contact). The
 * estimates assume a simplified source impedance and copper conductors; they do
 * not replace the utility's short-circuit data, manufacturer curves or a
 * measured earth resistance.
 */

export const EARTHING_SCHEMES: readonly EarthingScheme[] = ['TT', 'TN-S'];

export const POWER_SETTINGS_DEFAULTS = {
  supplyShortCircuitKa: 4.5,
  earthingScheme: 'TT' as EarthingScheme,
  earthConductorSection: 10 as Section,
  earthResistivityOhmM: 50,
  earthRodLengthM: 2,
  earthRodCount: 1,
} as const;

/** Diameter of a standard vertical copper/steel earth rod (m). */
export const EARTH_ROD_DIAMETER_M = 0.016;
/** Practical target for a TT electrode, widely used as a design guideline (Ω). */
export const RECOMMENDED_EARTH_RESISTANCE_OHM = 37;
/** Maximum touch voltage used by ITC-BT-24 for TT systems (V). */
export const EARTH_CONTACT_VOLTAGE_LIMIT = 50;
/** Instantaneous magnetic trip multiples for domestic MCB curves. */
export const MAGNETIC_TRIP_FACTOR: Record<Curve, number> = { B: 5, C: 10, D: 20 };

/**
 * Minimum protective conductor section for a phase conductor (ITC-BT-18,
 * table 1, copper): PE = S for S ≤ 16 mm², 16 mm² for 16 < S ≤ 35 mm² and
 * S/2 above 35 mm². The selectable range ends at 25 mm².
 */
export function peSectionForPhase(section: Section): Section {
  if (section <= 16) return section;
  if (section <= 35) return 16;
  return 25;
}

/**
 * Estimates the resistance of vertical earth rods using the standard
 * `R = ρ / (2πL) · ln(4L/d)` expression. Multiple rods are reduced by a
 * conservative parallel efficiency factor (85 % for two, capped at 90 %).
 */
export function estimateEarthResistance(
  resistivityOhmM: number,
  rodLengthM: number,
  rodCount: number,
): number {
  const length = Math.max(0.5, rodLengthM);
  const count = Math.max(1, Math.round(rodCount));
  const single =
    (resistivityOhmM / (2 * Math.PI * length)) *
    Math.log((4 * length) / EARTH_ROD_DIAMETER_M);
  if (!Number.isFinite(single) || single <= 0) return 0;
  const efficiency = count === 1 ? 1 : Math.min(0.9, 0.75 + 0.05 * count);
  return single / (count * efficiency);
}

export interface CircuitFaultInfo {
  deviceId: string;
  code: string;
  /** Minimum short-circuit current at the circuit end (kA). */
  ikEndKa: number;
  /** Instantaneous magnetic trip threshold of the MCB (A). */
  magneticThresholdA: number;
  magneticOk: boolean;
}

export interface ShortCircuitAnalysis {
  ikOriginKa: number;
  ikOriginA: number;
  /** Source impedance at the origin referred to a phase-to-neutral fault (Ω). */
  sourceImpedanceOhm: number;
  circuits: CircuitFaultInfo[];
  minIkEndKa: number | null;
  magneticFailures: CircuitFaultInfo[];
}

/**
 * Estimates the prospective short-circuit current at the origin from the
 * project setting and the phase-neutral / three-phase fault current at the end
 * of every circuit, accounting for the cable impedance (copper, γ = 56).
 */
export function analyzeShortCircuit(project: Project): ShortCircuitAnalysis {
  const ikOriginKa = Math.max(0.05, project.supplyShortCircuitKa);
  const ikOriginA = ikOriginKa * 1000;
  const sourceImpedanceOhm = nominalVoltage('mono') / ikOriginA;

  const circuits = getMcbs(project).map<CircuitFaultInfo>((mcb) => {
    const lineResistance = mcb.length / (COPPER_GAMMA * mcb.section);
    const faultCurrentA =
      mcb.phaseSystem === 'tri'
        ? nominalVoltage('tri') / (Math.sqrt(3) * (sourceImpedanceOhm + lineResistance))
        : nominalVoltage('mono') / (sourceImpedanceOhm + 2 * lineResistance);
    const magneticThresholdA = MAGNETIC_TRIP_FACTOR[mcb.curve] * mcb.rating;
    return {
      deviceId: mcb.id,
      code: mcb.code,
      ikEndKa: faultCurrentA / 1000,
      magneticThresholdA,
      magneticOk: faultCurrentA + 0.01 >= magneticThresholdA,
    };
  });

  const magneticFailures = circuits.filter((circuit) => !circuit.magneticOk);
  const minIkEndKa =
    circuits.length > 0 ? Math.min(...circuits.map((circuit) => circuit.ikEndKa)) : null;

  return {
    ikOriginKa,
    ikOriginA,
    sourceImpedanceOhm,
    circuits,
    minIkEndKa,
    magneticFailures,
  };
}
