import { AppstoreOutlined, BarChartOutlined, BoxPlotOutlined, BulbOutlined, FileTextOutlined, InfoCircleOutlined, MailOutlined, PhoneOutlined, RightOutlined, ShoppingOutlined, TagsOutlined, ToolOutlined } from '@ant-design/icons';
import { Button, Card, Col, Collapse, ConfigProvider, Flex, Row, Space, Typography, theme } from 'antd';
import AdminAntProvider from './ui/AdminAntProvider';

const { Paragraph, Text, Title } = Typography;
interface Props { basePath?: '/admin' | '/demo'; }

const functions = [
  { icon: <AppstoreOutlined />, title: 'Strona główna i pulpit', summary: 'Najważniejsze informacje i skróty do codziennej pracy.', paragraphs: ['Pulpit jest punktem startowym pracy w Sellio. Docelowo pokazuje najważniejsze dane ze wszystkich podłączonych kanałów: nowe zamówienia, przesyłki oczekujące na nadanie oraz zdarzenia wymagające uwagi.', 'Z pulpitu możesz szybko przejść do konfiguracji integracji, listy zamówień i katalogu produktów. Dane pojawiają się automatycznie po prawidłowym połączeniu sklepu lub konta marketplace.'], href: '/admin', link: 'Przejdź do pulpitu' },
  { icon: <ToolOutlined />, title: 'Integracje', summary: 'Połączenia ze sklepami, marketplace i systemem fakturowym.', paragraphs: ['Centrum Integracji służy do podłączania zewnętrznych systemów do Sellio. Obecnie możesz skonfigurować WooCommerce, PrestaShop, Allegro, eBay oraz Fakturownię. Każde połączenie jest przypisane do Twojego konta i pozostaje zapisane po ponownym zalogowaniu.', 'Dla sklepów internetowych Sellio sprawdza dostęp do katalogu i odbiera dane produktów oraz zamówień. W tabeli aktywnych integracji zobaczysz nazwę systemu, zakres pobieranych i wysyłanych danych oraz przycisk ponownej konfiguracji.'], href: '/admin/integracje', link: 'Przejdź do integracji' },
  { icon: <ShoppingOutlined />, title: 'Zamówienia', summary: 'Obsługa zamówień z WooCommerce i PrestaShop w jednym widoku.', paragraphs: ['Nowe zamówienia oraz późniejsze zmiany statusu są automatycznie przekazywane do Sellio przez zainstalowany w sklepie moduł Connector. Jeśli masz kilka sklepów, możesz przełączać źródło zamówień za pomocą listy nad tabelą.', 'Po otwarciu zamówienia zobaczysz dane klienta, adres rozliczeniowy i dostawy, kontakt, pozycje, ilości, wartości oraz podsumowanie płatności. Status realizacji możesz zmienić bezpośrednio w Sellio - dostępne opcje są dopasowane do wybranego systemu sklepowego.'], href: '/admin/zamowienia/lista', link: 'Otwórz zamówienia' },
  { icon: <BoxPlotOutlined />, title: 'Produkty i magazyny', summary: 'Import katalogu, wariantów, cen, zdjęć oraz stanów magazynowych.', paragraphs: ['Sellio importuje produkty z podłączonego WooCommerce lub PrestaShop. Katalog obejmuje między innymi nazwę, SKU, cenę, dostępność, stan magazynowy, warianty, opisy i zdjęcia zapisane w sklepie.', 'Przy wielu połączeniach możesz wybrać konkretny magazyn. Import pełny odświeża cały katalog, a kolejne synchronizacje pozwalają pobierać zmienione dane. Usunięcie produktu z katalogu Sellio nie usuwa go automatycznie ze źródłowego sklepu.'], href: '/admin/produkty/lista', link: 'Otwórz produkty' },
  { icon: <TagsOutlined />, title: 'Wystawianie ofert na Allegro', summary: 'Przygotowywanie ofert na podstawie produktów ze sklepu.', paragraphs: ['Moduł wystawiania wykorzystuje zaimportowany katalog WooCommerce jako źródło danych. Dla każdego produktu możesz przygotować osobny szkic oferty, uzupełnić tytuł, cenę, ilość, kategorię, opis, zdjęcia oraz wymagane warunki sprzedaży.', 'Szkice są zapisywane na koncie, dlatego można wrócić do nich po odświeżeniu strony lub ponownym zalogowaniu. Dostępne są również operacje zbiorcze, filtrowanie produktów, kontrola błędów i publikowanie poprawnie przygotowanych ofert.'], href: '/admin/allegro/wystawianie', link: 'Przygotuj ofertę' },
  { icon: <FileTextOutlined />, title: 'Fakturownia', summary: 'Połączenie konta fakturowego z panelem Sellio.', paragraphs: ['Integracja z Fakturownią pozwala bezpiecznie połączyć konto za pomocą adresu firmowego i kodu autoryzacyjnego API. Podczas konfiguracji Sellio sprawdza poprawność dostępu, a token pozostaje zapisany wyłącznie po stronie serwera.', 'W sekcji Zamówienia → Faktury wybierzesz konto Fakturowni, pobierzesz listę dokumentów i ich pliki PDF. W Integracjach zmienisz nazwę i token konta lub rozłączysz je bez usuwania dokumentów w Fakturowni. Wystawianie faktur z zamówień nie jest częścią tego etapu integracji.'], href: '/admin/integracje', link: 'Skonfiguruj Fakturownię' },
  { icon: <BarChartOutlined />, title: 'Analityka', summary: 'Zbiorczy obraz sprzedaży i wyników poszczególnych kanałów.', paragraphs: ['Sekcja Analityka jest przeznaczona do prezentowania sprzedaży, liczby zamówień, wartości transakcji i wyników według kanału. Pozwoli porównywać sklepy oraz marketplace bez ręcznego łączenia raportów.', 'Moduł pozostaje w przygotowaniu. Po jego uruchomieniu dane będą pochodziły z zapisanych integracji i pojawią się automatycznie po zakończonej synchronizacji.'], href: '/admin/analityka', link: 'Zobacz analitykę' },
];

