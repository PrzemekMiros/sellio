import { theme } from 'antd';

export default function CurrentPage({ page }: { page: number }) {
  const { token } = theme.useToken();
  return <span className="offers-current-page" aria-label="Aktualna strona" aria-current="page" style={{
    color: token.colorPrimary, background: token.colorPrimaryBg,
    border: `${token.lineWidth}px ${token.lineType} ${token.colorPrimary}`,
    borderRadius: token.borderRadius, fontWeight: token.fontWeightStrong,
  }}>{page}</span>;
}
