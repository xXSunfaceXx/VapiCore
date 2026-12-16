export type NicBaseSourceType = "Nicotine" | "VPG" | "PG" | "VG";

export type NicBaseSourceProfile = {
  id: string;
  type: NicBaseSourceType;
  nicotineMgMl: number;
  pgPct: number;
  vgPct: number;
  maxVolumeMl?: number | null;
  priority?: number;
};

export type NicBaseTarget = {
  totalMl: number;
  nicotineMgMl: number;
  pgPct: number;
  vgPct: number;
};

export type NicBaseCalculationFailureCode =
  | "source-required"
  | "target-volume-required"
  | "nicotine-source-required"
  | "nicotine-strength-required"
  | "insufficient-stock"
  | "target-unreachable"
  | "numerical-instability"
  | "invalid-input";

export type NicBaseBlendSummary = {
  totalMl: number;
  nicotineMgMl: number;
  pgPct: number;
  vgPct: number;
};

export type NicBaseCalculationResult =
  | {
      ok: true;
      volumesMl: Record<string, number>;
      summary: NicBaseBlendSummary;
      deviations: NicBaseBlendSummary;
    }
  | {
      ok: false;
      code: NicBaseCalculationFailureCode;
    };

export const NIC_BASE_CALCULATION_TOLERANCES = {
  totalMl: 0.001,
  nicotineMgMl: 0.005,
  carrierPct: 0.02
} as const;

const EPSILON = 1e-9;
const SOLVER_EPSILON = 1e-10;

type NormalizedSource = NicBaseSourceProfile & {
  pgFraction: number;
  vgFraction: number;
  maxFraction: number;
  normalizedPriority: number;
};

const solveTwoVariables = (columns: readonly number[][], target: readonly number[]): number[][] => {
  const solutions: number[][] = [];
  for (const [firstRow, secondRow] of [
    [0, 1],
    [0, 2],
    [1, 2]
  ] as const) {
    const firstColumn = columns[0];
    const secondColumn = columns[1];
    if (!firstColumn || !secondColumn) continue;
    const determinant =
      (firstColumn[firstRow] ?? 0) * (secondColumn[secondRow] ?? 0) -
      (firstColumn[secondRow] ?? 0) * (secondColumn[firstRow] ?? 0);
    if (Math.abs(determinant) <= SOLVER_EPSILON) continue;
    const firstValue =
      ((target[firstRow] ?? 0) * (secondColumn[secondRow] ?? 0) -
        (target[secondRow] ?? 0) * (secondColumn[firstRow] ?? 0)) /
      determinant;
    const secondValue =
      ((firstColumn[firstRow] ?? 0) * (target[secondRow] ?? 0) -
        (firstColumn[secondRow] ?? 0) * (target[firstRow] ?? 0)) /
      determinant;
    solutions.push([firstValue, secondValue]);
  }
  return solutions;
};

const solveThreeVariables = (columns: readonly number[][], target: readonly number[]): number[] | null => {
  const matrix = Array.from({ length: 3 }, (_, row) => [
    columns[0]?.[row] ?? 0,
    columns[1]?.[row] ?? 0,
    columns[2]?.[row] ?? 0,
    target[row] ?? 0
  ]);
  for (let pivotColumn = 0; pivotColumn < 3; pivotColumn += 1) {
    let pivotRow = pivotColumn;
    for (let row = pivotColumn + 1; row < 3; row += 1) {
      if (Math.abs(matrix[row]?.[pivotColumn] ?? 0) > Math.abs(matrix[pivotRow]?.[pivotColumn] ?? 0)) {
        pivotRow = row;
      }
    }
    if (Math.abs(matrix[pivotRow]?.[pivotColumn] ?? 0) <= SOLVER_EPSILON) return null;
    if (pivotRow !== pivotColumn) {
      const swap = matrix[pivotColumn];
      matrix[pivotColumn] = matrix[pivotRow]!;
      matrix[pivotRow] = swap!;
    }
    const pivot = matrix[pivotColumn]?.[pivotColumn] ?? 0;
    for (let column = pivotColumn; column < 4; column += 1) {
      matrix[pivotColumn]![column] = (matrix[pivotColumn]?.[column] ?? 0) / pivot;
    }
    for (let row = 0; row < 3; row += 1) {
      if (row === pivotColumn) continue;
      const factor = matrix[row]?.[pivotColumn] ?? 0;
      for (let column = pivotColumn; column < 4; column += 1) {
        matrix[row]![column] = (matrix[row]?.[column] ?? 0) - factor * (matrix[pivotColumn]?.[column] ?? 0);
      }
    }
  }
  return matrix.map((row) => row[3] ?? 0);
};

