import { useEffect, useState } from 'react';
import { Alert, Button, Modal, Spin, Tag } from 'antd';
import { PaperClipOutlined } from '@ant-design/icons';
import { authenticatedFetch } from '../../lib/auth';

export default function AllegroAttachment({ fileName, url, status }: { fileName: string; url?: string; status?: string }) {
  const id = url?.trim().match(/\/message-attachments\/([a-zA-Z0-9_-]{1,200})\/?(?:[?#].*)?$/)?.[1];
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
        if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || 'Nie udało się pobrać zdjęcia.');
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Nie udało się pobrać zdjęcia.');
      }
    }
    void load();
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [open, id]);

  if (!id || (status && status !== 'SAFE')) return <Tag icon={<PaperClipOutlined />}>{fileName} · Podgląd niedostępny</Tag>;
  return <>
    <Button size="small" type="link" icon={<PaperClipOutlined />} style={{ maxWidth: '100%', whiteSpace: 'normal', height: 'auto', overflowWrap: 'anywhere' }}
      onClick={() => { setSrc(''); setError(''); setOpen(true); }}>{fileName}</Button>
    <Modal open={open} centered width={880} title={fileName} footer={null} onCancel={() => setOpen(false)} destroyOnHidden>
      {error ? <Alert type="error" showIcon message={error} /> : src ?
        <img src={src} alt={fileName} style={{ maxWidth: '100%', maxHeight: '75vh', margin: 'auto', display: 'block' }}
          onError={() => setError('Nie można wyświetlić tego zdjęcia.')} /> : <Spin />}
    </Modal>
  </>;
}
