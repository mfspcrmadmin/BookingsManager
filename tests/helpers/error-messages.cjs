const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../../app/js/app-feedback.js'), 'utf8');
// VM tests strip ES module imports. Load the real presentation helper too.
module.exports = source.slice(source.indexOf('export function simplifyErrorMessage('), source.indexOf('export function formatFeedbackMessage(')).replace('export ', '') + '\n';
