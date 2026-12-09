/**
 * Pure scoring and penalty functions for ReliefSwarm routing, prioritization,
 * supplier ranking, and vehicle selection.
 */

export const HAZARD_RANK = Object.freeze({
  low: 0,
  medium: 1,
  high: 2,
  blocked: 3
});

export const HAZARD_PENALTIES = Object.freeze({
  low: 0,
  medium: 8,
  high: 25,
  blocked: Infinity
});

const DESTINATION_PRIORITY_BONUS = Object.freeze({
  low: 0,
  medium: 6,
  high: 15,
  blocked: 25
});

/**
 * Returns the routing penalty associated with a hazard level.
 * @param {string} level - Hazard level ('low' | 'medium' | 'high' | 'blocked').
 * @returns {number} Non-negative penalty or Infinity when blocked.
 */
export function getHazardPenalty(level) {
  return HAZARD_PENALTIES[level] ?? Infinity;
}

/**
 * Returns the higher severity between two hazard levels.
 * @param {string} a - First hazard level.
 * @param {string} b - Second hazard level.
 * @returns {string} More severe hazard level.
 */
export function getMaxHazard(a, b) {
  const rankA = HAZARD_RANK[a] ?? HAZARD_RANK.blocked;
  const rankB = HAZARD_RANK[b] ?? HAZARD_RANK.blocked;
  return rankA >= rankB ? a : b;
}

/**
 * Computes dispatch priority for a relief request.
 * Higher score means earlier dispatch.
 * @param {object} request - Validated request object.
 * @param {string} destinationHazard - Current hazard level at destination zone.
 * @returns {number} Rounded priority score.
 */
export function computeRequestPriority(request, destinationHazard = 'low') {
  const urgencyScore = request.urgency * 20;
  const peopleScore = Math.min(30, request.peopleAffected * 0.15);
  const waitScore = Math.min(25, (request.waitingMinutes || 0) * 2.5);
  const hazardScore = DESTINATION_PRIORITY_BONUS[destinationHazard] ?? 0;
  return Number((urgencyScore + peopleScore + waitScore + hazardScore).toFixed(2));
}

/**
 * Scores a candidate supplier for fulfilling an item need.
 * Balances stock availability, reliability, and route cost to the destination.
 * @param {object} params - Scoring inputs.
 * @param {number} params.available - Available stock quantity at supplier.
 * @param {number} params.needed - Requested quantity still needed.
 * @param {number} params.reliability - Supplier reliability score (0 to 1).
 * @param {number} params.routeCostToDest - Risk-weighted route cost from supplier to destination.
 * @returns {number} Composite supplier score (higher is better).
 */
export function scoreSupplier({ available, needed, reliability, routeCostToDest }) {
  const stockMatchRatio = Math.min(1, available / Math.max(1, needed));
  const score = (stockMatchRatio * 50) + (reliability * 30) - (routeCostToDest * 0.4);
  return Number(score.toFixed(2));
}

/**
 * Scores an eligible idle vehicle for a supply pickup and delivery assignment.
 * Prefers nearby, right-sized vehicles with healthy fuel reserves.
 * @param {object} params - Scoring inputs.
 * @param {number} params.capacity - Vehicle carrying capacity.
 * @param {number} params.neededLoad - Quantity to transport.
 * @param {number} params.routeCostToSupplier - Risk-weighted route cost to supplier.
 * @param {number} params.fuel - Current fuel units.
 * @param {number} params.maxFuel - Maximum fuel capacity.
 * @returns {number} Composite vehicle score (higher is better).
 */
export function scoreVehicle({ capacity, neededLoad, routeCostToSupplier, fuel, maxFuel }) {
  const carryable = Math.min(capacity, neededLoad);
  const fitBonus = (carryable / Math.max(1, neededLoad)) * 20;
  const wastePenalty = ((capacity - carryable) / Math.max(1, capacity)) * 15;
  const fuelRatio = fuel / Math.max(1, maxFuel || 100);
  const score = 100 + fitBonus - (routeCostToSupplier * 0.8) - wastePenalty + (fuelRatio * 10);
  return Number(score.toFixed(2));
}
