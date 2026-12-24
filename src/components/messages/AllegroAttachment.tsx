import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Spin, Tag } from 'antd';
import { EyeOutlined, PaperClipOutlined } from '@ant-design/icons';
import PdfPreview from './PdfPreview';
import { authenticatedFetch } from '../../lib/auth';

export default function AllegroAttachment({ fileName, url, status }: { fileName: string; url?: string; status?: string }) {
  const id = url?.trim().match(/\/message-attachments\/([a-zA-Z0-9_-]{1,200})\/?(?:[?#].*)?$/)?.[1];
  const isPdf = /\.pdf$/i.test(fileName.trim());
  const [pdf, setPdf] = useState<Blob>();
  const [open, setOpen] = useState(false);
  const [src, setSrc] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open || !id) return;
    const controller = new AbortController();
    let objectUrl = '';
    async function load() {
      try {
        const response = await authenticatedFetch('/v1/admin/allegro/messaging/message-attachments/' + id, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Nie udało się pobrać załącznika.');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (blob.type === 'application/pdf') {
          setPdf(blob);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać załącznika.');
      }
    }
    void load();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [open, id]);

  if (!id || (status && status !== 'SAFE')) return <Tag icon={<PaperClipOutlined />}>{fileName} · Podgląd niedostępny</Tag>;
  return <>
    <Button size="small" htmlType="button" title={`Podgląd ${isPdf ? 'PDF' : 'zdjęcia'}: ${fileName}`}
      className="!mt-2 me-2 !h-auto !max-w-full !gap-2 !rounded-lg !px-2.5 !py-1.5 !text-[13px] !font-medium !leading-5 !shadow-none"
      icon={<PaperClipOutlined aria-hidden="true" className="!text-[15px]" />}
      onClick={() => { setPdf(undefined); setSrc(''); setError(''); setOpen(true); }}>
      <span className="min-w-0 whitespace-normal text-left [overflow-wrap:anywhere]">{fileName}</span>
      <EyeOutlined aria-hidden="true" className="shrink-0 !text-[15px] opacity-65" />
    </Button>
    <Modal open={open} centered width={880} title={fileName} footer={null} onCancel={() => { setOpen(false); setPdf(undefined); }} destroyOnHidden>
      {error ? <Alert type="error" showIcon message={error} /> : pdf ? <PdfPreview file={pdf} fileName={fileName} /> : src ?
        <img src={src} alt={fileName} style={{ maxWidth: '100%', maxHeight: '75vh', margin: 'auto', display: 'block' }}
          onError={() => setError('Nie można wyświetlić tego zdjęcia.')} /> : <Spin />}
    </Modal>
  </>;
}
