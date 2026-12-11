const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../../app/js/utils.js'), 'utf8').replace(/^export /gm, ''), context);
const source = fs.readFileSync(path.join(__dirname, '../../app/js/data.js'), 'utf8').replace(/\r\n/g, '\n');
for (const name of ['cacheBookingLookup', 'updateBookingQueueRecord']) {
  const start = source.indexOf('export function ' + name + '(');
  vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2).replace(/^export /, ''), context);
}
module.exports = context.updateBookingQueueRecord;
