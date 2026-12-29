/** "2026-03-09" → "9.3.2026" */
function show(text) {
  const [y, m, d] = text.split('-').map(Number);
  return `${d}.${m}.${y}`;
}

/** Is this a real day, written as YYYY-MM-DD? */
function isDate(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

module.exports = { show, isDate };
