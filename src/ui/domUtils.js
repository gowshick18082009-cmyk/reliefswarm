/**
 * Safe DOM/SVG creation helpers using textContent (never innerHTML)
 * and shared hazard visual metadata (color + icon + text label).
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const HAZARD_META = Object.freeze({
  low: { symbol: '●', label: 'LOW', fill: '#ecfdf5', stroke: '#059669', text: '#065f46' },
  medium: { symbol: '▲', label: 'MED', fill: '#fefce8', stroke: '#ca8a04', text: '#854d0e' },
  high: { symbol: '◆', label: 'HIGH', fill: '#fff7ed', stroke: '#ea580c', text: '#9a3412' },
  blocked: { symbol: '✖', label: 'BLK', fill: '#fef2f2', stroke: '#dc2626', text: '#991b1b' }
});

/**
 * Creates an HTML element with attributes and optional plain textContent.
 * @param {Document} doc - Document instance.
 * @param {string} tag - HTML tag name.
 * @param {object} [attrs={}] - Attributes / properties.
 * @param {string} [text] - Optional textContent.
 * @returns {HTMLElement} Created element.
 */
export function createHtmlElement(doc, tag, attrs = {}, text) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) {
      node.setAttribute(key, String(value));
    }
  }
  if (text !== undefined) {
    node.textContent = String(text);
  }
  return node;
}

/**
 * Creates an SVG element with attributes and optional plain textContent.
 * @param {Document} doc - Document instance.
 * @param {string} tag - SVG tag name.
 * @param {object} [attrs={}] - SVG attributes.
 * @param {string} [text] - Optional textContent.
 * @returns {SVGElement} Created SVG element.
 */
export function createSvgElement(doc, tag, attrs = {}, text) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) {
      node.setAttribute(key, String(value));
    }
  }
  if (text !== undefined) {
    node.textContent = String(text);
  }
  return node;
}
