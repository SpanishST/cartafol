import { NO_USAGE, type Engine } from '@cartafol/core/engine.ts';
import type { Browser } from 'playwright-core';
import sharp from 'sharp';

/** Made-up papers. The page number is hidden in the colour of a corner: the fake model uses it to "read". */
type Paper = { text: string; start: boolean };
export const PAPERS: Record<number, Paper> = {
  1: { start: true, text: '# Valley Electricity\n\nBill of 18 March 2026, contract 7741-203\n\n| Item | Amount |\n|---|---|\n| Standing charge | €14.10 |\n| Electricity used, 312 kWh | €70.10 |\n\n**Total to pay €84.20**\n\nDue by 4 April 2026' },
  2: { start: false, text: '## Details of use\n\nReading of 14 January: 20,114 kWh\n\nReading of 15 March: 20,426 kWh' },
  3: { start: true, text: '# Verdier Stores\n\nWashing machine warranty certificate, contract no. 40-218\n\nBought on 9 January 2026\n\nPrice €449.00' },
  4: { start: false, text: '## What the warranty covers\n\nParts and labour covered for 24 months.' },
  5: { start: true, text: '# Doctor Anne Marshall\n\nOn [illegible] February 2026\n\nParacetamol 1 g, three times a day for five days' },
  6: { start: true, text: '# Linden Lettings\n\nRent receipt for March 2026\n\nRent and charges: €712.00' },
  7: { start: true, text: '# Bank statement\n\nAs of 31 March 2026\n\nClosing balance €1,284.55' },
  8: { start: true, text: '# Perrin Garage\n\nInvoice of 2 February 2026\n\nOil change and filters, total €139.90' },
};
const field = (key: string, kind: 'date' | 'amount' | 'reference', value: string, quote: string) => ({ key, kind, value, page: 1, quote });
const CLASSIFICATIONS: [RegExp, object][] = [
  [/Valley Electricity/, { title: 'March electricity bill', description: 'Use from 14 January to 15 March, due by 4 April.', type: 'invoice', category: 'Housing', sender: 'Valley Electricity', document_date: '2026-03-18', possible_dates: [], fields: [field('total amount', 'amount', '84.20', 'Total to pay €84.20'), field('due date', 'date', '2026-04-04', 'Due by 4 April 2026'), field('contract number', 'reference', '7741-203', 'contract 7741-203')] }],
  [/Verdier/, { title: 'Washing machine warranty', description: 'Parts and labour covered for two years.', type: 'warranty', category: 'Purchases', sender: 'Verdier Stores', document_date: '2026-01-09', possible_dates: [], fields: [field('price', 'amount', '494.00', 'Price €449.00')] }],
  [/Marshall/, { title: 'Paracetamol prescription', description: 'Five-day treatment.', type: 'prescription', category: 'Health', sender: 'Doctor Anne Marshall', document_date: '', possible_dates: ['2026-02-11', '2026-02-17'], fields: [] }],
  [/Linden/, { title: 'March rent receipt', description: 'Rent and charges paid for March.', type: 'receipt', category: 'Housing', sender: 'Linden Lettings', document_date: '2026-03-31', possible_dates: [], fields: [field('rent and charges', 'amount', '712.00', 'Rent and charges: €712.00')] }],
  [/Bank statement/, { title: 'March bank statement', description: 'Balance at the end of the month.', type: 'statement', category: 'Bank', sender: '', document_date: '2026-03-31', possible_dates: [], fields: [field('balance', 'amount', '1284.55', 'Closing balance €1,284.55')] }],
  [/Perrin Garage/, { title: 'Car service', description: 'Oil and filter change.', type: 'invoice', category: 'Other', sender: 'Perrin Garage', document_date: '2026-02-02', possible_dates: [], fields: [field('total amount', 'amount', '139.90', 'total €139.90')] }],
];

export const draw = async (browser: Browser): Promise<Record<number, Buffer>> => {
  const page = await browser.newPage({ viewport: { width: 900, height: 1240 } }), images: Record<number, Buffer> = {};
  for (const [n, { text }] of Object.entries(PAPERS)) {
    const html = text.split('\n').filter((l) => l && !/^\|-/.test(l)).map((l) => (l.startsWith('# ') ? `<h1>${l.slice(2)}</h1>` : l.startsWith('## ') ? `<h2>${l.slice(3)}</h2>` : l.startsWith('|') ? `<p class="l">${l.split('|').slice(1, 3).map((x) => `<span>${x}</span>`).join('')}</p>` : `<p>${l.replaceAll('**', '').replace('[illegible]', '<s>&nbsp;14&nbsp;</s>')}</p>`)).join('');
    await page.setContent(`<style>body{margin:0;padding:110px 90px;font:24px/1.7 Georgia;background:#fdfdfb}h1{font-size:42px}.l{display:flex;justify-content:space-between;border-bottom:1px solid #999}s{background:#333;color:#333}i{position:fixed;left:0;top:0;width:60px;height:60px;background:rgb(${Number(n) * 20},0,0)}</style><i></i>${html}`);
    images[Number(n)] = await page.screenshot({ type: 'jpeg', quality: 90 });
  }
  await page.close();
  return images;
};

const AXES = [/electric|power|energy/i, /washing machine|washer|warranty/i, /prescription|medicine|health/i, /rent\b|receipt/i, /account|bank/i, /\bcar\b|garage|oil change/i, /bill|invoice/i];
export const fakeModel = () => {
  const m = {
    delay: 0, outage: '',
    /** Names of the categories in another language. */
    names: {} as Record<string, string>,
    async ask(d) {
      await new Promise((r) => setTimeout(r, m.delay));
      if (m.outage) throw new Error(m.outage);
      const read = async (jpeg: Buffer) => {
        const { channels: [r, g] } = await sharp(await sharp(jpeg).extract({ left: 5, top: 5, width: 20, height: 20 }).toBuffer()).stats();
        const p = g!.mean > 60 ? PAPERS[1]! : PAPERS[Math.round(r!.mean / 20)]!; // no corner: the sample invoice of the settings
        return { content: p.text, starts_document: p.start, corners: p === PAPERS[7] ? [[100, 60], [900, 60], [900, 940], [100, 940]].map(([x, y]) => ({ x, y })) : [] }; // the statement is cropped
      };
      const v = d.name === 'extraction' ? { pages: await Promise.all(d.images!.map(read)) }
        : d.name === 'sorting' ? { documents: JSON.parse(d.text).documents.filter((x: { title: string }) => /Car/.test(x.title)).map((x: { id: number }) => x.id) }
          : ((c) => ({ ...c, category: m.names[c.category] ?? c.category }))(CLASSIFICATIONS.find(([r]) => r.test(d.text))![1] as { category: string });
      return { value: d.schema.parse(v), usage: NO_USAGE };
    },
    async embed(texts) { return { vectors: texts.map((t) => Float32Array.from([0.2, ...AXES.map((a) => (a.test(t) ? 1 : 0))])), usage: NO_USAGE }; },
  } as Engine & { delay: number; outage: string; names: Record<string, string> };
  return m;
};
