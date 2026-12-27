import assert from 'node:assert/strict';
import { test } from 'node:test';
import { controler } from '../src/harness.ts';
import { decouper, fusionner, requeteFts } from '../src/search.ts';

const pages = ['# Garage Perrin\n\n| Total TTC | **1 389,00 €** |\n\nle 1[illisible] février 2026, payé d’avance'];
const champ = (nature: 'date' | 'montant' | 'autre', valeur: string, citation: string) => controler({ cle: 'x', nature, valeur, page: 1, citation }, pages);

test('contrôle : accepte une preuve malgré la mise en forme', () => {
  assert.equal(champ('montant', '1389.00', 'Total TTC 1 389,00 €'), null);
  assert.equal(champ('montant', '1389', '1 389,00 €'), null);
  assert.equal(champ('autre', 'oui', "payé d'avance"), null);
});
test('contrôle : refuse ce qui n’est pas prouvé', () => {
  assert.equal(champ('montant', '1398.00', 'Total TTC 1 389,00 €'), 'montant absent de la citation');
  assert.equal(champ('montant', '12.00', 'Remise 12,00 €'), 'citation introuvable');
  assert.equal(champ('date', '2026-02-31', 'février 2026'), 'date impossible');
  assert.equal(champ('autre', 'x', ' '), 'aucune citation');
});
test('découpage : jamais deux pages dans un passage, rien de perdu', () => {
  const long = Array.from({ length: 200 }, (_, i) => `ligne ${i} du contrat`).join('\n');
  const p = decouper('t', 'desc', [long, 'z'.repeat(4000)]);
  assert.ok(p.every((x) => x.texte.length <= 1601));
  assert.equal(p.filter((x) => x.page === 1).slice(1).map((x) => x.texte).join('\n'), long);
  assert.equal(p.filter((x) => x.page === 2).map((x) => x.texte).join('').length, 4000);
});
test('recherche : requête FTS sans syntaxe dangereuse', () => {
  assert.equal(requeteFts('contrat n° "40" AND (x* OR'), '"contrat" OR "40" OR "AND"');
  assert.equal(requeteFts('?!'), '');
});
test('fusion : un document bien classé dans les deux listes passe devant', () => {
  assert.deepEqual(fusionner([['a', 'b', 'b'], ['b', 'c']]), ['b', 'a', 'c']);
});
