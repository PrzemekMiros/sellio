import { Empty, Tabs, Typography, theme } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import AllegroMessages from './AllegroMessages';

function Content({ initialPreview }: { initialPreview: boolean }) {
  const { token } = theme.useToken();
  return <section data-marketplace-messages aria-label="Wiadomości od klientów" style={{ minWidth: 0 }}>
    <Tabs defaultActiveKey="allegro" size="large" items={[
      { key: 'allegro', label: 'Allegro', children: <AllegroMessages initialPreview={initialPreview} /> },
      { key: 'ebay', label: 'eBay', children: <div style={{ padding: `${token.paddingXL * 2}px ${token.paddingLG}px`, border: `1px solid ${token.colorBorderSecondary}`, borderRadius: token.borderRadiusLG, background: token.colorBgContainer }}><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={<><Typography.Title level={5}>Wiadomości eBay</Typography.Title><Typography.Text type="secondary">Obsługa wiadomości z eBay nie jest jeszcze dostępna.</Typography.Text></>} /></div> },
    ]} />
  </section>;
}
export default function MarketplaceMessagesApp({ initialPreview = false }: { initialPreview?: boolean }) { return <AdminAntProvider><Content initialPreview={initialPreview} /></AdminAntProvider>; }
