import type { HTMLAttributes } from 'react';
import { ConfigProvider } from 'antd';
import { DownOutlined } from '@ant-design/icons';

export const ListActionArrow = () => <DownOutlined aria-hidden="true" className="shrink-0 text-xs" />;

export const listActionLayout = '!flex !w-44 !items-center !justify-between';
export const listPaginationLayout = 'ml-auto flex flex-wrap items-center justify-end gap-2 max-[600px]:w-full [&>label]:!text-[13px] [&>label]:!font-normal [&>label]:whitespace-nowrap';

/** Shared toolbar geometry; Ant tokens own control surfaces and sizing. */
export default function ListToolbar({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <ConfigProvider theme={{ components: { Button: {
    defaultBg: 'var(--control-background)',
    defaultActiveBg: 'var(--control-background)',
  } } }}>
    <div {...props} className={"flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 border-b border-[var(--border)] px-3 py-2 text-[13px] " + className} />
  </ConfigProvider>;
}
