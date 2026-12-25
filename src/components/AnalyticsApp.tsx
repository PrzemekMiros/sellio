import { useEffect, useState } from 'react';
import { ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Empty, Flex, Progress, Row, Select, Skeleton, Statistic, Table, Typography, theme } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';
import { isLocalPreview } from '../lib/auth';
import { loadAnalytics, summarizeOrders, type AnalyticsEntry } from '../lib/analytics';

function DailyChart({ daily, metric, currency }: { daily: ReturnType<typeof summarizeOrders>['daily']; metric: 'value' | 'count'; currency: string }) {
  const { token } = theme.useToken();
  const max = Math.max(1, ...daily.map(day => day[metric]));
  const min = Math.min(0, ...daily.map(day => day[metric]));
  const y = (value: number) => 16 + (max - value) / (max - min) * 170;
  const step = 540 / daily.length;
  const format = (value: number) => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: metric === 'count' ? 0 : 2 }).format(value);
  return <svg viewBox="0 0 640 230" role="img" aria-label={metric === 'value' ? `Wartość zamówień dziennie w ${currency}` : 'Liczba zamówień dziennie'} style={{ width: '100%', display: 'block', minHeight: 180, fontSize: token.fontSizeSM }}>
    <title>{metric === 'value' ? `Wartość zamówień (${currency})` : 'Liczba zamówień'} — szczegółowe wartości w tabeli danych poniżej</title>
    {[min, (max + min) / 2, max].filter((value, index, list) => list.indexOf(value) === index && (metric !== 'count' || Number.isInteger(value))).map(value => <g key={value}><line x1="80" x2="620" y1={y(value)} y2={y(value)} stroke={token.colorBorderSecondary} /><text x="70" y={y(value) + 4} textAnchor="end" fill={token.colorTextSecondary}>{new Intl.NumberFormat('pl-PL', { notation: 'compact', maximumFractionDigits: 1 }).format(value)}</text></g>)}
    {daily.map((day, index) => <g key={day.key}>
      <rect x={80 + index * step + step * .15} y={Math.min(y(0), y(day[metric]))} width={step * .7} height={Math.abs(y(day[metric]) - y(0))} rx={2} fill={metric === 'value' ? token.colorPrimary : token.colorInfo}><title>{day.label}: {format(day[metric])}{metric === 'value' ? ` ${currency}` : ' zamówień'}</title></rect>
      {(index === 0 || index === daily.length - 1 || index % Math.ceil(daily.length / 4) === 0) && <text x={80 + (index + .5) * step} y="215" textAnchor="middle" fill={token.colorTextSecondary}>{day.label}</text>}
    </g>)}
  </svg>;
}

function AnalyticsContent() {
  const { token } = theme.useToken();
  const [entries, setEntries] = useState<AnalyticsEntry[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [days, setDays] = useState(30);
  const [currency, setCurrency] = useState('PLN');
  const [showTable, setShowTable] = useState(false);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(false); setPreview(isLocalPreview());
    loadAnalytics().then(result => { if (active) { setEntries(result.entries); setWarnings(result.warnings); } }).catch(() => { if (active) { setError(true); setEntries([]); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision]);
  const currencies = [...new Set(entries.map(({ order }) => order.currency?.toUpperCase()).filter((value): value is string => !!value))].sort();
  const selectedCurrency = currencies.includes(currency) ? currency : currencies[0] || 'PLN';
  const result = summarizeOrders(entries, days, selectedCurrency);
  const money = (value: number) => `${value.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${selectedCurrency}`;
  return <Flex vertical gap={token.marginLG} data-analytics aria-busy={loading}>
    <Flex wrap gap={token.margin} justify="space-between" align="center">
      <Typography.Text type="secondary">Wyniki na podstawie zapisanych zamówień</Typography.Text>
      <Flex wrap gap={token.marginXS} align="center">
        <Select aria-label="Zakres czasu" value={days} onChange={setDays} options={[7, 30, 90].map(value => ({ value, label: `Ostatnie ${value} dni` }))} />
        <Select aria-label="Waluta" value={selectedCurrency} onChange={setCurrency} options={(currencies.length ? currencies : ['PLN']).map(value => ({ value, label: value }))} />
        <Button icon={<ReloadOutlined aria-hidden="true" />} onClick={() => setRevision(value => value + 1)} loading={loading}>Odśwież</Button>
      </Flex>
    </Flex>
    {preview && <Alert showIcon type="info" message="Podgląd demonstracyjny — dane przykładowe" />}
    {error ? <Alert showIcon type="error" message="Nie udało się pobrać danych analityki" description="Spróbuj ponownie, używając przycisku Odśwież." /> : <>
      {!loading && warnings.length > 0 && <Alert showIcon type="warning" message="Dane mogą być niepełne" description={warnings.join(' ')} />}
      <Row gutter={[token.marginLG, token.marginLG]}>
        {([['Wartość zamówień', money(result.value)], ['Liczba zamówień', result.count], ['Średnia wartość zamówienia', money(result.count ? result.value / result.count : 0)]] as const).map(([title, value]) => <Col xs={24} md={8} key={title}><Card><Statistic title={title} value={value} loading={loading} /></Card></Col>)}
      </Row>
      {loading ? <Card><Skeleton active paragraph={{ rows: 7 }} /></Card> : !result.count ? <Card><Empty description="Brak zamówień w wybranym okresie i walucie. Zmień zakres lub sprawdź integracje." /></Card> : <>
        <Row gutter={[token.marginLG, token.marginLG]}>
          <Col xs={24} xl={12}><Card title={`Wartość zamówień · ${selectedCurrency}`}><DailyChart daily={result.daily} metric="value" currency={selectedCurrency} /></Card></Col>
          <Col xs={24} xl={12}><Card title="Zamówienia dzień po dniu"><DailyChart daily={result.daily} metric="count" currency={selectedCurrency} /></Card></Col>
        </Row>
        <Card title="Zamówienia według kanału"><Flex vertical gap={token.margin}>{result.channels.map(([name, count]) => <div key={name}><Flex justify="space-between" gap={token.margin}><Typography.Text>{name}</Typography.Text><Typography.Text strong>{count}</Typography.Text></Flex><Progress percent={Math.round(count / result.count * 100)} strokeColor={token.colorPrimary} /></div>)}</Flex></Card>
        <Button aria-expanded={showTable} aria-controls="analytics-data" onClick={() => setShowTable(value => !value)}>{showTable ? 'Ukryj tabelę danych' : 'Pokaż tabelę danych'}</Button>
        {showTable && <div id="analytics-data"><Table size="small" rowKey="key" dataSource={result.daily} pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 400 }} columns={[{ title: 'Data', dataIndex: 'key' }, { title: 'Zamówienia', dataIndex: 'count' }, { title: 'Wartość', dataIndex: 'value', render: money }]} /></div>}
      </>}
      {!loading && result.omitted > 0 && <Alert type="warning" showIcon message={`Pominięto ${result.omitted} zamówień bez poprawnej daty lub kwoty.`} />}
    </>}
    <Typography.Paragraph type="secondary">Zakres obejmuje dzisiaj i poprzednie dni według lokalnej daty utworzenia zamówienia. Wartość to suma kwot zamówień, ze wszystkimi statusami, także anulowanymi i zwróconymi — nie jest raportem opłaconej sprzedaży. Waluty prezentujemy oddzielnie. Zestawienie obejmuje dane dostępne w połączonych kanałach.</Typography.Paragraph>
  </Flex>;
}

export default function AnalyticsApp() { return <AdminAntProvider><AnalyticsContent /></AdminAntProvider>; }
