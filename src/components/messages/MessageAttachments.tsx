import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Button, Flex, Image, Modal, Typography } from 'antd';
import { CloseOutlined, FilePdfOutlined, PaperClipOutlined } from '@ant-design/icons';
import PdfPreview from './PdfPreview';
import { messageFileError, messageFileType } from '../../lib/message-attachments';

export default function MessageAttachments({ files, onChange, disabled, inputRef, hideButton = false, allowPdf = false }: { files: File[]; onChange: (files: File[]) => void; disabled: boolean; inputRef?: RefObject<HTMLInputElement>; hideButton?: boolean; allowPdf?: boolean }) {
  const [pdf, setPdf] = useState<File>();
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef || localInput;
  const [previews, setPreviews] = useState<string[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file));
    setPreviews(urls); setError('');
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [files]);
  return <div>
    <input ref={input} type="file" accept={allowPdf ? 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf' : 'image/jpeg,image/png,.jpg,.jpeg,.png'} multiple hidden aria-label={allowPdf ? 'Dodaj załączniki do wiadomości' : 'Dodaj zdjęcia do wiadomości'} disabled={disabled} onChange={event => {
      const next = [...files, ...Array.from(event.target.files || [])];
      event.target.value = '';
      const invalid = messageFileError(next, allowPdf);
      if (invalid) setError(invalid); else onChange(next);
    }} />
    {!hideButton && <Button htmlType="button" icon={<PaperClipOutlined />} disabled={disabled || files.length >= 5} onClick={() => input.current?.click()}>{allowPdf ? 'Dodaj załączniki' : 'Dodaj zdjęcia'}</Button>}
    {pdf && <Modal open centered width={880} title={pdf.name} footer={null} onCancel={() => setPdf(undefined)}>
      <PdfPreview file={pdf} fileName={pdf.name} />
    </Modal>}
    {error && <Alert type="error" showIcon message={error} />}
    <Flex wrap gap={8} style={{ marginTop: files.length ? 8 : 0 }}>
      {files.map((file, index) => <div key={`${index}-${file.name}`} style={{ width: 110, minWidth: 0 }}>
        <div className="relative w-[100px] h-[72px]">
          {messageFileType(file, allowPdf) === 'application/pdf' ?
            <Button className="!h-full !w-full" title={`Podgląd PDF: ${file.name}`} aria-label={`Podgląd PDF: ${file.name}`} icon={<FilePdfOutlined />} onClick={() => setPdf(file)}>PDF</Button>
            : previews[index] && <Image src={previews[index]} alt={file.name} width={100} height={72} style={{ objectFit: 'cover' }} />}
          <Button size="small" shape="circle" htmlType="button" className="!absolute !-top-1 !-right-1 z-[1] !size-6 !min-w-6 !p-0 !border-0 !bg-[#f5222d] !text-white hover:!bg-[#cf1322] disabled:!opacity-50" icon={<CloseOutlined aria-hidden="true" />} disabled={disabled} title="Usuń załącznik" aria-label={`Usuń załącznik ${file.name}`} onClick={() => onChange(files.filter((_, position) => position !== index))} />
        </div>
        <Typography.Text ellipsis title={file.name} style={{ display: 'block' }}>{file.name}</Typography.Text>
      </div>)}
    </Flex>
  </div>;
}
