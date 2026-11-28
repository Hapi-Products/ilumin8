import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
if (!path) throw new Error('Pass the path to Ilumin8.icon/icon.json.');
const icon = JSON.parse(readFileSync(path, 'utf8'));
const fills = icon.groups.flatMap(group => group.layers.flatMap(layer => layer['fill-specializations'] ?? []));
function color(appearance) {
  const fill = fills.find(fill => fill.appearance === appearance && fill.value?.solid?.startsWith('display-p3:'));
  if (!fill) throw new Error('A Display P3 accent is missing from the Icon Composer source.');
  const values = fill.value.solid.split(':')[1].split(',').map(Number);
  return values.slice(0, 3).join(' ');
}
writeFileSync(new URL('../src/brand.css', import.meta.url), `/* Generated from the Ilumin8 Icon Composer fills. */
:root {
  --icon-gold: color(display-p3 ${color(undefined)});
  --icon-gold-dark: color(display-p3 ${color('dark')});
}
`);