const summarizeNormalizedBlend = (sources: readonly NormalizedSource[], fractions: readonly number[]) => {
  const totalFraction = fractions.reduce((sum, value) => sum + value, 0);
  if (totalFraction <= EPSILON) {
    return { totalFraction, nicotineMgMl: 0, pgPct: 0, vgPct: 0 };
  }
  const nicotineMgMl =
    sources.reduce((sum, source, index) => sum + source.nicotineMgMl * (fractions[index] ?? 0), 0) / totalFraction;
  const pgPct =
    (sources.reduce((sum, source, index) => sum + source.pgFraction * (fractions[index] ?? 0), 0) / totalFraction) *
    100;
  const vgPct =
    (sources.reduce((sum, source, index) => sum + source.vgFraction * (fractions[index] ?? 0), 0) / totalFraction) *
    100;
  return { totalFraction, nicotineMgMl, pgPct, vgPct };
};

const candidateMatchesTarget = (
  sources: readonly NormalizedSource[],
  fractions: readonly number[],
  target: NicBaseTarget
) => {
  const summary = summarizeNormalizedBlend(sources, fractions);
  return (
    Math.abs(summary.totalFraction - 1) * target.totalMl <= NIC_BASE_CALCULATION_TOLERANCES.totalMl &&
    Math.abs(summary.nicotineMgMl - target.nicotineMgMl) <= NIC_BASE_CALCULATION_TOLERANCES.nicotineMgMl &&
    Math.abs(summary.pgPct - target.pgPct) <= NIC_BASE_CALCULATION_TOLERANCES.carrierPct &&
    Math.abs(summary.vgPct - target.vgPct) <= NIC_BASE_CALCULATION_TOLERANCES.carrierPct
  );
};

const solveFreeFractions = (
  sources: readonly NormalizedSource[],
  freeIndexes: readonly number[],
  residualTarget: readonly number[],
  nicotineScale: number
): number[][] => {
  const columns = freeIndexes.map((index) => {
    const source = sources[index]!;
    return [1, source.nicotineMgMl / nicotineScale, source.pgFraction];
  });
  if (freeIndexes.length === 0) return [[]];
  if (freeIndexes.length === 1) return [[residualTarget[0] ?? 0]];
  if (freeIndexes.length === 2) return solveTwoVariables(columns, residualTarget);
  if (freeIndexes.length === 3) {
    const solution = solveThreeVariables(columns, residualTarget);
    return solution ? [solution] : [];
  }
  return [];
};

const findBestCandidate = (
  sources: readonly NormalizedSource[],
  target: NicBaseTarget,
  respectLimits: boolean
): number[] | null => {
  const nicotineScale = Math.max(1, target.nicotineMgMl, ...sources.map((source) => source.nicotineMgMl));
  const targetVector = [1, target.nicotineMgMl / nicotineScale, target.pgPct / 100];
  const candidates = new Map<string, { fractions: number[]; score: number }>();
  const states: Array<0 | 1 | 2> = Array.from({ length: sources.length }, () => 0);

  const visit = (index: number) => {
    if (index < sources.length) {
      states[index] = 0;
      visit(index + 1);
      states[index] = 1;
      visit(index + 1);
      if (
        respectLimits &&
        Number.isFinite(sources[index]?.maxFraction) &&
        (sources[index]?.maxFraction ?? 0) > EPSILON
      ) {
        states[index] = 2;
        visit(index + 1);
      }
      return;
    }

    const freeIndexes = states.flatMap((state, sourceIndex) => (state === 1 ? [sourceIndex] : []));
    if (freeIndexes.length > 3) return;
    const fractions = sources.map((source, sourceIndex) => (states[sourceIndex] === 2 ? source.maxFraction : 0));
    const residual = [...targetVector];
    for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex += 1) {
      const fixedFraction = fractions[sourceIndex] ?? 0;
      if (fixedFraction <= EPSILON) continue;
      const source = sources[sourceIndex]!;
      residual[0] = (residual[0] ?? 0) - fixedFraction;
      residual[1] = (residual[1] ?? 0) - (source.nicotineMgMl / nicotineScale) * fixedFraction;
      residual[2] = (residual[2] ?? 0) - source.pgFraction * fixedFraction;
    }

    for (const solved of solveFreeFractions(sources, freeIndexes, residual, nicotineScale)) {
      const candidate = [...fractions];
      freeIndexes.forEach((sourceIndex, solvedIndex) => {
        candidate[sourceIndex] = solved[solvedIndex] ?? 0;
      });
      if (candidate.some((value) => !Number.isFinite(value) || value < -EPSILON)) continue;
      const bounded = candidate.map((value, sourceIndex) => {
        const normalized = Math.max(0, value);
        const maximum = respectLimits ? sources[sourceIndex]?.maxFraction : Number.POSITIVE_INFINITY;
        return Number.isFinite(maximum) && normalized > (maximum ?? 0) + EPSILON ? Number.NaN : normalized;
      });
      if (bounded.some((value) => !Number.isFinite(value))) continue;
      if (!candidateMatchesTarget(sources, bounded, target)) continue;
      const key = bounded.map((value) => value.toFixed(10)).join(":");
      const activeCount = bounded.filter((value) => value > EPSILON).length;
      const priorityScore = bounded.reduce(
        (sum, value, sourceIndex) => sum + value * (sources[sourceIndex]?.normalizedPriority ?? sourceIndex),
        0
      );
      const balanceScore = bounded.reduce((sum, value) => sum + value * value, 0);
      candidates.set(key, { fractions: bounded, score: activeCount * 1_000 + priorityScore + balanceScore * 0.001 });
    }
  };

  visit(0);
  return [...candidates.values()].sort((left, right) => left.score - right.score)[0]?.fractions ?? null;
};

