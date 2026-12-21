// Formats reports, schema statements and changes in twelve dialects with different options.
import { readFileSync } from 'node:fs';
import { format } from '../dist/esm/index.js';

const read = (name) => readFileSync(new URL(`./inputs/${name}.sql`, import.meta.url), 'utf8');
const files = { report: read('report'), schema: read('schema'), changes: read('changes') };
const all = Object.values(files).join('\n');
const values = Array.from({ length: 500 }, (_, i) => `'value ${i}'`).join(', ');
const conditions = Array.from({ length: 300 }, (_, i) => `col${i} = ${i}`).join(' or ');
const run = (sql, language, options) => (i) => format(`${sql}\nselect ${i % 1000};`, { language, ...options });

export const cases = {
  'report postgresql': run(files.report, 'postgresql'),
  'schema postgresql': run(files.schema, 'postgresql'),
  'changes postgresql': run(files.changes, 'postgresql'),
  'all mysql upper case': run(all, 'mysql', { keywordCase: 'upper', functionCase: 'lower' }),
  'all mariadb': run(all, 'mariadb'),
  'all sqlite': run(all, 'sqlite'),
  'all bigquery': run(all, 'bigquery', { expressionWidth: 80 }),
  'all snowflake': run(all, 'snowflake'),
  'all transactsql tabular': run(all, 'transactsql', { indentStyle: 'tabularLeft' }),
  'all plsql': run(all, 'plsql', { logicalOperatorNewline: 'after' }),
  'all spark': run(all, 'spark'),
  'all standard sql': run(all, 'sql', { tabWidth: 4, linesBetweenQueries: 2 }),
  'short query': run('select id, name from users where id = ? and active = true', 'mysql', { params: ['7'] }),
  'long in list': run(`select * from t where c in (${values});`, 'sql'),
  'long or chain': run(`select * from t where ${conditions};`, 'sql'),
};
