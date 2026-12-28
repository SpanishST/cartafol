import * as BackgroundTask from 'expo-background-task';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { batchFromFrench, linkFromFrench } from '../logic/french-storage.ts';

/** Moves what version 1.2.0 and older kept under French names. Loaded before the modules that read the new names. */
const attempt = (f: () => void) => { try { f(); } catch (e) { console.info('old data left as it is', e); } };
const moveKey = (from: string, to: string, convert: (value: string) => string) => attempt(() => {
  const value = SecureStore.getItem(from);
  if (value === null) return;
  if (SecureStore.getItem(to) === null) SecureStore.setItem(to, convert(value));
  void SecureStore.deleteItemAsync(from);
});
moveKey('langue', 'language', (l) => l);
moveKey('liaison', 'serverLink', (l) => JSON.stringify(linkFromFrench(l)));

/** Pages not sent yet exist nowhere else: a batch only leaves the old folder once it is complete in the new one. */
const old = new Directory(Paths.document, 'lots'), batches = new Directory(Paths.document, 'batches');
if (old.exists) {
  attempt(() => batches.create({ intermediates: true, idempotent: true }));
  for (const d of old.list()) attempt(() => {
    if (!(d instanceof Directory)) return;
    const description = new File(d, 'lot.json');
    if (!description.exists) return;
    const batch = batchFromFrench(description.textSync());
    new File(d, 'batch.json').writeSync(JSON.stringify(batch));
    d.moveSync(new Directory(batches, batch.id));
    new File(batches, batch.id, 'lot.json').delete();
  });
  attempt(() => { if (!old.list().length) old.delete(); });
  // The copies of opened documents come back from the server.
  attempt(() => { const kept = new Directory(Paths.document, 'gardes'); if (kept.exists) kept.delete(); });
  void BackgroundTask.unregisterTaskAsync('cartafol-envois').catch(() => {});
}
