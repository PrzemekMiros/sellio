import { useEffect, useState } from 'react';
import { Alert, Button, Card, Empty, Skeleton, Tag, Typography } from 'antd';
import {
  BarcodeOutlined, CheckCircleFilled, ColumnWidthOutlined, TagOutlined, FileTextOutlined,
  InboxOutlined, NumberOutlined, PictureOutlined, RightOutlined, WarningOutlined,
} from '@ant-design/icons';
import { cachedCatalogJSON } from '../../lib/catalog-cache';
import { issueLabels, type ProductIssue, type ProductQuality } from '../../lib/product-filters';

const fields = {
  ean: ['EAN', BarcodeOutlined], sku: ['SKU', NumberOutlined],
  weight: ['Waga', InboxOutlined], dimensions: ['Wymiary', ColumnWidthOutlined],
  price: ['Cena', TagOutlined], image: ['Zdjęcie', PictureOutlined], description: ['Opis', FileTextOutlined],
} as const satisfies Record<ProductIssue, readonly [string, typeof BarcodeOutlined]>;

function QualitySummary({ data }: { data: ProductQuality }) {
  const keys = Object.keys(issueLabels) as ProductIssue[];
  const issues = keys.filter(key => data.counts[key]).sort((a, b) => (data.counts[b] ?? 0) - (data.counts[a] ?? 0));
  const complete = keys.filter(key => !data.counts[key]);
  const catalog = location.pathname.startsWith('/demo') ? '/demo/produkty/lista' : '/admin/produkty/lista';
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[color-mix(in_srgb,var(--accent)_7%,var(--surface))] px-3 py-3">
      <span className="inline-flex items-center gap-2 font-medium">
        <WarningOutlined aria-hidden="true" className="!text-[var(--accent)] text-base" />
        Produkty do poprawy
      </span>
      <span className="ml-auto whitespace-nowrap tabular-nums">
        <strong className="text-xl">{data.affected}</strong> <span className="text-[var(--muted)]">z {data.total}</span>
      </span>
    </div>
    <ul className="my-3 list-none p-0" aria-label="Problemy w produktach">
      {issues.map(key => {
        const Icon = fields[key][1];
        return <li key={key} className="border-b border-[var(--border)] last:border-0">
          <a href={catalog + '?issue=' + key}
            className="group flex min-h-14 items-center gap-3 rounded-md px-2 py-2 !text-[var(--text)] transition-colors hover:bg-[var(--list-hover)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
            <Icon aria-hidden="true" className="text-base !text-[var(--muted)] group-hover:!text-[var(--accent)]" />
            <span className="min-w-0 flex-1 font-medium">{issueLabels[key]}</span>
            <Tag bordered={false} className="!m-0 min-w-8 !bg-[color-mix(in_srgb,var(--accent)_10%,var(--surface))] text-center !font-semibold !text-[color-mix(in_srgb,var(--accent)_48%,var(--text))] tabular-nums">{data.counts[key]}</Tag>
            <RightOutlined aria-hidden="true" className="!text-[var(--muted)] text-xs group-hover:!text-[var(--accent)]" />
          </a>
        </li>;
      })}
    </ul>
    {complete.length > 0 && <div className="border-t border-[var(--border)] pt-4">
      <div className="mb-3 text-xs font-medium text-[var(--muted)]">Bez braków</div>
      <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-3 p-0">
        {complete.map(key => <li key={key} className="flex items-center gap-2">
          <CheckCircleFilled aria-hidden="true" className="!text-[var(--success)]" />{fields[key][0]}
        </li>)}
      </ul>
    </div>}
  </>;
}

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
    : <QualitySummary data={data} />}
  </Card>;
}
