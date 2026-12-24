import {
  demandCurrent,
  freeModules,
  getCircuits,
  requiredRcdCount,
  rcdsWithCircuitCount,
  totalPower,
  usedModules,
} from './calc';
import {
  EARTH_CONTACT_VOLTAGE_LIMIT,
  RECOMMENDED_EARTH_RESISTANCE_OHM,
  analyzeShortCircuit,
  estimateEarthResistance,
  peSectionForPhase,
} from './powerSystem';
import {
  CHECK_STANDARDS,
  DWELLING_MIN_IGA,
  DWELLING_MIN_POWER,
  DWELLING_REQUIRED_CODES,
  MAX_CIRCUITS_PER_RCD,
  MIN_BREAKING_CAPACITY,
  MIN_IK,
  MIN_IP,
  ikNumber,
  ipNumber,
  standardCircuitForCode,
} from './rebt';
import type {
  Analysis,
  CheckCategory,
  CheckResult,
  CheckStatus,
  CircuitCalculation,
  Device,
  IgaDevice,
  McbDevice,
  ParamValue,
  Project,
  RcdDevice,
  SpdDevice,
} from './types';

const EPSILON = 0.001;

interface CheckDraft {
  id: string;
  category: CheckCategory;
  status: CheckStatus;
  standard: string;
  variant?: string;
  params?: Record<string, ParamValue>;
  deviceIds?: string[];
}

