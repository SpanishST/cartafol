import type { Key, Message, Params } from './shared/i18n.ts';

/** A message from this folder, whose translation is checked by the types. */
export const msg = (m: Key, p?: Params): Message => ({ m, ...(p ? { p } : {}) });
