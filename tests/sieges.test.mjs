// Articles 152 et 172 du code électoral.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import commun from '../packages/commun/index.js';

const r = (voix, sieges, type) => commun.repartir(Object.entries(voix).map(([sigle, v]) => ({ sigle, voix: v })), sieges, type);

test('majorité absolue : tous les sièges, 50 % exactement ne suffit pas', () => {
  assert.deepEqual(r({ A: 501, B: 499 }, 7, 'legislatives').sieges, { A: 7 });
  assert.deepEqual(r({ A: 500, B: 300, C: 200 }, 7, 'legislatives').sieges, { A: 4, B: 2, C: 1 });
});
test('siège unique aux législatives : majorité simple', () => {
  assert.deepEqual(r({ A: 40, B: 35, C: 25 }, 1, 'legislatives'), { methode: 'majorite_simple', sieges: { A: 1 }, nonAttribues: 0 });
});
test('le reste va aux autres listes aux législatives, à toutes aux municipales', () => {
  const v = { A: 450, B: 300, C: 250 };
  // 25 sièges : 13 de prime, 12 au plus fort reste.
  assert.deepEqual(r(v, 25, 'legislatives').sieges, { A: 13, B: 7, C: 5 });   // 6,55 et 5,45
  assert.deepEqual(r(v, 25, 'municipales').sieges, { A: 18, B: 4, C: 3 });    // 5,4 / 3,6 / 3,0
});
test('moins de 5 % : exclue ; 5 % exactement : admise', () => {
  assert.equal(r({ A: 480, B: 471, C: 49 }, 61, 'municipales').sieges.C, undefined);
  assert.ok(r({ A: 480, B: 470, C: 50 }, 61, 'municipales').sieges.C >= 1);
});
test('cas que seul l’âge départage : non attribués', () => {
  assert.deepEqual(r({ A: 10, B: 10 }, 3, 'legislatives'), { methode: 'egalite_en_tete', sieges: {}, nonAttribues: 3 });
  assert.deepEqual(r({ A: 40, B: 30, C: 30 }, 3, 'legislatives'), { methode: 'proportionnelle', sieges: { A: 2 }, nonAttribues: 1 });
  assert.deepEqual(r({ A: 0, B: 0 }, 2, 'legislatives').methode, 'aucun_vote');
});
test('jamais plus de sièges que prévu (tirages)', () => {
  for (let i = 0; i < 20000; i++) {
    const n = 1 + i % 8, s = [1, 2, 3, 7, 25, 31, 41, 61][i % 8], v = {};
    for (let k = 0; k < n; k++) v['L' + k] = Math.floor(Math.random() ** 3 * 5000);
    const x = r(v, s, i % 2 ? 'municipales' : 'legislatives');
    assert.equal(Object.values(x.sieges).reduce((a, b) => a + b, 0) + x.nonAttribues, s, JSON.stringify({ v, s, x }));
  }
});
