import ReplyInput from './ReplyInput';
import { messageLayout } from '../ui/allegro-messages-layout';
import { Alert, Button, Flex, Select, Typography } from 'antd';
import type { useTranslation, LanguageMode } from './useTranslation';
import LanguageBadge from './LanguageBadge';

type State = ReturnType<typeof useTranslation>;
export function LanguageControls({ state, disabled }: { state: State; disabled: boolean }) {
  return <Flex className={`am-language-controls ${messageLayout["am-language-controls"]}`} align="center" justify="flex-start" gap={8} wrap>
    <Flex gap={6} align="center"><LanguageBadge language="pl" />{state.needsTranslation && <><span aria-hidden="true">→</span><LanguageBadge language={state.targetLanguage!} /></>}</Flex>
    <Select size="small" virtual={false} aria-label="Język rozmowy" value={state.mode} disabled={disabled} onChange={(value: LanguageMode) => state.setMode(value)} options={[
      { value: 'auto', label: 'Rozpoznaj automatycznie' }, { value: 'en', label: 'Angielski · piszę po polsku' }, { value: 'de', label: 'Niemiecki · piszę po polsku' }, { value: 'fr', label: 'Francuski · piszę po polsku' }, { value: 'es', label: 'Hiszpański · piszę po polsku' }, { value: 'it', label: 'Włoski · piszę po polsku' }, { value: 'hu', label: 'Węgierski · piszę po polsku' }, { value: 'pl', label: 'Polski' }, { value: 'original', label: 'Bez tłumaczenia' },
    ]} />
  </Flex>;
}

export function ReplyTranslation({ state, source, disabled, setSource }: { state: State; source: string; disabled: boolean; setSource: (text: string) => void }) {
  if (state.languageError) return <Alert type="warning" showIcon message={state.languageError} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />;
  if (!state.needsTranslation) return null;
  const statusText = state.pending ? 'Aktualizuję tłumaczenie…' : !source.trim() || state.error ? '' : state.outgoing.length > 2000 ? 'Tłumaczenie przekracza 2000 znaków. Skróć je przed wysłaniem.' : '';
  return <div className={`am-reply-translation ${messageLayout["am-reply-translation"]} pt-2 min-w-0`}>
    {statusText && <div role="status" aria-live="polite" className={`am-translation-status ${messageLayout["am-translation-status"]} block`}>{statusText}</div>}
    {state.error && <Alert type="warning" showIcon message={state.error} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />}
    {!!state.outgoing && !state.pending && !state.error && <>
      <Typography.Text strong className="block mb-1">Odpowiedź {state.targetLabel} do wysłania</Typography.Text>
      <ReplyInput aria-label={`Odpowiedź ${state.targetLabel} do wysłania`} value={state.outgoing} onChange={event => state.edit(event.target.value)} disabled={disabled} autoSize={{ minRows: 3, maxRows: 8 }} />
    </>}
  </div>;
}
