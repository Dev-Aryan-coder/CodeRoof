/** "2026-03-09" → "9.3.2026" */
function show(text) {
  const [y, m, d] = text.split('-').map(Number);
  return `${d}.${m}.${y}`;
}

module.exports = { show };
