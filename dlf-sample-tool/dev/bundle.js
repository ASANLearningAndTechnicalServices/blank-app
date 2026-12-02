/**
 * Builds the two-file version of the app for pasting into Apps Script:
 *   dist/Code.gs     = src/Code.gs + src/Lib.gs
 *   dist/Index.html  = src/Index.html with Styles and App inlined
 * The src/ files stay the source of truth; run `npm run bundle` after changing them.
 * `npm test` fails if dist/ is out of date.
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const DIST = path.join(__dirname, '..', 'dist');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

function build() {
  const banner = '// DLF Sample Tool — generated from src/Code.gs and src/Lib.gs. Do not edit here; edit src/ and run `npm run bundle`.\n\n';
  const code = banner + read('Code.gs').trimEnd() + '\n\n' + read('Lib.gs').trimEnd() + '\n';
  const index = read('Index.html').replace(/<\?!=\s*include\('([A-Za-z]+)'\);?\s*\?>/g, (m, name) => read(name + '.html'));
  if (/<\?/.test(index)) throw new Error('Bundled Index.html still contains a template tag');
  return { 'Code.gs': code, 'Index.html': index };
}

if (require.main === module) {
  fs.mkdirSync(DIST, { recursive: true });
  const out = build();
  for (const [f, text] of Object.entries(out)) fs.writeFileSync(path.join(DIST, f), text);
  console.log('Wrote ' + Object.keys(out).map((f) => 'dist/' + f).join(', '));
}

module.exports = { build, DIST };
