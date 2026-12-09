import { buildRuleBasedAdvice, validateAdvisorPayload } from '../advisor/advisorService.js';
import { createHtmlElement } from './domUtils.js';

/**
 * Populates the destination zone select dropdown from zone metadata.
 * @param {HTMLSelectElement} selectEl - Target select element.
 * @param {Array<object>} zones - Zone definitions.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function populateZoneSelect(selectEl, zones, doc = globalThis.document) {
  if (!selectEl) {
    return;
  }
  const previous = selectEl.value;
  selectEl.replaceChildren();
  for (const zone of zones) {
    const opt = createHtmlElement(doc, 'option', { value: zone.id }, zone.name);
    selectEl.appendChild(opt);
  }
  if (previous && zones.some((z) => z.id === previous)) {
    selectEl.value = previous;
  } else if (zones.some((z) => z.id === 'ZONE_F')) {
    selectEl.value = 'ZONE_F';
  }
}

/**
 * Handles relief request form submission by forwarding raw input to DispatcherAgent
 * and rendering validation/acceptance feedback via textContent.
 * @param {object} params - Form submission inputs.
 * @param {HTMLFormElement} params.formEl - Request form element.
 * @param {HTMLElement} params.feedbackEl - Feedback banner element.
 * @param {object} params.swarm - Active ReliefSwarm instance.
 * @returns {{ ok: boolean, errors?: Array<string>, request?: object }} Submission outcome.
 */
export function handleRequestSubmit({ formEl, feedbackEl, swarm }) {
  const formData = new FormData(formEl);
  const raw = {
    location: formData.get('location'),
    item: formData.get('item'),
    quantity: formData.get('quantity'),
    urgency: formData.get('urgency'),
    peopleAffected: formData.get('peopleAffected'),
    note: formData.get('note')
  };

  const result = swarm.dispatcherAgent.submitRequest(raw);
  if (!result.ok) {
    feedbackEl.className = 'form-feedback';
    feedbackEl.textContent = result.errors.join(' ');
    return result;
  }

  const req = result.request;
  if (req.status === 'escalated') {
    feedbackEl.className = 'form-feedback';
    feedbackEl.textContent = `Escalated (${req.id}): ${req.escalationReason}`;
  } else if (req.status === 'pending') {
    feedbackEl.className = 'form-feedback warn';
    feedbackEl.textContent = `Pending (${req.id}): ${req.pendingReason || 'waiting for a vehicle'}`;
  } else if (req.status === 'partial') {
    feedbackEl.className = 'form-feedback warn';
    feedbackEl.textContent = `Partial dispatch (${req.id}): ${req.inFlightQuantity} en route, ${req.remainingQuantity} pending a vehicle.`;
  } else {
    feedbackEl.className = 'form-feedback success';
    feedbackEl.textContent = `Dispatched ${req.id} to ${req.location}.`;
  }

  const noteInput = formEl.querySelector('#req-note');
  if (noteInput) {
    noteInput.value = '';
  }
  return result;
}

/**
 * Wires simulation buttons, scenario triggers, theme toggle, log filter, and request form.
 * Returns a teardown function that clears active intervals, timers, and listeners.
 * @param {object} params - Control wiring inputs.
 * @returns {() => void} Cleanup callback.
 */
