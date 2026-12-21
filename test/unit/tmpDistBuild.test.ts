import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';

const cjsPath = path.resolve('dist/cjs/index.js');
const esmPath = path.resolve('dist/esm/index.js');

// The other tests only use the source code. This one tests the output of "pnpm run build".
// It's skipped when the library hasn't been built.
const describeBuild = existsSync(cjsPath) && existsSync(esmPath) ? describe : describe.skip;

describeBuild('Build output', () => {
  const runNode = (...args: string[]) => execFileSync('node', args, { encoding: 'utf8' });

  const formatQuery = `console.log(format('select count(*), a.b from t', { language: 'mysql' }))`;
  const formattedQuery = 'select\n  count(*),\n  a.b\nfrom\n  t\n';

  it('can be used as CommonJS module', () => {
    const script = `const { format } = require(${JSON.stringify(cjsPath)}); ${formatQuery}`;
    expect(runNode('-e', script)).toBe(formattedQuery);
  });

  it('can be used as ES module', () => {
    const script = `import { format } from ${JSON.stringify(esmPath)}; ${formatQuery}`;
    expect(runNode('--input-type=module', '-e', script)).toBe(formattedQuery);
  });
});
