// Lets browsers on other websites call the API.
// DEMO: open to every origin on purpose, so /codebase-security reports it.
function allowAll(req, res, next) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  next();
}

module.exports = { allowAll };
