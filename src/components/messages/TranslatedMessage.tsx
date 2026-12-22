import { messageLayout } from '../ui/allegro-messages-layout';
import { useEffect, useRef, useState } from 'react';
import { Button, Typography } from 'antd';
import type { Translate, Translation } from './translation';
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
  const translated = enabled && result && result.sourceLanguage !== 'pl';
  return <div ref={host}>
    {enabled && result && <div className={`am-message-languages ${messageLayout["am-message-languages"]} flex flex-wrap items-center gap-[6px] mb-2`}><LanguageBadge language={result.sourceLanguage} />{translated && !original && <><span aria-hidden="true">→</span><LanguageBadge language="pl" /></>}{translated && <Button type="link" size="small" onClick={() => setOriginal(value => !value)}>{original ? 'Pokaż tłumaczenie' : 'Pokaż oryginał'}</Button>}</div>}
    <p>{translated && !original ? result.text : text}</p>
    {enabled && visible && !result && !error && <Typography.Text type="secondary" className={`am-translation-status ${messageLayout["am-translation-status"]} block`}>Tłumaczenie…</Typography.Text>}
    {enabled && error && <div className={`am-translation-error ${messageLayout["am-translation-error"]} mt-2`}><Typography.Text type="secondary">{error}</Typography.Text><Button type="link" size="small" onClick={() => setRetry(value => value + 1)}>Ponów tłumaczenie</Button></div>}
  </div>;
}
