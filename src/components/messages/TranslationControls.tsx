import { languageNames, replyLanguages } from '../../lib/message-languages';
import ReplyInput from './ReplyInput';
import { messageLayout } from '../ui/allegro-messages-layout';
import { Alert, Button, Flex, Select, Skeleton, Typography } from 'antd';
import type { useTranslation, LanguageMode } from './useTranslation';
import LanguageBadge from './LanguageBadge';

type State = ReturnType<typeof useTranslation>;
export function LanguageControls({ state, disabled }: { state: State; disabled: boolean }) {
  return <Flex className={`am-language-controls ${messageLayout["am-language-controls"]}`} align="center" justify="flex-start" gap={8} wrap>
    <Flex gap={6} align="center"><LanguageBadge language="pl" />{state.needsTranslation && <><span aria-hidden="true">→</span><LanguageBadge language={state.targetLanguage!} /></>}</Flex>
    <Select size="small" virtual={false} aria-label="Język rozmowy" value={state.mode} disabled={disabled} onChange={(value: LanguageMode) => state.setMode(value)} options={[
      { value: 'auto', label: 'Rozpoznaj automatycznie' },
      ...replyLanguages.map(value => ({ value, label: languageNames[value] + ' · piszę po polsku' })),
      { value: 'pl', label: 'Polski' }, { value: 'original', label: 'Bez tłumaczenia' },
    ]} />
  </Flex>;
}

export function ReplyTranslation({ state, source, disabled, setSource }: { state: State; source: string; disabled: boolean; setSource: (text: string) => void }) {
  if (state.languageError) return <Alert type="warning" showIcon message={state.languageError} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />;
  if (!state.needsTranslation) return null;
  const statusText = state.pending || !source.trim() || state.error ? '' : state.outgoing.length > 2000 ? 'Tłumaczenie przekracza 2000 znaków. Skróć je przed wysłaniem.' : '';
  return <div className={`am-reply-translation ${messageLayout["am-reply-translation"]} pt-2 min-w-0`}>
    {statusText && <div role="status" aria-live="polite" className={`am-translation-status ${messageLayout["am-translation-status"]} block`}>{statusText}</div>}
    {state.error && <Alert type="warning" showIcon message={state.error} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />}
    {(state.pending || !!state.outgoing) && !state.error && <>
      <Typography.Text strong className="block mb-1">Odpowiedź {state.targetLabel} do wysłania</Typography.Text>
      {state.pending ? (
        <div role="status" aria-label="Aktualizuję tłumaczenie" className="flex h-[92px] flex-col justify-center gap-3 rounded-md px-3">
          <Skeleton.Button active block className="!h-3" />
          <Skeleton.Button active className="!h-3 !w-3/4" />
        </div>
      ) : <ReplyInput aria-label={`Odpowiedź ${state.targetLabel} do wysłania`} value={state.outgoing} onChange={event => state.edit(event.target.value)} disabled={disabled} autoSize={{ minRows: 3, maxRows: 8 }} />}
    </>}
  </div>;
}