function byPosition<T extends Device>(devices: T[]): T[] {
  return [...devices].sort((a, b) => a.rail - b.rail || a.slot - b.slot);
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function circuitCodes(circuits: CircuitCalculation[]): string[] {
  return circuits.map((circuit) => circuit.code);
}

function mcbCodes(mcbs: McbDevice[]): string[] {
  return mcbs.map((mcb) => mcb.code);
}

/**
 * REBT compliance engine. It evaluates the prototype against a curated subset
 * of RD 842/2002 (REBT) and ITC-BT instructions: general panel devices, RCD
 * grouping, circuit protection, voltage drop, enclosure and location.
 */
export function analyzeProject(project: Project): Analysis {
  const allDevices = byPosition(project.devices);
  const igas = allDevices.filter((device): device is IgaDevice => device.type === 'iga');
  const rcds = allDevices.filter((device): device is RcdDevice => device.type === 'rcd');
  const mcbs = allDevices.filter((device): device is McbDevice => device.type === 'mcb');
  const spds = allDevices.filter((device): device is SpdDevice => device.type === 'spd');
  const contactors = allDevices.filter((device) => device.type === 'contactor');
  const iga = igas[0] ?? null;
  const spd = spds[0] ?? null;

  const circuits = getCircuits(project);
  const total = totalPower(project);
  const demand = demandCurrent(project);
  const used = usedModules(project);
  const free = freeModules(project);
  const isDwelling = project.installation === 'dwelling';
  const shortCircuit = analyzeShortCircuit(project);
  const earthResistance = estimateEarthResistance(
    project.earthResistivityOhmM,
    project.earthRodLengthM,
    project.earthRodCount,
  );

  const checks: CheckResult[] = [];
  const add = (draft: CheckDraft): void => {
    checks.push({
      id: draft.id,
      category: draft.category,
      status: draft.status,
      standard: draft.standard,
      ...(draft.variant ? { variant: draft.variant } : {}),
      params: draft.params ?? {},
      deviceIds: unique(draft.deviceIds ?? []),
    });
  };

  /* ---------------------------------------------------------------- Panel */

  if (!iga) {
    add({
      id: 'iga.present',
      category: 'panel',
      status: 'fail',
      standard: CHECK_STANDARDS.igaPresent,
    });
  } else if (igas.length > 1) {
    add({
      id: 'iga.present',
      category: 'panel',
      status: 'warn',
      standard: CHECK_STANDARDS.igaPresent,
      params: { count: igas.length },
      deviceIds: igas.map((item) => item.id),
    });
  } else {
    add({
      id: 'iga.present',
      category: 'panel',
      status: 'pass',
      standard: CHECK_STANDARDS.igaPresent,
      params: { rating: iga.rating },
      deviceIds: [iga.id],
    });
  }

  if (iga) {
    const minimum = isDwelling ? DWELLING_MIN_IGA[project.grade] : 0;
    const required = Math.max(minimum, demand);
    add({
      id: 'iga.rating',
      category: 'panel',
      status: iga.rating + EPSILON < required ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.igaRating,
      params: { rating: iga.rating, required, demand },
      deviceIds: [iga.id],
    });

    const requiredBreaking = Math.max(MIN_BREAKING_CAPACITY, project.supplyShortCircuitKa);
    add({
      id: 'iga.breakingCapacity',
      category: 'panel',
      status: iga.breakingCapacity + EPSILON < requiredBreaking ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.igaBreaking,
      params: {
        value: iga.breakingCapacity,
        minimum: MIN_BREAKING_CAPACITY,
        ik: project.supplyShortCircuitKa,
      },
      deviceIds: [iga.id],
    });
  }

  if (rcds.length === 0) {
    add({
      id: 'rcd.present',
      category: 'panel',
      status: 'fail',
      standard: CHECK_STANDARDS.rcdPresent,
    });
  } else {
    add({
      id: 'rcd.present',
      category: 'panel',
      status: 'pass',
      standard: CHECK_STANDARDS.rcdPresent,
      params: { count: rcds.length },
      deviceIds: rcds.map((rcd) => rcd.id),
    });
  }

  if (circuits.length > 0) {
    const rcdIds = new Set(rcds.map((rcd) => rcd.id));
    const unprotected = mcbs.filter((mcb) => !mcb.rcdId || !rcdIds.has(mcb.rcdId));
    if (unprotected.length > 0) {
      add({
        id: 'rcd.coverage',
        category: 'panel',
        status: 'fail',
        standard: CHECK_STANDARDS.rcdCoverage,
        params: { circuits: mcbCodes(unprotected) },
        deviceIds: unprotected.map((mcb) => mcb.id),
      });
    } else {
      add({
        id: 'rcd.coverage',
        category: 'panel',
        status: 'pass',
        standard: CHECK_STANDARDS.rcdCoverage,
        params: { count: circuits.length },
      });
    }
  }

  if (isDwelling && rcds.length > 0 && circuits.length > 0) {
    const groups = rcdsWithCircuitCount(project);
    const overloaded = groups.filter((group) => group.count > MAX_CIRCUITS_PER_RCD);
    const maxUsed = Math.max(...groups.map((group) => group.count));
    if (overloaded.length > 0) {
      add({
        id: 'rcd.maxCircuits',
        category: 'panel',
        status: 'fail',
        standard: CHECK_STANDARDS.rcdMaxCircuits,
        params: {
          max: MAX_CIRCUITS_PER_RCD,
          rcds: overloaded.map((group) => `${group.rcd.label}: ${group.count}`),
        },
        deviceIds: overloaded.map((group) => group.rcd.id),
      });
    } else {
      add({
        id: 'rcd.maxCircuits',
        category: 'panel',
        status: 'pass',
        standard: CHECK_STANDARDS.rcdMaxCircuits,
        params: { max: MAX_CIRCUITS_PER_RCD, maxUsed },
      });
    }
  }

  if (rcds.length > 0) {
    if (isDwelling) {
      const wrong = rcds.filter((rcd) => rcd.sensitivity !== 30);
      add({
        id: 'rcd.sensitivity',
        category: 'panel',
        status: wrong.length > 0 ? 'fail' : 'pass',
        standard: CHECK_STANDARDS.rcdSensitivity,
        variant: 'Dwelling',
        params: {
          max: 30,
          rcds: wrong.map((rcd) => `${rcd.label} (${rcd.sensitivity} mA)`),
        },
        deviceIds: wrong.map((rcd) => rcd.id),
      });
    } else {
      const hasHighSensitivity = rcds.some((rcd) => rcd.sensitivity <= 30);
      add({
        id: 'rcd.sensitivity',
        category: 'panel',
        status: hasHighSensitivity ? 'pass' : 'warn',
        standard: CHECK_STANDARDS.rcdSensitivity,
        variant: 'Local',
        params: {
          min: hasHighSensitivity
            ? Math.min(...rcds.map((rcd) => rcd.sensitivity))
            : 30,
        },
        deviceIds: hasHighSensitivity ? [] : rcds.map((rcd) => rcd.id),
      });
    }
  }

  if (iga && rcds.length > 0) {
    const low = rcds.filter((rcd) => rcd.rating < iga.rating);
    add({
      id: 'rcd.rating',
      category: 'panel',
      status: low.length > 0 ? 'fail' : 'pass',
      standard: isDwelling ? CHECK_STANDARDS.rcdRating : CHECK_STANDARDS.rcdRatingGeneral,
      params: {
        iga: iga.rating,
        minRcd: Math.min(...rcds.map((rcd) => rcd.rating)),
        rcds: low.map((rcd) => `${rcd.label} (${rcd.rating} A)`),
      },
      deviceIds: low.map((rcd) => rcd.id),
    });
  }

  if (spd) {
    add({
      id: 'spd.required',
      category: 'panel',
      status: 'pass',
      standard: CHECK_STANDARDS.spd,
      params: { label: spd.label },
      deviceIds: [spd.id],
    });
  } else if (project.supplyLine === 'overhead') {
    add({
      id: 'spd.required',
      category: 'panel',
      status: 'fail',
      standard: CHECK_STANDARDS.spd,
    });
  } else {
    add({
      id: 'spd.required',
      category: 'panel',
      status: 'pass',
      standard: CHECK_STANDARDS.spd,
      variant: 'NotRequired',
    });
  }

  if (isDwelling) {
    const present = new Set(mcbs.map((mcb) => mcb.code.trim().toUpperCase()));
    const missing = DWELLING_REQUIRED_CODES.filter((code) => !present.has(code));
    add({
      id: 'dwelling.circuits',
      category: 'panel',
      status: missing.length > 0 ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.dwellingCircuits,
      params: missing.length > 0 ? { circuits: [...missing] } : {},
    });

    const minimum = DWELLING_MIN_POWER[project.grade];
    add({
      id: 'dwelling.power',
      category: 'panel',
      status: total + 0.01 < minimum ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.dwellingPower,
      params: { total, min: minimum, grade: `@grades.${project.grade}` },
    });
  }

  /* ------------------------------------------------- Short-circuit checks */

  if (mcbs.length > 0) {
    const offending = mcbs.filter(
      (mcb) => mcb.breakingCapacity + EPSILON < project.supplyShortCircuitKa,
    );
    if (offending.length > 0) {
      add({
        id: 'shortCircuit.mcbBreaking',
        category: 'panel',
        status: 'fail',
        standard: CHECK_STANDARDS.mcbBreaking,
        params: {
          circuits: mcbCodes(offending),
          minBreaking: Math.min(...offending.map((mcb) => mcb.breakingCapacity)),
          ik: project.supplyShortCircuitKa,
        },
        deviceIds: offending.map((mcb) => mcb.id),
      });
    } else {
      add({
        id: 'shortCircuit.mcbBreaking',
        category: 'panel',
        status: 'pass',
        standard: CHECK_STANDARDS.mcbBreaking,
        params: {
          count: mcbs.length,
          minBreaking: Math.min(...mcbs.map((mcb) => mcb.breakingCapacity)),
          ik: project.supplyShortCircuitKa,
        },
      });
    }
  }

  if (circuits.length > 0) {
    const failures = shortCircuit.magneticFailures;
    if (failures.length > 0) {
      const worst = failures.reduce((currentWorst, item) =>
        item.ikEndKa < currentWorst.ikEndKa ? item : currentWorst,
      );
      add({
        id: 'shortCircuit.magneticTrip',
        category: 'panel',
        status: 'warn',
        standard: CHECK_STANDARDS.magneticTrip,
        params: {
          circuits: failures.map((item) => item.code),
          minIk: Math.round(worst.ikEndKa * 100) / 100,
          minThreshold: Math.min(...failures.map((item) => item.magneticThresholdA)),
        },
        deviceIds: failures.map((item) => item.deviceId),
      });
    } else {
      const worst = shortCircuit.circuits.reduce((currentWorst, item) =>
        item.ikEndKa < currentWorst.ikEndKa ? item : currentWorst,
      );
      add({
        id: 'shortCircuit.magneticTrip',
        category: 'panel',
        status: 'pass',
        standard: CHECK_STANDARDS.magneticTrip,
        params: {
          minIk: Math.round(worst.ikEndKa * 100) / 100,
          minCode: worst.code,
          minThreshold: worst.magneticThresholdA,
        },
      });
    }
  }

  if (iga && mcbs.length > 0) {
    const maxMcb = Math.max(...mcbs.map((mcb) => mcb.rating));
    const maxMcbEntry = mcbs.find((mcb) => mcb.rating === maxMcb);
    const selective = iga.rating + EPSILON >= maxMcb;
    add({
      id: 'shortCircuit.selectivity',
      category: 'panel',
      status: selective ? 'pass' : 'warn',
      standard: CHECK_STANDARDS.selectivity,
      params: {
        iga: iga.rating,
        maxMcb,
        code: maxMcbEntry?.code ?? '',
        ratio: Math.round((iga.rating / Math.max(1, maxMcb)) * 100) / 100,
        recommended: 1.6,
      },
    });
  }

  /* ------------------------------------------------------------- Circuits */

  if (mcbs.length === 0) {
    add({
      id: 'circuits.present',
      category: 'circuits',
      status: 'fail',
      standard: CHECK_STANDARDS.circuitsPresent,
    });
  } else {
    add({
      id: 'circuits.present',
      category: 'circuits',
      status: 'pass',
      standard: CHECK_STANDARDS.circuitsPresent,
      params: { count: mcbs.length },
    });
  }

  const badPhase =
    project.system === 'mono' ? mcbs.filter((mcb) => mcb.phaseSystem === 'tri') : [];
  add({
    id: 'circuits.phase',
    category: 'circuits',
    status: badPhase.length > 0 ? 'fail' : 'pass',
    standard: CHECK_STANDARDS.circuitsPhase,
    params: {
      system: project.system === 'mono' ? '230 V' : '400 V',
      circuits: mcbCodes(badPhase),
    },
    deviceIds: badPhase.map((mcb) => mcb.id),
  });

  if (circuits.length > 0) {
    const overloaded = circuits.filter((circuit) => circuit.current > circuit.rating + EPSILON);
    if (overloaded.length > 0) {
      add({
        id: 'circuits.loadCurrent',
        category: 'circuits',
        status: 'fail',
        standard: CHECK_STANDARDS.loadCurrent,
        params: { circuits: circuitCodes(overloaded) },
        deviceIds: overloaded.map((circuit) => circuit.deviceId),
      });
    } else {
      const worst = circuits.reduce((currentWorst, circuit) =>
        circuit.current / circuit.rating > currentWorst.current / currentWorst.rating
          ? circuit
          : currentWorst,
      );
      add({
        id: 'circuits.loadCurrent',
        category: 'circuits',
        status: 'pass',
        standard: CHECK_STANDARDS.loadCurrent,
        params: {
          maxCurrent: worst.current,
          maxRating: worst.rating,
          maxCode: worst.code,
        },
      });
    }

    const undersized = circuits.filter((circuit) => circuit.rating > circuit.ampacity + EPSILON);
    if (undersized.length > 0) {
      add({
        id: 'circuits.ampacity',
        category: 'circuits',
        status: 'fail',
        standard: CHECK_STANDARDS.ampacity,
        params: { circuits: circuitCodes(undersized) },
        deviceIds: undersized.map((circuit) => circuit.deviceId),
      });
    } else {
      const tightest = circuits.reduce((currentWorst, circuit) =>
        circuit.ampacity - circuit.rating < currentWorst.ampacity - currentWorst.rating
          ? circuit
          : currentWorst,
      );
      add({
        id: 'circuits.ampacity',
        category: 'circuits',
        status: 'pass',
        standard: CHECK_STANDARDS.ampacity,
        params: {
          minMargin: tightest.ampacity - tightest.rating,
          minCode: tightest.code,
          minSection: tightest.section,
        },
      });
    }

    const excessiveDrop = circuits.filter(
      (circuit) => circuit.dropPercent > circuit.dropLimitPercent + EPSILON,
    );
    if (excessiveDrop.length > 0) {
      const worst = excessiveDrop.reduce((currentWorst, circuit) =>
        circuit.dropPercent > currentWorst.dropPercent ? circuit : currentWorst,
      );
      add({
        id: 'circuits.voltageDrop',
        category: 'circuits',
        status: 'fail',
        standard: CHECK_STANDARDS.voltageDrop,
        params: {
          circuits: circuitCodes(excessiveDrop),
          maxDrop: worst.dropPercent,
          maxCode: worst.code,
        },
        deviceIds: excessiveDrop.map((circuit) => circuit.deviceId),
      });
    } else {
      const worst = circuits.reduce((currentWorst, circuit) =>
        circuit.dropPercent / circuit.dropLimitPercent >
        currentWorst.dropPercent / currentWorst.dropLimitPercent
          ? circuit
          : currentWorst,
      );
      add({
        id: 'circuits.voltageDrop',
        category: 'circuits',
        status: 'pass',
        standard: CHECK_STANDARDS.voltageDrop,
        params: {
          maxDrop: worst.dropPercent,
          maxCode: worst.code,
          maxLimit: worst.dropLimitPercent,
        },
      });
    }
  }

  const standardized = isDwelling
    ? mcbs.filter((mcb) => standardCircuitForCode(mcb.code) !== undefined)
    : [];

  if (standardized.length > 0) {
    const wrongSection = standardized.filter((mcb) => {
      const standard = standardCircuitForCode(mcb.code);
      return standard !== undefined && mcb.section < standard.section;
    });
    add({
      id: 'circuits.minSection',
      category: 'circuits',
      status: wrongSection.length > 0 ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.minSection,
      params: { circuits: mcbCodes(wrongSection), count: standardized.length },
      deviceIds: wrongSection.map((mcb) => mcb.id),
    });

    const wrongRating = standardized.filter((mcb) => {
      const standard = standardCircuitForCode(mcb.code);
      return standard !== undefined && mcb.rating !== standard.rating;
    });
    add({
      id: 'circuits.standardRating',
      category: 'circuits',
      status: wrongRating.length > 0 ? 'fail' : 'pass',
      standard: CHECK_STANDARDS.standardRating,
      params: { circuits: mcbCodes(wrongRating), count: standardized.length },
      deviceIds: wrongRating.map((mcb) => mcb.id),
    });
  }

  /* ------------------------------------------------------------ Enclosure */

  add({
    id: 'enclosure.capacity',
    category: 'enclosure',
    status: used > project.enclosureModules ? 'fail' : 'pass',
    standard: CHECK_STANDARDS.enclosureCapacity,
    params: { used, total: project.enclosureModules, free },
  });

  const ipStatus: CheckStatus = ipNumber(project.ipRating) < ipNumber(MIN_IP) ? 'fail' : 'pass';
  add({
    id: 'enclosure.ip',
    category: 'enclosure',
    status: ipStatus,
    standard: CHECK_STANDARDS.enclosureIp,
    params: { value: project.ipRating, minimum: MIN_IP },
  });

  const ikStatus: CheckStatus = ikNumber(project.ikRating) < ikNumber(MIN_IK) ? 'fail' : 'pass';
  add({
    id: 'enclosure.ik',
    category: 'enclosure',
    status: ikStatus,
    standard: CHECK_STANDARDS.enclosureIk,
    params: { value: project.ikRating, minimum: MIN_IK },
  });

  if (isDwelling) {
    const heightOk = project.height >= 1.4 - EPSILON && project.height <= 2.0 + EPSILON;
    add({
      id: 'enclosure.height',
      category: 'enclosure',
      status: heightOk ? 'pass' : 'fail',
      standard: CHECK_STANDARDS.enclosureHeight,
      variant: 'Dwelling',
      params: { height: project.height, min: 1.4, max: 2.0 },
    });
  } else {
    const heightOk = project.height >= 1.0 - EPSILON;
    add({
      id: 'enclosure.height',
      category: 'enclosure',
      status: heightOk ? 'pass' : 'fail',
      standard: CHECK_STANDARDS.enclosureHeight,
      variant: 'Local',
      params: { height: project.height, min: 1.0 },
    });
  }

  if (isDwelling) {
    const forbidden = project.room === 'bedroom' || project.room === 'bathroom';
    const ideal = project.room === 'entrance' || project.room === 'hall';
    add({
      id: 'enclosure.location',
      category: 'enclosure',
      status: forbidden ? 'fail' : ideal ? 'pass' : 'warn',
      standard: CHECK_STANDARDS.enclosureLocation,
      params: { room: `@rooms.${project.room}` },
    });
  }

  /* -------------------------------------------------------------- Earthing */

  if (circuits.length === 0) {
    add({
      id: 'earthing.conductor',
      category: 'earthing',
      status: 'pass',
      standard: CHECK_STANDARDS.earthingConductor,
      variant: 'Empty',
      params: { section: project.earthConductorSection },
    });
  } else {
    const maxPhaseSection = Math.max(
      ...circuits.map((circuit) => circuit.section),
    ) as CircuitCalculation['section'];
    const required = peSectionForPhase(maxPhaseSection);
    add({
      id: 'earthing.conductor',
      category: 'earthing',
      status: project.earthConductorSection + EPSILON >= required ? 'pass' : 'fail',
      standard: CHECK_STANDARDS.earthingConductor,
      params: {
        section: project.earthConductorSection,
        required,
        maxPhaseSection,
      },
    });
  }

  const roundedEarthResistance = Math.round(earthResistance * 10) / 10;
  if (project.earthingScheme !== 'TT') {
    add({
      id: 'earthing.electrode',
      category: 'earthing',
      status: 'pass',
      standard: CHECK_STANDARDS.earthingElectrode,
      variant: 'TN',
      params: {
        scheme: `@earthing.${project.earthingScheme.toLowerCase()}`,
        resistance: roundedEarthResistance,
        recommended: RECOMMENDED_EARTH_RESISTANCE_OHM,
      },
    });
    add({
      id: 'earthing.coordination',
      category: 'earthing',
      status: 'pass',
      standard: CHECK_STANDARDS.earthingCoordination,
      variant: 'TN',
      params: {
        scheme: `@earthing.${project.earthingScheme.toLowerCase()}`,
        resistance: roundedEarthResistance,
      },
    });
  } else {
    add({
      id: 'earthing.electrode',
      category: 'earthing',
      status:
        earthResistance <= RECOMMENDED_EARTH_RESISTANCE_OHM + EPSILON ? 'pass' : 'warn',
      standard: CHECK_STANDARDS.earthingElectrode,
      params: {
        resistance: roundedEarthResistance,
        recommended: RECOMMENDED_EARTH_RESISTANCE_OHM,
        rods: project.earthRodCount,
        length: project.earthRodLengthM,
        resistivity: project.earthResistivityOhmM,
      },
    });

    if (rcds.length === 0) {
      add({
        id: 'earthing.coordination',
        category: 'earthing',
        status: 'fail',
        standard: CHECK_STANDARDS.earthingCoordination,
        variant: 'NoRcd',
        params: {
          resistance: roundedEarthResistance,
          limitVoltage: EARTH_CONTACT_VOLTAGE_LIMIT,
        },
      });
    } else {
      const sensitivity = Math.max(...rcds.map((rcd) => rcd.sensitivity));
      const voltage = earthResistance * (sensitivity / 1000);
      const limitOhm = EARTH_CONTACT_VOLTAGE_LIMIT / (sensitivity / 1000);
      add({
        id: 'earthing.coordination',
        category: 'earthing',
        status: voltage <= EARTH_CONTACT_VOLTAGE_LIMIT + EPSILON ? 'pass' : 'fail',
        standard: CHECK_STANDARDS.earthingCoordination,
        params: {
          resistance: roundedEarthResistance,
          sensitivity,
          voltage: Math.round(voltage * 10) / 10,
          limitVoltage: EARTH_CONTACT_VOLTAGE_LIMIT,
          limitOhm: Math.round(limitOhm),
        },
      });
    }
  }

  /* -------------------------------------------------------------- Practice */

  if (rcds.length > 0) {
    const oldType = rcds.filter((rcd) => rcd.rcdType === 'AC');
    if (oldType.length > 0) {
      add({
        id: 'rcd.type',
        category: 'practice',
        status: 'warn',
        standard: CHECK_STANDARDS.rcdType,
        params: { rcds: oldType.map((rcd) => rcd.label) },
        deviceIds: oldType.map((rcd) => rcd.id),
      });
    } else {
      add({
        id: 'rcd.type',
        category: 'practice',
        status: 'pass',
        standard: CHECK_STANDARDS.rcdType,
        params: { types: unique(rcds.map((rcd) => rcd.rcdType)).join(' / ') },
      });
    }
  }

  add({
    id: 'enclosure.reserve',
    category: 'practice',
    status: free < 2 ? 'warn' : 'pass',
    standard: CHECK_STANDARDS.enclosureReserve,
    params: { free, min: 2 },
  });

  const counts = checks.reduce(
    (accumulator, check) => {
      accumulator[check.status] += 1;
      accumulator.total += 1;
      return accumulator;
    },
    { pass: 0, warn: 0, fail: 0, total: 0 },
  );
  const status: CheckStatus =
    counts.fail > 0 ? 'fail' : counts.warn > 0 ? 'warn' : 'pass';
  const score = counts.total === 0 ? 0 : Math.round((counts.pass / counts.total) * 100);
  const minimumIga = isDwelling ? DWELLING_MIN_IGA[project.grade] : 0;

  return {
    status,
    checks,
    counts,
    score,
    summary: {
      circuitCount: mcbs.length,
      rcdCount: rcds.length,
      requiredRcds: requiredRcdCount(project),
      totalPower: total,
      demandCurrent: demand,
      requiredIga: Math.max(minimumIga, demand),
      installedIga: iga ? iga.rating : null,
      usedModules: used,
      freeModules: free,
      enclosureModules: project.enclosureModules,
      hasSpd: spds.length > 0,
      hasContactor: contactors.length > 0,
    },
    circuits,
  };
}

/**
 * Number of checks that concern a specific device (used for device badges).
 * Only non-passing checks are counted.
 */
export function deviceIssues(analysis: Analysis): Map<string, { fail: number; warn: number }> {
  const issues = new Map<string, { fail: number; warn: number }>();
  for (const check of analysis.checks) {
    if (check.status === 'pass') continue;
    for (const deviceId of check.deviceIds) {
      const current = issues.get(deviceId) ?? { fail: 0, warn: 0 };
      current[check.status] += 1;
      issues.set(deviceId, current);
    }
  }
  return issues;
}
