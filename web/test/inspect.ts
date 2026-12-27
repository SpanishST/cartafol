import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright-core';

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
/** À chaque écran, en grand et en petit : rien ne déborde, et axe ne trouve pas de défaut d'accessibilité. */
export const creerInspecteur = (x: Page, defauts: string[], captures?: string) => async (nom: string) => {
  for (const [largeur, hauteur] of [[1440, 960], [390, 844]] as const) {
    await x.setViewportSize({ width: largeur, height: hauteur });
    await x.waitForTimeout(250);
    if (!(await x.locator('.marque').filter({ visible: true }).count())) defauts.push(`${nom} ${largeur}px : logo absent`);
    const deborde = await x.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (deborde > 0) defauts.push(`${nom} ${largeur}px : déborde de ${deborde}px`);
    if (!(await x.evaluate(() => 'axe' in window))) await x.evaluate(fs.readFileSync(axe, 'utf8'));
    const { violations } = await x.evaluate(() => (window as any).axe.run()) as { violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] };
    for (const v of violations) defauts.push(`${nom} ${largeur}px : ${v.id} ${v.nodes.slice(0, 2).map((n) => `${n.html.slice(0, 140)} ${n.failureSummary.slice(0, 200)}`).join(' | ')}`);
    if (captures) await x.screenshot({ path: path.join(captures, `${nom}-${largeur}.png`), fullPage: true });
  }
  await x.setViewportSize({ width: 1440, height: 960 });
};
