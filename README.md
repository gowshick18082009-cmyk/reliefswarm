# ReliefSwarm

An autonomous, explainable multi-agent emergency response and supply chain logistics platform built with zero runtime dependencies (vanilla JavaScript ES modules, HTML, CSS) and a tiny Node.js static server.

---

## 1. Vertical & Persona

- **Vertical**: Disaster Relief & Humanitarian Supply Chain Logistics
- **Persona**: A relief operations coordinator managing emergency deliveries across **Kaveri Basin District**, a fictional flood-hit region where river levels rise unpredictably, bridges collapse, regional depots hold unevenly distributed supplies, and a mixed fleet of vehicles must safely reach stranded communities.
- **Core Goal**: Fast, safe, **explainable** dispatch decisions where autonomous agents continuously react to changing hazards, road closures, stock depletion, and vehicle availability without requiring manual micromanagement.

---

## 2. Approach & Logic

### Multi-Agent Architecture & Typed Event Bus
Agents are decoupled modules in `src/agents/` that communicate **exclusively** via typed publish/subscribe events on `src/bus/eventBus.js` (`EVENT_TYPES` in `src/bus/events.js`):

- **WeatherAgent** (`src/agents/weatherAgent.js`): Tracks zone hazard levels (`low`, `medium`, `high`, `blocked`) from a seeded weather feed (`WEATHER_TICK`) and live scenario triggers. Publishes `HAZARD_CHANGED`.
- **RouteAgent** (`src/agents/routeAgent.js`): Maintains the district road graph and runs risk-weighted Dijkstra (`src/logic/dijkstra.js`). Subscribes to `HAZARD_CHANGED`, `ROAD_BLOCKED`, and `ROAD_RESTORED` to **automatically re-route** active `en_route` orders (`ROUTE_UPDATED`), or fail/re-queue them (`ORDER_FAILED`) when no safe path remains.
- **SupplierAgent** (`src/agents/supplierAgent.js`): Manages regional depot inventories (`water`, `food`, `medicine`, `blankets`, `fuel`), reserves/releases stock (`STOCK_RESERVED`, `STOCK_RELEASED`), and ranks suppliers on `SUPPLIERS_QUERY`.
- **FleetAgent** (`src/agents/fleetAgent.js`): Manages vehicles (`id`, `type`, `capacity`, `location`, `fuel`, `status`), advances `en_route` vehicles on `SIMULATION_TICK`, handles breakdowns (`VEHICLE_BREAKDOWN` → `ORDER_FAILED`), and releases vehicles back to `idle` upon delivery (`ORDER_DELIVERED`).
- **DispatcherAgent** (`src/agents/dispatcherAgent.js`): Orchestrates incoming relief requests (`REQUEST_SUBMITTED`), validates inputs (`src/logic/validation.js`), scores request priority, coordinates supplier + vehicle + safest route selection, supports **partial fills and multi-supplier/multi-vehicle splitting**, and emits human-readable explanations on `AGENT_LOG`.

### Routing Algorithm (Risk-Weighted Dijkstra)
Each road segment has a physical `distance` (km) and inherits the higher hazard level of its endpoint zones (or `blocked` if the road/bridge itself is closed):

$$\text{edgeCost} = \text{distance} + \text{hazardPenalty}$$

| Hazard Level | Penalty | Map Indicator |
|---|---|---|
| `low` | `+0` | `● LOW` (green) |
| `medium` | `+8` | `▲ MED` (amber) |
| `high` | `+25` | `◆ HIGH` (orange) |
| `blocked` | `∞` (excluded) | `✖ BLK` (red) |

Any blocked road or blocked zone is excluded from the graph; if no safe path exists, `findSafestRoute` returns `null`.

### Scoring Formulas (`src/logic/scoring.js`)
1. **Request Priority**:
   $$\text{priority} = (\text{urgency} \times 20) + \min(30,\; \text{peopleAffected} \times 0.15) + \min(25,\; \text{waitingMinutes} \times 2.5) + \text{destHazardBonus}$$
   where `destHazardBonus` is `low: 0`, `medium: 6`, `high: 15`, `blocked: 25`.
