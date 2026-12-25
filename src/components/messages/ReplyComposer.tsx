import { useRef, useState, type ReactNode } from 'react';
import { Button, Flex, Modal, Typography } from 'antd';
import { BulbOutlined, PaperClipOutlined, SendOutlined } from '@ant-design/icons';
import { messageLayout } from '../ui/allegro-messages-layout';
import ReplyInput from './ReplyInput';
import MessageAttachments from './MessageAttachments';
import { LanguageControls, ReplyTranslation } from './TranslationControls';
import { replyTemplates } from './reply-templates';
import type { useTranslation } from './useTranslation';

export const readerLayout = "flex flex-col min-w-0 min-h-0 [@media(min-width:1100px)]:grid [@media(min-width:1100px)]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] [@media(min-width:1100px)]:grid-rows-[minmax(0,1fr)]";
export const workspaceLayout = `am-workspace ${messageLayout["am-workspace"]} grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] h-[max(640px,calc(100dvh_-_210px))] overflow-hidden`;
export const historyLayout = `am-history ${messageLayout["am-history"]} flex-1 min-h-[120px] overflow-auto [overflow-anchor:none] flex flex-col gap-4 p-[16px_24px] [@media(min-width:1100px)]:[grid-column:1] [@media(min-width:1100px)]:[grid-row:1] [@media(min-width:1100px)]:min-w-0 [@media(min-width:1100px)]:min-h-0 [@media(max-width:1200px)]:p-[12px_16px]`;
const composerLayout = `${messageLayout["am-composer"]} [flex-shrink:1] p-[12px_24px_16px] max-h-[65%] min-h-0 overflow-auto [@media(min-width:1100px)]:[grid-column:2] [@media(min-width:1100px)]:[grid-row:1] [@media(min-width:1100px)]:min-w-0 [@media(min-width:1100px)]:min-h-0 [@media(min-width:1100px)]:h-full [@media(min-width:1100px)]:max-h-[none] [@media(min-width:1100px)]:p-4 [@media(max-width:1200px)]:p-[12px_16px] [@media(max-width:700px)]:max-h-[70%]`;

export default function ReplyComposer({ replyId, replyLabel, isEbay, preview, locked, sending, aiGenerating, canGenerate, text, setText, files, setFiles, translation, sendReply, generateAIReply, children }: {
  replyId: string; replyLabel: string; isEbay?: boolean; preview: boolean; locked: boolean;
  sending: boolean; aiGenerating: boolean; canGenerate: boolean; text: string; setText: (text: string) => void;
  files: File[]; setFiles: (files: File[]) => void; translation: ReturnType<typeof useTranslation>;
  sendReply: () => void; generateAIReply: () => void; children?: ReactNode;
}) {
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const attachmentInput = useRef<HTMLInputElement>(null);
  return (
        <form className={`am-composer ${composerLayout}`} onSubmit={event => { event.preventDefault(); void sendReply(); }}>
          <div className={`am-composer-box ${messageLayout["am-composer-box"]} grid [align-content:start] gap-3 p-3 [@media(min-width:1100px)]:min-h-[100%]`}>
            {children}
            {!isEbay && <label className={`am-reply-label ${messageLayout["am-reply-label"]}`} htmlFor={replyId}>{replyLabel}</label>}
            <LanguageControls state={translation} disabled={locked} />
            <ReplyInput className={!isEbay ? "!min-h-[180px] !max-h-[260px]" : undefined} id={replyId} aria-label={replyId === "email-reply" ? "Treść odpowiedzi" : isEbay ? replyLabel : undefined} autoSize={{ minRows: 3, maxRows: 8 }} maxLength={replyId === 'email-reply' && !translation.needsTranslation ? 100000 : 2000} disabled={locked} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); void sendReply(); } }} placeholder="Wpisz odpowiedź" />
            <ReplyTranslation state={translation} source={text} disabled={locked} setSource={setText} />
            <MessageAttachments allowPdf={!isEbay} files={files} onChange={setFiles} disabled={locked} inputRef={attachmentInput} hideButton />
            <Flex className={`am-composer-footer ${messageLayout["am-composer-footer"]} mt-auto p-[8px_0_0]`} justify="space-between" align="center" gap={12} wrap><Flex gap={8} wrap><Button size="middle" htmlType="button" aria-label="Załącz plik" title={isEbay ? "Załącz plik" : "Załącz plik JPG, PNG lub PDF (do 2 MB)"} icon={<PaperClipOutlined />} disabled={locked || files.length >= 5} onClick={() => attachmentInput.current?.click()} /><Button size="middle" htmlType="button" disabled={locked} onClick={() => setTemplatesOpen(true)}>Wstaw</Button><Button size="middle" htmlType="button" icon={<BulbOutlined aria-hidden="true" />} loading={aiGenerating} disabled={locked || !canGenerate} onClick={() => void generateAIReply()}>Napisz z AI</Button><Button size="middle" type="primary" htmlType="submit" icon={<SendOutlined aria-hidden="true" />} loading={sending} disabled={locked || !text.trim() || !translation.canSend}>{translation.needsTranslation ? (preview ? `Dodaj ${translation.targetLabel} w demo` : `Wyślij ${translation.targetLabel}`) : preview ? 'Dodaj odpowiedź w demo' : 'Wyślij odpowiedź'}</Button></Flex></Flex>
            <Modal centered wrapClassName="min-[901px]:!left-[var(--sidebar-width)]" title="Wybierz gotową odpowiedź" open={templatesOpen} onCancel={() => setTemplatesOpen(false)} footer={<Button onClick={() => setTemplatesOpen(false)}>Anuluj</Button>} width={640} destroyOnHidden><Typography.Paragraph type="secondary">Wybierz odpowiedź i dopasuj ją przed wysłaniem.{text.trim() ? ' Wybrana odpowiedź zastąpi obecną treść.' : ''}</Typography.Paragraph><div className="grid gap-3 max-h-[60vh] overflow-y-auto p-1">{replyTemplates.map(template => <Button key={template.id} block disabled={locked} className="!h-auto !whitespace-normal !items-start !justify-start !text-left !px-4 !py-3" onClick={() => { setText(template.text); setTemplatesOpen(false); }}><span className="block min-w-0"><span className="block font-semibold mb-1">{template.title}</span><span className="block text-[var(--muted)] text-[13px] leading-normal">{template.text}</span></span></Button>)}</div></Modal>
          </div>
        </form>
  );
}
