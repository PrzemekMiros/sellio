import { useEffect, useRef, useState, type RefObject } from 'react';
import { Alert, Button, Flex, Image, Typography } from 'antd';
import { PaperClipOutlined } from '@ant-design/icons';
import { messageFileError } from '../../lib/message-attachments';

export default function MessageAttachments({ files, onChange, disabled, inputRef, hideButton = false }: { files: File[]; onChange: (files: File[]) => void; disabled: boolean; inputRef?: RefObject<HTMLInputElement>; hideButton?: boolean }) {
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
    <input ref={input} type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" multiple hidden aria-label="Dodaj zdjęcia do wiadomości" disabled={disabled} onChange={event => {
      const next = [...files, ...Array.from(event.target.files || [])];
      event.target.value = '';
      const invalid = messageFileError(next);
      if (invalid) setError(invalid); else onChange(next);
    }} />
    {!hideButton && <Button htmlType="button" icon={<PaperClipOutlined />} disabled={disabled || files.length >= 5} onClick={() => input.current?.click()}>Dodaj zdjęcia</Button>}
    <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>JPG lub PNG · maks. 5 zdjęć po 2 MB. Dodaj też treść wiadomości.</Typography.Text>
    {error && <Alert type="error" showIcon message={error} />}
    <Flex wrap gap={8} style={{ marginTop: files.length ? 8 : 0 }}>
      {files.map((file, index) => <div key={`${index}-${file.name}`} style={{ width: 110, minWidth: 0 }}>
        {previews[index] && <Image src={previews[index]} alt={file.name} width={100} height={72} style={{ objectFit: 'cover' }} />}
        <Typography.Text ellipsis title={file.name} style={{ display: 'block' }}>{file.name}</Typography.Text>
        <Button size="small" htmlType="button" disabled={disabled} aria-label={`Usuń załącznik ${file.name}`} onClick={() => onChange(files.filter((_, position) => position !== index))}>Usuń</Button>
      </div>)}
    </Flex>
  </div>;
}
