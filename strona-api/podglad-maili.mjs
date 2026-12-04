/* Podgląd obu e-maili bez wysyłania: node strona-api/podglad-maili.mjs → strona-api/podglad/*.html i *.txt */
import { mkdirSync, writeFileSync } from 'node:fs';
import { list } from './src/index.js';
const tu = new URL('./podglad/', import.meta.url);
mkdirSync(tu, { recursive: true });
const env = { STRONA: 'https://releafapp.pl', NADAWCA: 'kontakt@releafapp.pl', ADMINISTRATOR: 'Marcel Rybicki' };
for (const [nazwa, opiekun] of [['mail-wlasny', false], ['mail-opiekun', true]]) {
  const l = list(env, 'przyklad@example.pl', opiekun, 'PRZYKLADOWY-TOKEN');
  writeFileSync(new URL(nazwa + '.html', tu), l.html);
  writeFileSync(new URL(nazwa + '.txt', tu), 'Temat: ' + l.temat + '\n\n' + l.tekst + '\n');
  console.log(nazwa, '·', l.temat);
}