2. **Supplier Ranking**:
   $$\text{supplierScore} = (\min(1,\; \text{available} / \text{needed}) \times 50) + (\text{reliability} \times 30) - (\text{routeCostToDest} \times 0.4)$$
3. **Vehicle Selection** (eligible only when `status === 'idle'` and sufficient `fuel`):
   $$\text{vehicleScore} = 100 + \left(\frac{\text{carryable}}{\text{neededLoad}} \times 20\right) - (\text{routeCostToSupplier} \times 0.8) - \left(\frac{\text{capacity} - \text{carryable}}{\text{capacity}} \times 15\right) + \left(\frac{\text{fuel}}{\text{maxFuel}} \times 10\right)$$

### Pending, Auto-Retry & Escalation Rules
- If all suppliers, stock, and safe routes exist, but **no vehicle is currently idle**, the Dispatcher keeps the request in **`pending`** state (`waiting for an available vehicle`), logs `PENDING_RETRY`, and **automatically retries** on every `SIMULATION_TICK` and whenever a vehicle returns to `idle`.
- Requests **escalate** (`escalated` + `ORDER_ESCALATED`) only when there is truly no feasible path or resource:
  1. All district zones are `blocked`
  2. Destination zone is `blocked` or isolated (no safe route from stocked suppliers)
  3. Out of stock across all regional suppliers
  4. A pending request exceeds the waiting limit (`MAX_PENDING_TICKS = 10` ticks) without a free vehicle

---

## 3. Features, Running & Testing

### Features
- **Command-Center Layout**: Dark-green navigation sidebar (collapses to a top menu on mobile), sticky header with incident status, live clock, tick controls, Light/Dark theme toggle (`prefers-color-scheme`), and a live disruption alert banner.
- **Stylized Terrain SVG Map**: Displays the Kaveri River, hatched/dashed Flood Impact Zone polygon, depot (`🏭`) and shelter (`⛺`) markers, zone hazard pills (color + symbol + text), solid green active routes, dashed alternate corridors, red dashed closed roads with `✖`, animated vehicle markers (`prefers-reduced-motion` aware), pulsing hazard-change rings, and a **Layers** toggle (`Routes`, `Hazards`, `Vehicles`).
- **Accessible Map Table Alternative**: Expandable `<details>` view with semantic tables for Zones, Fleet Vehicles, and Active Routes.
- **Operations KPIs, Sortable Order Table & Supplier Stock Bars**: 4 command-center KPI cards, a sortable Active Relief Orders table (`Order`, `Supplies`, `Destination`, `Assigned fleet`, `Status`, `ETA`), priority fill bars, and supplier stock progress bars.
- **Agent Coordination & Live Activity Log**: Rule-based coordination feed beside the map plus a full filterable `aria-live="polite"` Activity Log.
- **Zero network dependencies & strict CSP**: `default-src 'self'`, `textContent` everywhere — never `innerHTML`.

### UI Overview & Screenshot Note
- **Design System**: Pure CSS custom properties (`styles.css`) with a light operational canvas, dark-green command sidebar, WCAG AA contrast in both light and dark themes, system font stack, loading skeletons, and responsive breakpoints at `375px`, `768px`, and `1280px+`.
- **Screenshot Note**: No raster screenshot binaries are committed to keep the repository lightweight (< 10 MB, SVG/CSS only). To inspect the live Command Center UI, run `npm start` and open `http://localhost:3000`.

### How to Run
Requires **Node.js LTS** (verified on Node.js `v26.14.0`). Because browsers block ES module imports over `file://`, run the built-in zero-dependency static server (`server.js`):

```bash
npm start
```

Then open **http://localhost:3000** in your browser.

### How to Test
Run the full unit and UI test suite using Node's built-in test runner (`node --test`):

```bash
npm test
```

---

## 4. Demo Walkthrough (3 Emergency Scenarios)

Start the app (`npm start`) and observe the initial seeded requests (`REQ-101` water to Zone F, `REQ-102` food to Zone E via `ZONE_A → ZONE_B → ZONE_E`, `REQ-103` blankets to Zone C).

