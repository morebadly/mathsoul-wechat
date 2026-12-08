const frame = window.frameElement;
const bindings = new WeakMap();

export function t(source, values) {
  return frame.stageLanguage?.t(source, values)
    ?? (values ? source.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match) : source);
}

export function feedback(source) {
  return frame.stageLanguage?.feedback(source) ?? source;
}

function apply(element, attribute, render) {
  const text = render();
  if (attribute) {
    if (element.getAttribute(attribute) !== text) element.setAttribute(attribute, text);
  } else if (element.textContent !== text) {
    element.textContent = text;
  }
}

export function bindCopy(element, render, attribute = '') {
  if (!bindings.has(element)) {
    bindings.set(element, new Map());
    element.setAttribute('data-stage-copy', '');
  }
  bindings.get(element).set(attribute, render);
  apply(element, attribute, render);
}

export function setCopy(element, source, values, attribute) {
  bindCopy(element, () => t(source, values), attribute);
}

for (const element of document.querySelectorAll('[data-stage-text], [data-stage-attributes]')) {
  if (element.hasAttribute('data-stage-text')) setCopy(element, element.textContent.trim());
  for (const attribute of (element.dataset.stageAttributes ?? '').split(' ').filter(Boolean)) {
    setCopy(element, element.getAttribute(attribute), undefined, attribute);
  }
}

function refreshLanguage() {
  document.documentElement.lang = frame.stageLanguage?.language ?? 'zh-CN';
  for (const element of document.querySelectorAll('[data-stage-copy]')) {
    for (const [attribute, render] of bindings.get(element)) apply(element, attribute, render);
  }
}

frame.refreshStageLanguage = refreshLanguage;
refreshLanguage();
