import { Alert, Button, Card, Descriptions, Empty, Modal, Space, Typography } from 'antd';
import { PictureOutlined } from '@ant-design/icons';
import type { AllegroTemplate } from '../../lib/allegro-templates';
import { fieldLabels } from './TemplateSection';

const values: Record<string, string> = { name: 'Lampa robocza LED 120 W', price: '249,00 zł', sku: 'LED-120-PRO', manufacturer: 'Przykładowy producent', parameters: 'Moc: 120 W · Napięcie: 12–24 V' };
export default function TemplatePreview({ template, open, onClose }: { template: AllegroTemplate | null; open: boolean; onClose: () => void }) {
  return <Modal title="Podgląd oferty" open={open} onCancel={onClose} width={1100} centered className="at-ant-preview-modal" wrapClassName="at-ant-modal-wrap" getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body} footer={<Button onClick={onClose}>Zamknij</Button>}>
    <Space direction="vertical" size={16} className="at-ant-full" data-preview-dialog>
      <Alert type="info" showIcon message="Przykładowe dane produktu" description="Rzeczywiste dane i zdjęcia zostaną podstawione podczas tworzenia oferty. Tagi w sekcjach tekstowych pokazano w oryginalnej postaci." />
      <div className="at-ant-preview" data-template-preview>
        {!template?.sections.length && <Empty description="Dodaj sekcję, aby zobaczyć podgląd." />}
        {template?.sections.map(section => <section key={section.id} data-width={section.width}>
          <Card>{section.type === 'text' && <>{section.heading && <Typography.Title level={3}>{section.heading}</Typography.Title>}{section.content.split(/\n{2,}/).filter(Boolean).map((text, index) => <Typography.Paragraph className="at-ant-preview-text" key={index}>{text}</Typography.Paragraph>)}</>}
            {section.type === 'image' && <Empty image={<PictureOutlined />} className="at-ant-image-placeholder" description={<Space direction="vertical"><Typography.Text strong>ZDJĘCIE PRODUKTU</Typography.Text><Typography.Text type="secondary">{section.imageSource === 'main' ? 'Zdjęcie główne produktu' : section.imageSource.startsWith('image_') ? `Zdjęcie produktu ${section.imageSource.slice(6)}` : section.imageSource === 'gallery' ? 'Zdjęcie z galerii' : section.imageUrl || 'Stały obraz'}</Typography.Text>{section.imageAlt && <Typography.Text type="secondary">{section.imageAlt}</Typography.Text>}</Space>} />}
            {section.type === 'product' && <Descriptions column={1} size="small" items={section.fields.map(field => ({ key: field, label: fieldLabels[field] || field, children: values[field] || '—' }))} />}
          </Card>
        </section>)}
      </div>
    </Space>
  </Modal>;
}
