import fs from 'node:fs';
import path from 'node:path';

const [, , host, output] = process.argv;
const { connection, pluginUpgrades = [] } = JSON.parse(fs.readFileSync(host, 'utf8'));
if (connection !== 'local') process.exit(0);
for (const { source, files, stock } of pluginUpgrades) {
  const dir = path.resolve(path.dirname(host), source);
  const name = path.basename(dir);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(name)) throw Error('Invalid upgrade directory');
  const dest = path.join(output, name);
  fs.mkdirSync(output, { recursive: true });
  fs.mkdirSync(dest);
  for (const file of files) {
    if (path.basename(file) !== file) throw Error('Invalid upgrade filename');
    fs.copyFileSync(path.join(dir, file), path.join(dest, file));
  }
  fs.writeFileSync(path.join(output, name + '.stock'), stock);
}
