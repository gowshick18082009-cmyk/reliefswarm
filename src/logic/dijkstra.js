import { getHazardPenalty, getMaxHazard } from './scoring.js';

/**
 * Computes the effective traversal cost and hazard for a road segment.
 * A road is impassable (Infinity) if explicitly blocked or if either endpoint zone is blocked.
 * @param {object} road - Road edge definition.
 * @param {Map<string, string>} zoneHazards - Map of zoneId -> hazard level.
 * @returns {{ cost: number, hazard: string, blocked: boolean }} Traversal metrics.
 */
export function evaluateRoadCost(road, zoneHazards) {
  const fromHazard = zoneHazards.get(road.from) || 'blocked';
  const toHazard = zoneHazards.get(road.to) || 'blocked';
  const effectiveHazard = road.blocked ? 'blocked' : getMaxHazard(fromHazard, toHazard);
  const penalty = getHazardPenalty(effectiveHazard);

  if (road.blocked || !Number.isFinite(penalty)) {
    return { cost: Infinity, hazard: 'blocked', blocked: true };
  }

  return {
    cost: road.distance + penalty,
    hazard: effectiveHazard,
    blocked: false
  };
}

/**
 * Finds the safest lowest-cost path between two zones using risk-weighted Dijkstra.
 * Excludes blocked roads and blocked zones.
 * @param {object} params - Routing query.
 * @param {string} params.from - Starting zone ID.
 * @param {string} params.to - Destination zone ID.
 * @param {Array<object>} params.roads - Road graph edges.
 * @param {Map<string, string>} params.zoneHazards - Map of zoneId -> hazard level.
 * @returns {{
 *   path: Array<string>,
 *   roadIds: Array<string>,
 *   totalCost: number,
 *   totalDistance: number,
 *   avoidedZones: Array<string>
 * } | null} Shortest safe route or null when unreachable.
 */
export function findSafestRoute({ from, to, roads, zoneHazards }) {
  if (!from || !to) {
    return null;
  }

  const startHazard = zoneHazards.get(from);
  const endHazard = zoneHazards.get(to);
  if (!startHazard || !endHazard || startHazard === 'blocked' || endHazard === 'blocked') {
    return null;
  }

  if (from === to) {
    return {
      path: [from],
      roadIds: [],
      totalCost: 0,
      totalDistance: 0,
      avoidedZones: collectAvoidedZones(zoneHazards, [from])
    };
  }

  const adjacency = buildAdjacency(roads, zoneHazards);
  const distances = new Map([[from, 0]]);
  const realDistance = new Map([[from, 0]]);
  const previous = new Map();
  const visited = new Set();

  while (true) {
    const current = pickNextUnvisited(distances, visited);
    if (!current || current === to) {
      break;
    }

    visited.add(current);
    const neighbors = adjacency.get(current) || [];
    const currentCost = distances.get(current);
    const currentDist = realDistance.get(current);

    for (const edge of neighbors) {
      if (visited.has(edge.neighbor)) {
        continue;
      }
      const nextCost = currentCost + edge.cost;
      const knownCost = distances.get(edge.neighbor) ?? Infinity;
      if (nextCost < knownCost) {
        distances.set(edge.neighbor, nextCost);
        realDistance.set(edge.neighbor, currentDist + edge.distance);
        previous.set(edge.neighbor, { node: current, roadId: edge.roadId });
      }
    }
  }

  if (!previous.has(to)) {
    return null;
  }

  const path = [];
  const roadIds = [];
  let cursor = to;
  while (cursor !== undefined) {
    path.unshift(cursor);
    const prev = previous.get(cursor);
    if (!prev) {
      break;
    }
    roadIds.unshift(prev.roadId);
    cursor = prev.node;
  }

  return {
    path,
    roadIds,
    totalCost: Number(distances.get(to).toFixed(2)),
    totalDistance: realDistance.get(to),
    avoidedZones: collectAvoidedZones(zoneHazards, path)
  };
}

function buildAdjacency(roads, zoneHazards) {
  const adjacency = new Map();
  for (const road of roads) {
    const { cost, blocked } = evaluateRoadCost(road, zoneHazards);
    if (blocked) {
      continue;
    }
    if (!adjacency.has(road.from)) {
      adjacency.set(road.from, []);
    }
    if (!adjacency.has(road.to)) {
      adjacency.set(road.to, []);
    }
    adjacency.get(road.from).push({ neighbor: road.to, cost, distance: road.distance, roadId: road.id });
    adjacency.get(road.to).push({ neighbor: road.from, cost, distance: road.distance, roadId: road.id });
  }
  return adjacency;
}

function pickNextUnvisited(distances, visited) {
  let bestNode = null;
  let bestCost = Infinity;
  for (const [node, cost] of distances.entries()) {
    if (!visited.has(node) && cost < bestCost) {
      bestCost = cost;
      bestNode = node;
    }
  }
  return bestNode;
}

function collectAvoidedZones(zoneHazards, path) {
  const pathSet = new Set(path);
  const avoided = [];
  for (const [zoneId, hazard] of zoneHazards.entries()) {
    if (!pathSet.has(zoneId) && (hazard === 'high' || hazard === 'blocked')) {
      avoided.push(zoneId);
    }
  }
  return avoided;
}
