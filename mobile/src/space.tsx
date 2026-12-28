import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import type { Space } from '../../core/src/shared/contract.ts';
import { SPACES_QUERY } from './document.ts';
import { t } from './logic/i18n.ts';
import { rememberSpace } from './native/api.ts';
import { Button, Chip, Question, Txt, useTheme } from './ui.tsx';

/** The spaces to tap, in the "pages ready" screen and when correcting. */
export const SpaceChoice = ({ spaces, chosen, choose }: { spaces: Space[]; chosen: number | null; choose: (id: number) => void }) => <View style={{ gap: 8 }}><Txt bold size={15}>{t('Space')}</Txt>
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{spaces.map((e) => <Chip key={e.id} title={e.name} active={e.id === chosen} onPress={() => choose(e.id)} />)}</View></View>;

type Reply = { space: number | null } | null;
const Context = createContext<() => Promise<Reply>>(async () => ({ space: null }));
/** Asks for the space of an upload that leaves without going through a screen. Returns null if the user gives up; asks nothing if there is only one space. */
export const useAskSpace = () => useContext(Context);
export const SpaceProvider = ({ children }: { children: ReactNode }) => {
  useTheme();
  const client = useQueryClient(), [question, setQuestion] = useState<{ spaces: Space[]; reply: (r: Reply) => void } | null>(null);
  const ask = async (): Promise<Reply> => {
    // Silent server: the upload must not wait, what the phone knows is enough. Without anything, it will go to the default space.
    const known = () => client.getQueryData<{ list: Space[] }>(SPACES_QUERY.queryKey)?.list ?? [];
    const spaces = await Promise.race([client.fetchQuery(SPACES_QUERY).then((d) => d.list, known), new Promise<Space[]>((r) => { setTimeout(() => r(known()), 5000); })]);
    return spaces.length < 2 ? { space: null } : new Promise((reply) => setQuestion({ spaces, reply }));
  };
  const finish = (r: Reply) => { question?.reply(r); setQuestion(null); };
  return <Context.Provider value={ask}>{children}
    <Question open={!!question} title={t('Which space?')} close={() => finish(null)}>{question?.spaces.map((e) => <Button key={e.id} variant="outline" title={e.name} onPress={() => { rememberSpace(e.id); finish({ space: e.id }); }} />)}</Question></Context.Provider>;
};