1. **Flood rises in Zone B**:
   - Click **Flood rises in Zone B**.
   - `WeatherAgent` raises `Zone B — Riverbend` from `low` to `high` (`◆ HIGH`, `+25` routing penalty).
   - `RouteAgent` immediately detects the hazard change and emits `ROUTE_UPDATED`: `ORD-3` (`V1`, `65 food → ZONE_E`) autonomously detours off `ZONE_B` onto **`ZONE_A → ZONE_D → ZONE_E`** (visible on the SVG map, Order Tracker, and Activity Log).
2. **Bridge collapses**:
   - Click **Reset**, then click **Bridge collapses**.
   - `RouteAgent` marks **Kaveri Main Bridge** (`ZONE_B ↔ ZONE_E`) as `✖ BLOCKED (Bridge)` with a red dashed line on the SVG map.
   - Active order `ORD-3` automatically re-routes off the collapsed bridge onto **`ZONE_A → ZONE_D → ZONE_E`** and logs the explanation.
3. **Supplier runs out of water**:
   - Click **Supplier runs out of water**.
   - `SupplierAgent` depletes `North Ridge Depot` (`SUP_1`) water to `0` (`SUP_1: NO H2O` badge on map, `water: 0` in Regional Suppliers) and queues a critical `60 water → ZONE_F` request.
   - `DispatcherAgent` automatically switches sourcing to **`Delta Aid Store` (`SUP_3`)** / **`East Market Warehouse` (`SUP_2`)** and dispatches the safest available route.

---

## 5. Assumptions

- **Simulated Offline Data**: All zone populations, road distances, weather timeline events, depot inventories, and vehicle states are simulated locally via `src/data/seedData.js` so the app works 100% offline.
- **Fictional District**: *Kaveri Basin District* (`Zone A`–`Zone F`) is a fictional geography designed to demonstrate multi-hop routing, bridge failures, and split shipments.
- **No LLM in Core Dispatch**: Every routing, supplier, vehicle, and dispatch decision is deterministic, heuristic/utility-based, and graph-search-based.

---

## 6. Google Services Used

- **Gemini API (`generativelanguage.googleapis.com`)**: Powers the optional **Ask Advisor** summary (`POST /api/advise` in `server.js` + `src/advisor/advisorService.js`). The core multi-agent swarm (Weather, Route, Supplier, Fleet, Dispatcher) is 100% rule-based and deterministic; the Gemini advisor is strictly optional. If `GEMINI_API_KEY` is not set, or if the API call fails or times out (5s), `/api/advise` automatically returns deterministic rule-based advice (`"source": "rules"`).
- **Google Cloud Run**: Containerized with `Dockerfile` (`node:lts-alpine`, non-root `USER node`, `PORT` env var) for serverless deployment.

---

## 7. Deploy on Google Cloud Run

```bash
# 1. Authenticate and select your Google Cloud project
gcloud auth login
gcloud config set project YOUR_PROJECT_ID

# 2. (Optional) Store GEMINI_API_KEY in Secret Manager
printf "%s" "YOUR_GEMINI_API_KEY" | gcloud secrets create gemini-api-key --data-file=-

# 3. Build and deploy from source to Cloud Run (with secret)
gcloud run deploy reliefswarm \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

To deploy **without** a Gemini key (using the built-in rule-based advisor fallback), omit `--set-secrets`; or to pass an environment variable directly for testing, replace `--set-secrets` with `--set-env-vars GEMINI_API_KEY=your_key`.

---

## 8. Deploy on Netlify

`netlify.toml` and `netlify/functions/advise.js` are pre-configured for zero-build deployment:

- **Git-connected deploy (recommended)**:
  1. Push `main` to GitHub and import the repository in **Netlify** (leave Build command empty; Publish directory is `.`; Functions directory is `netlify/functions`).
  2. *(Optional)* Add `GEMINI_API_KEY` under **Site configuration → Environment variables** so `/api/advise` uses Gemini (without it, `/api/advise` automatically returns `"source": "rules"`).
- **Manual / Netlify Drop (static folder upload)**:
  1. Upload the project folder directly to Netlify Drop.
  2. The entire multi-agent dashboard runs client-side, and **Ask Advisor** automatically falls back to the in-browser rule-based advisor if `/api/advise` is not present.
