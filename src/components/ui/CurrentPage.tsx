import { theme } from 'antd';

export default function CurrentPage({ page }: { page: number }) {
  const { token } = theme.useToken();
  return <span className="offers-current-page inline-flex items-center justify-center " aria-label="Aktualna strona" aria-current="page" style={{
    fontSize: token.fontSize,
    width: token.controlHeight, height: token.controlHeight, color: token.colorPrimary,
    background: 'color-mix(in srgb, var(--accent) 12%, var(--surface))',
    border: `${token.lineWidth}px ${token.lineType} ${token.colorPrimary}`,
    borderRadius: token.borderRadius, fontWeight: token.fontWeightStrong,
  }}>{page}</span>;
}
