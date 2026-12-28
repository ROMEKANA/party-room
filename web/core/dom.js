export const $ = id => document.getElementById(id);
export function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value != null) node.textContent = value;
  return node;
}
export function button(text, callback, cls = 'control') {
  const b = el('button',cls,text);
  b.type = 'button';
  b.onclick = callback;
  return b;
}
