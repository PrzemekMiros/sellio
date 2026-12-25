import { messageLanguages, type MessageLanguage } from '../../lib/message-languages';
import { useEffect, useMemo, useState } from 'react';
import { createTranslator, type Translation, replyLanguageLabels } from './translation';

export type LanguageMode = 'auto' | MessageLanguage | 'original';
type Reply = { source: string; text: string };

export function useTranslation({ threadId, marketplace, demo, source, latestBuyerText }: {
  threadId: string; marketplace: string; demo: boolean; source: string; latestBuyerText: string;
}) {
  const translate = useMemo(() => createTranslator(demo), [demo]);
  const [preferences, setPreferences] = useState<Record<string, LanguageMode>>({});
  const [detected, setDetected] = useState<{ source: string; result?: Translation; error?: string }>();
  const [replies, setReplies] = useState<Record<string, Reply>>({});
  const [failure, setFailure] = useState<{ thread: string; source: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const key = `sellnexo-message-language:${demo ? 'demo' : 'live'}:${marketplace}:${threadId}`;
  const mode = preferences[key] || (marketplace === 'email' && !demo ? 'original' : 'auto');
  useEffect(() => {
    if (!threadId) return;
    try {
      const value = localStorage.getItem(key);
      if (value && ['auto', ...messageLanguages, 'original'].includes(value)) setPreferences(previous => ({ ...previous, [key]: value as LanguageMode }));
    } catch { /* The preference still works in memory. */ }
  }, [key, threadId]);
  const setMode = (value: LanguageMode) => {
    setPreferences(previous => ({ ...previous, [key]: value }));
    try { localStorage.setItem(key, value); } catch { /* No content is stored. */ }
  };
  useEffect(() => {
    if (mode !== 'auto' || !latestBuyerText.trim()) return;
    let active = true;
    setDetected(undefined);
    void translate(latestBuyerText, 'pl').then(result => { if (active) setDetected({ source: latestBuyerText, result }); }, error => { if (active) setDetected({ source: latestBuyerText, error: error.message }); });
    return () => { active = false; };
  }, [latestBuyerText, mode, translate, retry]);
  const currentDetection = detected?.source === latestBuyerText ? detected : undefined;
  const language = mode === 'auto' ? currentDetection?.result?.sourceLanguage : mode;
  const targetLanguage = language && language !== 'pl' && language !== 'original' && language !== 'other' ? language : undefined;
  const needsTranslation = !!targetLanguage;
  const targetLabel = targetLanguage ? replyLanguageLabels[targetLanguage] : '';
  const replyKey = `${key}:${targetLanguage || 'original'}`;
  const languagePending = mode === 'auto' && !!latestBuyerText.trim() && !currentDetection;
  const languageError = mode === 'auto' ? currentDetection?.error || (language === 'other' ? 'Wykryto inny język. Wybierz język odpowiedzi lub odpowiadaj bez tłumaczenia.' : '') : '';
  const reply = replies[replyKey];
  const currentReply = reply?.source === source ? reply : undefined;
  useEffect(() => {
    if (!targetLanguage || !source.trim() || currentReply) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void translate(source, targetLanguage).then(result => {
        if (active) {
          setReplies(previous => ({ ...previous, [replyKey]: { source, text: result.text } }));
          setFailure(undefined);
        }
      }, error => { if (active) setFailure({ thread: replyKey, source, message: error.message }); });
    }, 750);
    return () => { active = false; window.clearTimeout(timer); };
  }, [targetLanguage, source, replyKey, translate, retry, currentReply]);
  const error = failure?.thread === replyKey && failure.source === source && !currentReply ? failure.message : '';
  const outgoing = needsTranslation ? currentReply?.text || '' : source;
  const canSend = !languagePending && !languageError && (!targetLanguage || !!currentReply) && !!outgoing.trim() && outgoing.length <= (marketplace === 'email' && !needsTranslation ? 100000 : 2000);
  const edit = (value: string) => setReplies(previous => ({ ...previous, [replyKey]: { source, text: value } }));
  const retryTranslation = () => { setFailure(undefined); setRetry(value => value + 1); };
  const clearReply = () => setReplies(previous => { const next = { ...previous }; delete next[replyKey]; return next; });
  return { mode, setMode, translate, needsTranslation, targetLanguage, targetLabel, languagePending, languageError, error, outgoing, canSend, edit, retry: retryTranslation, clearReply, pending: needsTranslation && !!source.trim() && !currentReply && !error };
}
