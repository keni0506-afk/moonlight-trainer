'use strict';

// Refresh after updating the midi-file dependency.
const { copyFileSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const dependency = dirname(require.resolve('midi-file/package.json'));
const output = resolve(__dirname, '../vendor');
const source = readFileSync(join(dependency, 'lib/midi-parser.js'), 'utf8')
  .replaceAll('\r\n', '\n')
  .replace(/module\.exports = parseMidi\s*$/, 'return parseMidi');
writeFileSync(join(output, 'midi-parser.js'),
  '// midi-file parser by Carter Thaxton (MIT). See midi-file-LICENSE.txt.\n' +
  'const parseImportedMidi = (() => {\n' + source + '\n})();\n');
copyFileSync(join(dependency, 'LICENSE.md'), join(output, 'midi-file-LICENSE.txt'));
