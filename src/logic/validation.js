import { HAZARD_LEVELS, SUPPLY_ITEMS } from '../bus/events.js';

const ITEM_SET = new Set(SUPPLY_ITEMS);
const HAZARD_SET = new Set(HAZARD_LEVELS);

/**
 * Sanitizes plain text input by trimming, stripping control chars, and capping length.
 * @param {unknown} raw - Untrusted text input.
 * @param {number} [maxLength=120] - Maximum allowed character count.
 * @returns {string} Sanitized plain string.
 */
export function sanitizeText(raw, maxLength = 120) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates whether a hazard level string is supported.
 * @param {unknown} level - Candidate hazard level.
 * @returns {boolean} True if valid.
 */
export function isValidHazardLevel(level) {
  return typeof level === 'string' && HAZARD_SET.has(level);
}

/**
 * Validates and normalizes an incoming relief request payload.
 * @param {unknown} input - Raw request object.
 * @param {Set<string> | Array<string>} validZoneIds - Allowed zone IDs.
 * @returns {{ valid: true, value: object } | { valid: false, errors: Array<string> }} Validation result.
 */
export function validateReliefRequest(input, validZoneIds) {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: ['Request must be a non-null object'] };
  }

  const zoneSet = validZoneIds instanceof Set ? validZoneIds : new Set(validZoneIds || []);
  const location = sanitizeText(input.location, 32);
  if (!location || !zoneSet.has(location)) {
    errors.push(`Invalid or unknown destination zone: "${location || ''}"`);
  }

  const item = sanitizeText(input.item, 32).toLowerCase();
  if (!ITEM_SET.has(item)) {
    errors.push(`Invalid supply item: "${item || ''}"`);
  }

  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
    errors.push('Quantity must be a whole number between 1 and 10,000');
  }

  const urgency = Number(input.urgency);
  if (!Number.isInteger(urgency) || urgency < 1 || urgency > 5) {
    errors.push('Urgency must be a whole number between 1 and 5');
  }

  const peopleAffected = Number(input.peopleAffected);
  if (!Number.isInteger(peopleAffected) || peopleAffected < 1 || peopleAffected > 1000000) {
    errors.push('People affected must be a whole number of at least 1');
  }

  const waitingMinutes = input.waitingMinutes === undefined ? 0 : Number(input.waitingMinutes);
  if (!Number.isFinite(waitingMinutes) || waitingMinutes < 0 || waitingMinutes > 100000) {
    errors.push('Waiting time must be a non-negative finite number');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const id = sanitizeText(input.id, 40) || undefined;
  const note = sanitizeText(input.note, 200) || undefined;

  return {
    valid: true,
    value: {
      ...(id ? { id } : {}),
      location,
      item,
      quantity,
      urgency,
      peopleAffected,
      waitingMinutes,
      ...(note ? { note } : {})
    }
  };
}