function HelpContent({ basePath = '/admin' }: Props) {
  const { token } = theme.useToken();
  const proseStyle = { width: '100%', maxWidth: '76ch', minWidth: 0, overflowWrap: 'anywhere' as const, lineHeight: token.lineHeightLG };
  const href = (path: string) => path.replace(/^\/admin/, basePath);
  const items = functions.map(item => ({
    key: item.title,
    label: <Flex align="flex-start" gap={token.margin}>
      <span aria-hidden="true" style={{ color: token.colorPrimary, fontSize: token.fontSizeHeading3, flexShrink: 0 }}>{item.icon}</span>
      <Flex vertical gap={token.marginXS} style={{ ...proseStyle, flex: 1 }}>
        <Text strong style={{ fontSize: token.fontSizeHeading4, lineHeight: token.lineHeightHeading4 }}>{item.title}</Text>
        <Text type="secondary">{item.summary}</Text>
      </Flex>
    </Flex>,
    children: <Space direction="vertical" size={token.margin} style={proseStyle}>
      {item.paragraphs.map(paragraph => <Paragraph key={paragraph} className="!text-[var(--muted)]" style={{ margin: 0, lineHeight: token.lineHeightLG }}>{paragraph}</Paragraph>)}
      <Button href={href(item.href)} icon={<RightOutlined />} iconPosition="end" style={{ maxWidth: '100%', height: 'auto', minHeight: token.controlHeight, whiteSpace: 'normal' }}>{item.link}</Button>
    </Space>,
  }));

  return <Row gutter={[token.marginLG, token.marginLG]} align="top" aria-labelledby="help-title" data-help-overview>
    <Col xs={24} xl={17} style={{ minWidth: 0 }}>
    <Flex vertical gap={token.marginLG}>
    <Card styles={{ body: { padding: token.paddingLG } }}>
      <Flex align="flex-start" gap={token.marginLG}>
        <InfoCircleOutlined style={{ color: token.colorPrimary, fontSize: token.fontSizeHeading3, flexShrink: 0 }} aria-hidden="true" />
        <div style={{ minWidth: 0 }}>
          <Text type="secondary">PRZEWODNIK PO SYSTEMIE</Text>
          <Title id="help-title" level={2} style={{ fontSize: token.fontSizeHeading3, lineHeight: token.lineHeightHeading3, margin: `${token.marginSM}px 0 ${token.margin}px` }}>Jak działa SellNexo?</Title>
          <Paragraph className="!text-[var(--muted)]" style={{ ...proseStyle, margin: 0 }}>Porządkuje sprzedaż wielokanałową w jednym panelu. Połącz swoje systemy, zaimportuj katalog, odbieraj zamówienia i zarządzaj ofertami bez ciągłego przełączania się między osobnymi aplikacjami.</Paragraph>
        </div>
      </Flex>
    </Card>
    <ConfigProvider theme={{ components: { Collapse: { headerBg: token.colorBgContainer, contentBg: token.colorBgContainer, headerPadding: token.paddingLG, contentPadding: `${token.paddingLG}px ${token.paddingLG}px ${token.paddingLG}px ${token.paddingLG + token.fontSizeHeading3 + token.margin}px` } } }}>
      <Collapse size="middle" items={items} defaultActiveKey={[functions[0].title]} expandIconPosition="end" />
    </ConfigProvider>
    </Flex>
    </Col>
    <Col xs={24} xl={7} className="help-start-sidebar" style={{ minWidth: 0 }}>
    <aside aria-labelledby="help-start-title">
    <Flex vertical gap={token.marginLG}>
    <Card styles={{ body: { padding: token.paddingLG } }}>
    <Flex vertical align="flex-start" gap={token.marginLG}>
      <BulbOutlined aria-hidden="true" style={{ color: token.colorPrimary, fontSize: token.fontSizeHeading3 }} />
      <Title id="help-start-title" level={3} style={{ margin: 0, fontSize: token.fontSizeHeading4 }}>Najlepszy punkt startowy</Title>
      <Text className="!text-[var(--muted)]">Najpierw przejdź do Integracji i dodaj swój sklep. Po poprawnym połączeniu zaimportuj produkty, a nowe zamówienia będą pojawiać się automatycznie w odpowiedniej zakładce.</Text>
      <Button type="primary" size="large" href={href('/admin/integracje')} icon={<RightOutlined />} iconPosition="end" style={{ maxWidth: '100%', height: 'auto', minHeight: token.controlHeightLG, paddingInline: token.paddingLG, paddingBlock: token.paddingXS, whiteSpace: 'normal' }}>Przejdź do integracji</Button>
    </Flex>
    </Card>
    <Card styles={{ body: { padding: token.paddingLG } }}>
      <Flex vertical align="flex-start" gap={token.margin}>
        <Title level={3} style={{ margin: 0, fontSize: token.fontSizeHeading4 }}>Kontakt</Title>
        <Typography.Link href="mailto:kontakt@sellnexo.pl" style={{ display: 'flex', alignItems: 'center', gap: token.marginSM, overflowWrap: 'anywhere' }}><MailOutlined aria-hidden="true" /><span>kontakt@sellnexo.pl</span></Typography.Link>
        <Typography.Link href="tel:+48788660190" style={{ display: 'flex', alignItems: 'center', gap: token.marginSM }}><PhoneOutlined aria-hidden="true" /><span>+48 788 660 190</span></Typography.Link>
      </Flex>
    </Card>
    </Flex>
    </aside>
    </Col>
  </Row>;
}

export default function HelpOverviewApp(props: Props) {
  return <AdminAntProvider><HelpContent {...props} /></AdminAntProvider>;
}
