import { formatNumber, formatPercentage } from '@utils/numbers';

const PERMYRIAD_PER_UNIT = 10_000;

/** ICP that one unit of maturity converts to at the given modulation. */
export const maturityModulationRate = (permyriad: number): number =>
  1 + permyriad / PERMYRIAD_PER_UNIT;

/** Signed percentage with a minus sign (U+2212), for example "−1.95%" or "+0.50%". */
export const formatMaturityModulation = (permyriad: number): string =>
  `${permyriad > 0 ? '+' : ''}${formatPercentage(permyriad / PERMYRIAD_PER_UNIT).replace('-', '−')}`;

/** ICP that 100 maturity converts to, with two decimals, for example "91.28". */
export const formatMaturityModulationExample = (permyriad: number): string =>
  formatNumber(100 * maturityModulationRate(permyriad));