export const calculateNicBaseTargetMix = (
  sourceProfiles: readonly NicBaseSourceProfile[],
  targetRaw: NicBaseTarget
): NicBaseCalculationResult => {
  if (!Number.isFinite(targetRaw.totalMl) || targetRaw.totalMl <= EPSILON) {
    return { ok: false, code: "target-volume-required" };
  }
  if (
    !Number.isFinite(targetRaw.nicotineMgMl) ||
    targetRaw.nicotineMgMl < 0 ||
    !Number.isFinite(targetRaw.pgPct) ||
    targetRaw.pgPct < 0 ||
    !Number.isFinite(targetRaw.vgPct) ||
    targetRaw.vgPct < 0
  ) {
    return { ok: false, code: "invalid-input" };
  }
  if (sourceProfiles.length === 0) return { ok: false, code: "source-required" };
  const carrierTargetTotal = targetRaw.pgPct + targetRaw.vgPct;
  if (!Number.isFinite(carrierTargetTotal) || carrierTargetTotal <= EPSILON) {
    return { ok: false, code: "invalid-input" };
  }
  const target: NicBaseTarget = {
    totalMl: targetRaw.totalMl,
    nicotineMgMl: targetRaw.nicotineMgMl,
    pgPct: (targetRaw.pgPct / carrierTargetTotal) * 100,
    vgPct: (targetRaw.vgPct / carrierTargetTotal) * 100
  };
  if (!Number.isFinite(target.totalMl * target.nicotineMgMl)) {
    return { ok: false, code: "numerical-instability" };
  }

  const ids = new Set<string>();
  const sources: NormalizedSource[] = [];
  for (let index = 0; index < sourceProfiles.length; index += 1) {
    const source = sourceProfiles[index]!;
    const id = String(source.id ?? "").trim();
    const carrierTotal = source.pgPct + source.vgPct;
    if (
      !id ||
      ids.has(id) ||
      !Number.isFinite(source.nicotineMgMl) ||
      source.nicotineMgMl < 0 ||
      !Number.isFinite(source.pgPct) ||
      source.pgPct < 0 ||
      !Number.isFinite(source.vgPct) ||
      source.vgPct < 0 ||
      !Number.isFinite(carrierTotal) ||
      carrierTotal <= EPSILON ||
      (source.maxVolumeMl !== null &&
        source.maxVolumeMl !== undefined &&
        (!Number.isFinite(source.maxVolumeMl) || source.maxVolumeMl < 0))
    ) {
      return { ok: false, code: "invalid-input" };
    }
    ids.add(id);
    sources.push({
      ...source,
      id,
      pgFraction: source.pgPct / carrierTotal,
      vgFraction: source.vgPct / carrierTotal,
      maxFraction:
        source.maxVolumeMl === null || source.maxVolumeMl === undefined
          ? Number.POSITIVE_INFINITY
          : source.maxVolumeMl / target.totalMl,
      normalizedPriority: Number.isFinite(source.priority) ? Number(source.priority) : index
    });
  }

  if (target.nicotineMgMl > NIC_BASE_CALCULATION_TOLERANCES.nicotineMgMl) {
    const hasNicotineStrength = sources.some((source) => source.nicotineMgMl > EPSILON);
    if (!hasNicotineStrength) {
      return {
        ok: false,
        code: sources.some((source) => source.type === "Nicotine")
          ? "nicotine-strength-required"
          : "nicotine-source-required"
      };
    }
  }

  const fractions = findBestCandidate(sources, target, true);
  if (!fractions) {
    const hasLimits = sources.some((source) => Number.isFinite(source.maxFraction));
    if (hasLimits && findBestCandidate(sources, target, false)) {
      return { ok: false, code: "insufficient-stock" };
    }
    return { ok: false, code: "target-unreachable" };
  }

  const normalizedSummary = summarizeNormalizedBlend(sources, fractions);
  const summary: NicBaseBlendSummary = {
    totalMl: normalizedSummary.totalFraction * target.totalMl,
    nicotineMgMl: normalizedSummary.nicotineMgMl,
    pgPct: normalizedSummary.pgPct,
    vgPct: normalizedSummary.vgPct
  };
  return {
    ok: true,
    volumesMl: Object.fromEntries(
      sources.map((source, index) => [source.id, (fractions[index] ?? 0) * target.totalMl])
    ),
    summary,
    deviations: {
      totalMl: Math.abs(summary.totalMl - target.totalMl),
      nicotineMgMl: Math.abs(summary.nicotineMgMl - target.nicotineMgMl),
      pgPct: Math.abs(summary.pgPct - target.pgPct),
      vgPct: Math.abs(summary.vgPct - target.vgPct)
    }
  };
};
