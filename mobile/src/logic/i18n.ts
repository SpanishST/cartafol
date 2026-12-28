import { createT, parseMessage, type Key, type Message, type Params } from '../../../core/src/shared/i18n.ts';

export const t = createT(true);
/** A message to keep on disk, translated only when it is shown. */
export const msg = (m: Key, p?: Params): Message => (p ? { m, p } : { m });
export const toText = (kept: string | null) => { const { m, p } = parseMessage(kept ?? ''); return t(m as Key, p); };
