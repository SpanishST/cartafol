import { loadEnv, readConfig } from './config.ts';
import { toText, inLanguage, systemLanguage, t } from './i18n.ts';
import { showLink } from './link.ts';
import { reasonOf, stackOf } from './log.ts';
import { createServer } from './server.ts';

try {
  loadEnv();
  const config = inLanguage(systemLanguage(), () => readConfig());
  const s = await createServer(config, { print: console.log, onLink: (link) => void inLanguage(systemLanguage(), () => showLink(link)) });
  // Only a witness: the program stops as it would have.
  process.on('uncaughtExceptionMonitor', (e) => s.log.error('system', 'Cartafol stopped on an error: {reason}', { params: reasonOf(e), details: { stack: stackOf(e) } }));
  await s.app.listen({ host: config.CARTAFOL_HOST, port: config.PORT });
  inLanguage(systemLanguage(), () => {
    console.log(t('Cartafol is listening on {address}', { address: s.app.listeningOrigin }));
    if (s.tokenFile) console.log(t('Access token: {file}', { file: s.tokenFile }));
    if (!s.settings.read().OPENROUTER_API_KEY) console.log(t('No model key: enter it in the web interface, on the AI engine page. Uploads are kept and will be read as soon as it is there.'));
  });
  let done = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { if (!done) { done = true; void s.close().then(() => process.exit(0)); } });
} catch (e) { console.error(inLanguage(systemLanguage(), () => toText(e))); process.exit(1); }
