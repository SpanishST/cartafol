import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright-core';

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
/** On each screen, large and small: nothing overflows, no heading is squeezed, and axe finds no accessibility defect. */
export const createInspector = (x: Page, defects: string[], screenshots?: string) => async (name: string) => {
  for (const [width, height] of [[1440, 960], [390, 844]] as const) {
    await x.setViewportSize({ width: width, height: height });
    await x.waitForTimeout(250);
    if (!(await x.locator('.brand').filter({ visible: true }).count())) defects.push(`${name} ${width}px: no logo`);
    const overflow = await x.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) defects.push(`${name} ${width}px: overflows by ${overflow}px`);
    const squeezed = await x.evaluate(() => [...document.querySelectorAll<HTMLElement>('h1,h2,h3')].filter((h) => h.offsetWidth > 1 && h.offsetWidth < 120 && h.offsetHeight > 1.5 * parseFloat(getComputedStyle(h).lineHeight)).map((h) => h.textContent));
    if (squeezed.length) defects.push(`${name} ${width}px: squeezed heading, ${squeezed.join(' | ')}`);
    if (!(await x.evaluate(() => 'axe' in window))) await x.evaluate(fs.readFileSync(axe, 'utf8'));
    const { violations } = await x.evaluate(() => (window as any).axe.run()) as { violations: { id: string; nodes: { html: string; failureSummary: string }[] }[] };
    for (const v of violations) defects.push(`${name} ${width}px: ${v.id} ${v.nodes.slice(0, 2).map((n) => `${n.html.slice(0, 140)} ${n.failureSummary.slice(0, 200)}`).join(' | ')}`);
    if (screenshots) await x.screenshot({ path: path.join(screenshots, `${name}-${width}.png`), fullPage: true });
  }
  await x.setViewportSize({ width: 1440, height: 960 });
};
