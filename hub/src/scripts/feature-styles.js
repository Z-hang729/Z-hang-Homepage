// Styles for click-to-load tools travel with their feature module rather than
// as blocking CSS on unrelated public pages.
export function installFeatureStyles(id, css) {
  if (document.getElementById(id)) return;
  const style = document.createElement('style');
  style.id = id;
  style.textContent = css;
  document.head.append(style);
}
