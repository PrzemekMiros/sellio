import ReplyInput from './ReplyInput';
import { messageLayout } from '../ui/allegro-messages-layout';
import { Alert, Button, Flex, Modal, Select, Typography } from 'antd';
import { useEffect, useState } from 'react';
import type { useTranslation, LanguageMode } from './useTranslation';
import { replyTemplates } from './reply-templates';
import LanguageBadge from './LanguageBadge';

type State = ReturnType<typeof useTranslation>;
export function LanguageControls({ state, disabled }: { state: State; disabled: boolean }) {
  return <Flex className={`am-language-controls ${messageLayout["am-language-controls"]}`} align="center" justify="space-between" gap={8} wrap>
    <Flex gap={6} align="center"><LanguageBadge language="pl" />{state.needsTranslation && <><span aria-hidden="true">→</span><LanguageBadge language={state.targetLanguage!} /></>}</Flex>
    <Typography.Text type="secondary">{state.needsTranslation ? `Piszesz po polsku · Klient otrzyma ${state.targetLabel}` : state.languagePending ? 'Rozpoznawanie języka…' : 'Język odpowiedzi'}</Typography.Text>
    <Select size="small" virtual={false} aria-label="Język rozmowy" value={state.mode} disabled={disabled} onChange={(value: LanguageMode) => state.setMode(value)} options={[
      { value: 'auto', label: 'Rozpoznaj automatycznie' }, { value: 'en', label: 'Angielski · piszę po polsku' }, { value: 'de', label: 'Niemiecki · piszę po polsku' }, { value: 'fr', label: 'Francuski · piszę po polsku' }, { value: 'it', label: 'Włoski · piszę po polsku' }, { value: 'pl', label: 'Polski' }, { value: 'original', label: 'Bez tłumaczenia' },
    ]} />
  </Flex>;
}

export function ReplyTranslation({ state, source, disabled, setSource }: { state: State; source: string; disabled: boolean; setSource: (text: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 701px)');
    setExpanded(media.matches);
    const change = () => setExpanded(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  if (state.languageError) return <Alert type="warning" showIcon message={state.languageError} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />;
  if (!state.needsTranslation) return null;
  const statusText = state.pending ? 'Aktualizuję tłumaczenie…' : !source.trim() || state.error ? '' : state.outgoing.length > 2000 ? 'Tłumaczenie przekracza 2000 znaków. Skróć je przed wysłaniem.' : `Sprawdź odpowiedź ${state.targetLabel} przed wysłaniem.`;
  return <div className={`am-reply-translation ${messageLayout["am-reply-translation"]} pt-2 min-w-0`}>
    <Flex justify="space-between" gap={8} align="center" wrap><Typography.Text strong>Odpowiedź {state.targetLabel} do wysłania</Typography.Text><Button size="small" type="link" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? 'Zwiń podgląd' : 'Pokaż podgląd'}</Button></Flex>
    {statusText && <div role="status" aria-live="polite" className={`am-translation-status ${messageLayout["am-translation-status"]} block`}>{statusText}</div>}
    {state.error && <Alert type="warning" showIcon message={state.error} action={<Button size="small" onClick={state.retry}>Ponów</Button>} />}
    {expanded && !!state.outgoing && !state.pending && !state.error && <ReplyInput  aria-label={`Odpowiedź ${state.targetLabel} do wysłania`} value={state.outgoing} onChange={event => state.edit(event.target.value)} disabled={disabled} autoSize={{ minRows: 3, maxRows: 8 }} />}
    <>
      <Button type="link" size="small" disabled={disabled} onClick={() => setTemplatesOpen(true)}>Wstaw odpowiedź</Button>
      <Modal title="Wybierz gotową odpowiedź" open={templatesOpen} onCancel={() => setTemplatesOpen(false)} footer={<Button onClick={() => setTemplatesOpen(false)}>Anuluj</Button>} width={640} destroyOnHidden>
        <Typography.Paragraph type="secondary">Wybierz odpowiedź i dopasuj ją przed wysłaniem.{source.trim() ? ' Wybrana odpowiedź zastąpi obecną treść.' : ''}</Typography.Paragraph>
        <div className="grid gap-3 max-h-[60vh] overflow-y-auto p-1">
          {replyTemplates.map(template => <Button key={template.id} block disabled={disabled} className="!h-auto !whitespace-normal !items-start !justify-start !text-left !px-4 !py-3" onClick={() => { setSource(template.text); setTemplatesOpen(false); }}>
            <span className="block min-w-0"><span className="block font-semibold mb-1">{template.title}</span><span className="block text-[var(--muted)] text-[13px] leading-normal">{template.text}</span></span>
          </Button>)}
        </div>
      </Modal>
    </>
  </div>;
}
