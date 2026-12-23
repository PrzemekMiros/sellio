import { messageLayout } from '../ui/allegro-messages-layout';
import { useEffect, useRef, useState } from 'react';
import { Button, Skeleton, Typography } from 'antd';
import type { Translate, Translation } from './translation';
import { isPolishMessage } from '../../lib/polish-message.mjs';
import LanguageBadge from './LanguageBadge';

export default function TranslatedMessage({ text, enabled, eager, translate }: { text: string; enabled: boolean; eager: boolean; translate: Translate }) {
  const hasText = !!text.trim();
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager);
  const [result, setResult] = useState<Translation>();
  const [error, setError] = useState('');
  const [original, setOriginal] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!hasText) return;
    if (eager) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { root: host.current?.closest('.am-history'), rootMargin: '40px' });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, [eager, hasText]);
  useEffect(() => {
    if (!hasText || !visible || !enabled) return;
    let active = true;
    setError(''); setResult(undefined);
    void translate(text, 'pl').then(value => { if (active) setResult(value); }, reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [text, hasText, enabled, visible, translate, retry]);
  if (!hasText) return null;
  const sourceLanguage = result?.sourceLanguage ?? (isPolishMessage(text) ? 'pl' : undefined);
  const pending = enabled && !sourceLanguage && !error;
  const translated = enabled && result && result.sourceLanguage !== 'pl';
  return <div ref={host} aria-busy={pending}>
    {enabled && (pending || sourceLanguage) && (
      <div className={`am-message-languages ${messageLayout["am-message-languages"]} flex min-h-6 flex-wrap items-center gap-[6px] mb-2`}>
        {pending ? (
          <span role="status" aria-label="Tłumaczenie wiadomości" className="flex items-center gap-2">
            <Skeleton.Button active={visible} size="small" className="!h-3 !min-w-0 !w-11" />
            <Skeleton.Button active={visible} size="small" className="!h-3 !min-w-0 !w-14" />
          </span>
        ) : sourceLanguage && <LanguageBadge language={sourceLanguage} />}
        {translated && !original && <><span aria-hidden="true">→</span><LanguageBadge language="pl" /></>}
        {(translated || pending) && (
          <Button type="link" size="small" onClick={() => setOriginal(value => !value)}>
            {original ? 'Pokaż tłumaczenie' : 'Pokaż oryginał'}
          </Button>
        )}
      </div>
    )}
    {pending && !original ? (
      <p aria-hidden="true" className="select-none">
        <span className="box-decoration-clone rounded bg-[var(--border)] text-transparent motion-safe:animate-pulse">{text}</span>
      </p>
    ) : <p>{translated && !original ? result.text : text}</p>}
    {enabled && error && <div className={`am-translation-error ${messageLayout["am-translation-error"]} mt-2`}><Typography.Text type="secondary">{error}</Typography.Text><Button type="link" size="small" onClick={() => setRetry(value => value + 1)}>Ponów tłumaczenie</Button></div>}
  </div>;
}
