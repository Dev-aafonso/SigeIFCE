const { takeCoverage } = require('node:v8');

// Only loaded by the isolated HTTP test server. Flush before termination,
// including on Windows, where killing a process skips its exit hooks.
process.on('message', message => {
  if (message !== 'collect-http-coverage') return;
  takeCoverage();
  process.send('http-coverage-collected');
});
