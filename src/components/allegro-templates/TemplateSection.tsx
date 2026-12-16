import { useRef } from 'react';
import { Button, Card, Checkbox, Empty, Form, Input, Select, Space, Tag, Tooltip } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { ArrowDownOutlined, ArrowUpOutlined, CopyOutlined, DeleteOutlined, PictureOutlined } from '@ant-design/icons';
import type { AllegroTemplateSection } from '../../lib/allegro-templates';

export const fieldLabels: Record<string, string> = { name: 'Nazwa produktu', price: 'Cena', sku: 'SKU', manufacturer: 'Producent', parameters: 'Parametry' };
const types = [{ value: 'text', label: 'Tekst' }, { value: 'image', label: 'Zdjęcie' }, { value: 'product', label: 'Dane produktu' }];
const tags = ['opis', 'opis_dodatkowy_1', 'opis_dodatkowy_2', 'opis_dodatkowy_3', 'opis_dodatkowy_4'].map((value, i) => ({ value: `[${value}]`, label: i ? `Opis dodatkowy ${i}` : 'Opis' }));
type Props = { section: AllegroTemplateSection; index: number; count: number; disabled: boolean; onChange: (patch: Partial<AllegroTemplateSection>) => void; onAction: (action: 'up' | 'down' | 'duplicate' | 'delete') => void };

export default function TemplateSection({ section, index, count, disabled, onChange, onAction }: Props) {
  const textarea = useRef<TextAreaRef>(null);
  const selection = useRef({ start: 0, end: 0 });
  const capture = () => { const input = textarea.current?.resizableTextArea?.textArea; if (input) selection.current = { start: input.selectionStart, end: input.selectionEnd }; };
  const insert = (tag: string) => {
    const { start, end } = selection.current;
    const before = section.content.slice(0, start);
    const after = section.content.slice(end);
    const prefix = before && !before.endsWith('\n') ? '\n' : '';
    const suffix = after && !after.startsWith('\n') ? '\n' : '';
    onChange({ content: `${before}${prefix}${tag}${suffix}${after}` });
    requestAnimationFrame(() => { const input = textarea.current?.resizableTextArea?.textArea; input?.focus(); input?.setSelectionRange(start + prefix.length + tag.length, start + prefix.length + tag.length); capture(); });
  };
  const id = `template-section-${section.id}`;
  return <Card className="at-ant-section" data-section-id={section.id} data-width={section.width}
    title={<Space wrap><Tag>{index + 1}</Tag><span>{types.find(type => type.value === section.type)?.label}</span></Space>}>
    <div className="at-ant-section-toolbar">
      <Select aria-label="Typ sekcji" value={section.type} options={types} disabled={disabled} onChange={type => onChange({ type })} />
      <Space wrap size={4} className="at-section-actions">
        <Space.Compact><Button aria-label="Pełna szerokość" aria-pressed={section.width === 'full'} className={section.width === 'full' ? 'is-selected' : ''} disabled={disabled} onClick={() => onChange({ width: 'full' })}>Pełna</Button><Button aria-label="1/2 szerokości (kolumna)" aria-pressed={section.width === 'half'} className={section.width === 'half' ? 'is-selected' : ''} disabled={disabled} onClick={() => onChange({ width: 'half' })}>½</Button></Space.Compact>
        <Tooltip title="Duplikuj sekcję"><Button aria-label="Duplikuj sekcję" icon={<CopyOutlined />} disabled={disabled || count >= 24} onClick={() => onAction('duplicate')} /></Tooltip>
        <Tooltip title="Przesuń sekcję wyżej"><Button aria-label="Przesuń sekcję wyżej" icon={<ArrowUpOutlined />} disabled={disabled || index === 0} onClick={() => onAction('up')} /></Tooltip>
        <Tooltip title="Przesuń sekcję niżej"><Button aria-label="Przesuń sekcję niżej" icon={<ArrowDownOutlined />} disabled={disabled || index === count - 1} onClick={() => onAction('down')} /></Tooltip>
        <Tooltip title="Usuń sekcję"><Button aria-label="Usuń sekcję" danger icon={<DeleteOutlined />} disabled={disabled} onClick={() => onAction('delete')} /></Tooltip>
      </Space>
    </div>
    {section.type === 'text' && <>
      <Form.Item label="Nagłówek sekcji" htmlFor={`${id}-heading`}><Input id={`${id}-heading`} maxLength={160} value={section.heading} onChange={e => onChange({ heading: e.target.value })} placeholder="np. Charakterystyka produktu" /></Form.Item>
      <Form.Item label="Wstaw tag Sellnexo" htmlFor={`${id}-tags`}><Select id={`${id}-tags`} value={null} options={tags} placeholder="Wybierz tag do wstawienia…" onChange={insert} /></Form.Item>
      <Form.Item label="Treść" htmlFor={`${id}-content`}><Input.TextArea id={`${id}-content`} ref={textarea} value={section.content} onSelect={capture} onBlur={capture} onChange={e => onChange({ content: e.target.value })} rows={7} maxLength={12000} showCount placeholder="Wpisz treść sekcji lub wstaw tag z danymi produktu." /></Form.Item>
    </>}
    {section.type === 'image' && <>
      <Empty image={<PictureOutlined />} className="at-ant-image-placeholder" description="Zdjęcie zostanie pobrane z produktu" />
      <Form.Item label="Źródło zdjęcia" htmlFor={`${id}-source`}><Select id={`${id}-source`} value={section.imageSource} onChange={imageSource => onChange({ imageSource })} options={[
        { value: 'main', label: 'Zdjęcie główne produktu' }, ...Array.from({ length: 7 }, (_, index) => ({ value: `image_${index + 1}`, label: `Zdjęcie produktu ${index + 1}` })),
        { value: 'gallery', label: 'Zdjęcie z galerii' }, { value: 'url', label: 'Stały obraz (HTTPS)' },
      ]} /></Form.Item>
      {section.imageSource === 'url' && <Form.Item label="Adres obrazu HTTPS" htmlFor={`${id}-url`}><Input id={`${id}-url`} value={section.imageUrl} maxLength={2000} onChange={e => onChange({ imageUrl: e.target.value })} placeholder="https://…" /></Form.Item>}
      <Form.Item label="Tekst alternatywny" htmlFor={`${id}-alt`}><Input id={`${id}-alt`} value={section.imageAlt} maxLength={300} onChange={e => onChange({ imageAlt: e.target.value })} placeholder="Opis zawartości zdjęcia" /></Form.Item>
    </>}
    {section.type === 'product' && <Form.Item label="Pola w sekcji"><Checkbox.Group aria-label="Pola w sekcji" value={section.fields} options={Object.entries(fieldLabels).map(([value, label]) => ({ value, label }))} onChange={fields => onChange({ fields: fields.map(String) })} /></Form.Item>}
  </Card>;
}
