export function element(tag, cls = '', text = '') {
  const node = document.createElement(tag);
  node.className = cls;
  if (text) node.textContent = text;
  return node;
}

export function button(cls, text, click) {
  const control = element('button', cls, text);
  control.type = 'button';
  if (click) control.addEventListener('click', click);
  return control;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

export function picture(id) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  use.setAttribute('href', '/scene-art.svg#' + id);
  svg.append(use);
  return svg;
}
