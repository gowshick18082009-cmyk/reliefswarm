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
 * Wires simulation buttons, scenario triggers, and the relief request form.
 * Returns a teardown function that clears active intervals and listeners.
 * @param {object} params - Control wiring inputs.
 * @returns {() => void} Cleanup callback.
 */
export function bindControls({ elements, getSwarm, onReset, onRender }) {
  let autoTimer = null;

  function stopAuto() {
    if (autoTimer !== null) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
    elements.btnToggleAuto.setAttribute('aria-pressed', 'false');
    elements.btnToggleAuto.textContent = 'Auto-Run: Off';
  }

  function onToggleAuto() {
    if (autoTimer !== null) {
      stopAuto();
      return;
    }
    elements.btnToggleAuto.setAttribute('aria-pressed', 'true');
    elements.btnToggleAuto.textContent = 'Auto-Run: On';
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
    onReset();
  }

  function onFlood() {
    getSwarm().runScenario('flood_zone_b');
    onRender();
  }

  function onBridge() {
    getSwarm().runScenario('bridge_collapse');
    onRender();
  }

  function onWater() {
    getSwarm().runScenario('water_outage');
    onRender();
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
  elements.btnFlood.addEventListener('click', onFlood);
  elements.btnBridge.addEventListener('click', onBridge);
  elements.btnWater.addEventListener('click', onWater);
  elements.requestForm.addEventListener('submit', onFormSubmit);

  return function cleanup() {
    stopAuto();
    elements.btnToggleAuto.removeEventListener('click', onToggleAuto);
    elements.btnStep.removeEventListener('click', onStep);
    elements.btnReset.removeEventListener('click', onResetClick);
    elements.btnFlood.removeEventListener('click', onFlood);
    elements.btnBridge.removeEventListener('click', onBridge);
    elements.btnWater.removeEventListener('click', onWater);
    elements.requestForm.removeEventListener('submit', onFormSubmit);
  };
}