export function bindControls({ elements, getSwarm, onReset, onRender, onSortToggle }) {
  let autoTimer = null;
  let toastTimer = null;
  let sortByPriority = false;

  const prefersDark =
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
  let theme = prefersDark ? 'dark' : 'light';

  function applyTheme(nextTheme) {
    theme = nextTheme;
    document.documentElement.setAttribute('data-theme', theme);
    if (elements.btnThemeToggle) {
      const isDark = theme === 'dark';
      elements.btnThemeToggle.setAttribute('aria-pressed', String(isDark));
      elements.btnThemeToggle.textContent = isDark ? '☀ Light Mode' : '🌙 Dark Mode';
    }
  }

  applyTheme(theme);

  function showToast(message) {
    if (!elements.scenarioToast) {
      return;
    }
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
    }
    elements.scenarioToast.textContent = message;
    elements.scenarioToast.className = 'scenario-toast visible';
    toastTimer = setTimeout(() => {
      elements.scenarioToast.textContent = '';
      elements.scenarioToast.className = 'scenario-toast';
      toastTimer = null;
    }, 4500);
  }

  function stopAuto() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    elements.btnToggleAuto.setAttribute('aria-pressed', 'false');
    elements.btnToggleAuto.textContent = '▶ Auto-Run: Off';
  }

  function onToggleAuto() {
    if (autoTimer !== null) {
      stopAuto();
      return;
    }
    elements.btnToggleAuto.setAttribute('aria-pressed', 'true');
    elements.btnToggleAuto.textContent = '⏸ Auto-Run: On';
    autoTimer = setInterval(() => {
      getSwarm().tick();
      onRender();
    }, 1800);
  }

  function onStep() {
    getSwarm().tick();
    onRender();
  }

  function onResetClick() {
    stopAuto();
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (elements.scenarioToast) {
      elements.scenarioToast.textContent = '';
      elements.scenarioToast.className = 'scenario-toast';
    }
    if (elements.advisorOutput) {
      elements.advisorOutput.replaceChildren();
      elements.advisorOutput.className = 'advisor-box';
    }
    onReset();
  }

  function onThemeClick() {
    applyTheme(theme === 'dark' ? 'light' : 'dark');
  }

  function onFlood() {
    getSwarm().runScenario('flood_zone_b');
    showToast('Scenario triggered: Floodwaters rising in Zone B — RouteAgent re-evaluating active routes.');
    onRender();
  }

  function onBridge() {
    getSwarm().runScenario('bridge_collapse');
    showToast('Scenario triggered: Kaveri Main Bridge collapsed — detours active.');
    onRender();
  }

  function onWater() {
    getSwarm().runScenario('water_outage');
    showToast('Scenario triggered: North Ridge Depot out of water — switching to backup suppliers.');
    onRender();
  }

  function onLogFilterChange() {
    onRender();
  }

  function onNavToggle() {
    if (!elements.sidebar || !elements.btnNavToggle) {
      return;
    }
    const isOpen = elements.sidebar.classList.toggle('nav-open');
    elements.btnNavToggle.setAttribute('aria-expanded', String(isOpen));
  }

  function onNavLinkClick(event) {
    for (const link of elements.navLinks || []) {
      link.classList.remove('active');
      link.removeAttribute('aria-current');
    }
    event.currentTarget.classList.add('active');
    event.currentTarget.setAttribute('aria-current', 'page');
    if (elements.sidebar?.classList.contains('nav-open')) {
      elements.sidebar.classList.remove('nav-open');
      elements.btnNavToggle?.setAttribute('aria-expanded', 'false');
    }
  }

  function onNewOrderClick() {
    elements.formSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    elements.zoneSelect?.focus();
  }

  function onSortOrdersClick() {
    sortByPriority = !sortByPriority;
    if (elements.btnSortOrders) {
      elements.btnSortOrders.setAttribute('aria-pressed', String(sortByPriority));
      elements.btnSortOrders.textContent = sortByPriority ? 'Sort: Priority' : 'Sort: Newest';
    }
    if (typeof onSortToggle === 'function') {
      onSortToggle(sortByPriority);
    }
    onRender();
  }

  function onLayerChange() {
    onRender();
  }

  async function onAskAdvisorClick() {
    const out = elements.advisorOutput;
    const btn = elements.btnAskAdvisor;
    if (!out || !btn) {
      return;
    }
    btn.disabled = true;
    out.className = 'advisor-box visible';
    out.textContent = 'Requesting operational summary...';

    const snap = getSwarm().getSnapshot();
    const rawPayload = {
      orders: snap.orders,
      hazards: snap.zones,
      logs: snap.activityLog
    };

    const renderAdvice = (data) => {
      const sourceLabel = data.source === 'gemini' ? 'Gemini' : 'Rules';
      out.replaceChildren();
      const header = createHtmlElement(document, 'div', { class: 'advisor-header' });
      header.appendChild(createHtmlElement(document, 'span', {}, 'Operational Advisor'));
      header.appendChild(
        createHtmlElement(document, 'span', { class: 'advisor-source-badge' }, `Source: ${sourceLabel}`)
      );
      out.appendChild(header);
      out.appendChild(createHtmlElement(document, 'p', { class: 'advisor-summary' }, data.summary));
      out.appendChild(
        createHtmlElement(document, 'p', { class: 'advisor-next' }, `Next action: ${data.nextAction}`)
      );
    };

    try {
      const response = await fetch('/api/advise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rawPayload)
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      renderAdvice(await response.json());
    } catch {
      const validated = validateAdvisorPayload(rawPayload);
      if (validated.valid) {
        renderAdvice(buildRuleBasedAdvice(validated.value));
      } else {
        out.textContent = 'Advisor unavailable right now; core rule-based swarm continues normally.';
      }
    } finally {
      btn.disabled = false;
    }
  }

  function onFormSubmit(event) {
    event.preventDefault();
    handleRequestSubmit({
      formEl: elements.requestForm,
      feedbackEl: elements.formFeedback,
      swarm: getSwarm()
    });
    onRender();
  }

  elements.btnToggleAuto.addEventListener('click', onToggleAuto);
  elements.btnStep.addEventListener('click', onStep);
  elements.btnReset.addEventListener('click', onResetClick);
  elements.btnThemeToggle?.addEventListener('click', onThemeClick);
  elements.btnFlood.addEventListener('click', onFlood);
  elements.btnBridge.addEventListener('click', onBridge);
  elements.btnWater.addEventListener('click', onWater);
  elements.logFilter?.addEventListener('change', onLogFilterChange);
  elements.btnNavToggle?.addEventListener('click', onNavToggle);
  elements.btnNewOrder?.addEventListener('click', onNewOrderClick);
  elements.btnSortOrders?.addEventListener('click', onSortOrdersClick);
  elements.btnAskAdvisor?.addEventListener('click', onAskAdvisorClick);
  elements.layerRoutes?.addEventListener('change', onLayerChange);
  elements.layerHazards?.addEventListener('change', onLayerChange);
  elements.layerVehicles?.addEventListener('change', onLayerChange);
  for (const link of elements.navLinks || []) {
    link.addEventListener('click', onNavLinkClick);
  }
  elements.requestForm.addEventListener('submit', onFormSubmit);

  return function cleanup() {
    stopAuto();
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    elements.btnToggleAuto.removeEventListener('click', onToggleAuto);
    elements.btnStep.removeEventListener('click', onStep);
    elements.btnReset.removeEventListener('click', onResetClick);
    elements.btnThemeToggle?.removeEventListener('click', onThemeClick);
    elements.btnFlood.removeEventListener('click', onFlood);
    elements.btnBridge.removeEventListener('click', onBridge);
    elements.btnWater.removeEventListener('click', onWater);
    elements.logFilter?.removeEventListener('change', onLogFilterChange);
    elements.btnNavToggle?.removeEventListener('click', onNavToggle);
    elements.btnNewOrder?.removeEventListener('click', onNewOrderClick);
    elements.btnSortOrders?.removeEventListener('click', onSortOrdersClick);
    elements.btnAskAdvisor?.removeEventListener('click', onAskAdvisorClick);
    elements.layerRoutes?.removeEventListener('change', onLayerChange);
    elements.layerHazards?.removeEventListener('change', onLayerChange);
    elements.layerVehicles?.removeEventListener('change', onLayerChange);
    for (const link of elements.navLinks || []) {
      link.removeEventListener('click', onNavLinkClick);
    }
    elements.requestForm.removeEventListener('submit', onFormSubmit);
  };
}
