import { useEffect, useState } from 'react';
import { Alert, Button, Card, Empty, List, Skeleton, Tag, Typography } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { cachedCatalogJSON } from '../../lib/catalog-cache';
import { issueLabels, type ProductIssue, type ProductQuality } from '../../lib/product-filters';

async function loadQuality() {
  const stores = await cachedCatalogJSON<{ provider: string; external_id: string }[]>('/v1/admin/integrations/stores', 60_000);
  const ids = stores.filter(s => ['woocommerce', 'prestashop', 'csv', 'subiekt'].includes(s.provider)).map(s => s.external_id);
  if (!ids.length) return { total: 0, affected: 0, counts: {} };
  const query = new URLSearchParams({ stores: JSON.stringify([...new Set(ids)]) });
  return cachedCatalogJSON<ProductQuality>('/v1/admin/catalog/quality?' + query, 0);
}

export default function ProductIssuesCard() {
  const [data, setData] = useState<ProductQuality>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    loadQuality().then(result => { if (active) setData(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);

  return <Card title="Braki i błędy" extra={<Typography.Text type="secondary">Produkty</Typography.Text>}>
    {failed ? <Alert type="warning" showIcon message="Nie udało się sprawdzić produktów"
      action={<Button size="small" onClick={() => { setFailed(false); retry(n => n + 1); }}>Ponów</Button>} />
    : !data ? <Skeleton active paragraph={{ rows: 7 }} />
    : !data.total ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Brak produktów do sprawdzenia" />
    : !data.affected ? <Alert type="success" showIcon message="Nie wykryto braków ani błędów" description={'Sprawdzone produkty: ' + data.total} />
    : <>
      <Typography.Paragraph>Produkty do poprawy <strong>{data.affected} z {data.total}</strong></Typography.Paragraph>
      <List size="small" dataSource={Object.keys(issueLabels) as ProductIssue[]} renderItem={key => {
        const count = data.counts[key] ?? 0;
        return <List.Item>{count ? <a className="flex w-full items-center gap-2"
          href={(location.pathname.startsWith('/demo') ? '/demo' : '/admin') + '/produkty/lista?issue=' + key}>
          <span className="flex-1">{issueLabels[key]}</span>
          <Tag color="warning" style={{ marginInlineEnd: 0 }}>{count}</Tag><RightOutlined className="text-xs" />
        </a> : <Typography.Text type="secondary" className="flex w-full items-center gap-2">
          <span className="flex-1">{issueLabels[key]}</span>
          <Tag style={{ marginInlineEnd: 0 }}>0</Tag><span className="w-3" />
        </Typography.Text>}</List.Item>;
      }} />
    </>}
  </Card>;
}
