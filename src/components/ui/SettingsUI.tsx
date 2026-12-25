import type { PropsWithChildren } from 'react';
import { Card, ConfigProvider } from 'antd';
import type { CardProps } from 'antd';
import { adminLayoutTokens } from './admin-theme';

const fieldHeight = adminLayoutTokens.controlHeightLG;
const fieldFontSize = 15;
const fieldPadding = 13;

/** Shared settings controls; dimensions and appearance belong to Ant tokens. */
export function SettingsProvider({ children, account = false }: PropsWithChildren<{ account?: boolean }>) {
  return <ConfigProvider theme={{ components: {
    Input: { controlHeight: fieldHeight, inputFontSize: fieldFontSize, paddingInline: fieldPadding },
    Select: { controlHeight: fieldHeight, fontSize: fieldFontSize, paddingSM: fieldPadding + 1 },
    Form: { labelFontSize: 14 },
    Typography: { fontSizeHeading3: 16 },
    Card: { headerHeight: account ? 64 : 62, headerFontSize: account ? 17 : 16 },
    Collapse: { headerBg: 'transparent', contentBg: 'var(--surface)', headerPadding: '14px 16px', contentPadding: 0 },
    ...(account ? { Button: { controlHeight: 40 } } : {}),
  } }}><div className="min-w-0 [&_.ant-form-item-label>label]:font-semibold">{children}</div></ConfigProvider>;
}

/** Semantic Card slots keep responsive spacing independent from Ant's DOM hash. */
export function SettingsCard({ account = false, prompts = false, className = '', ...props }: CardProps & { account?: boolean; prompts?: boolean }) {
  return <Card {...props} className={`min-w-0 max-w-full ${className}`} classNames={{
    header: account
      ? '!px-7 max-[520px]:!px-4 [&_.ant-card-head-wrapper]:gap-4 max-[520px]:[&_.ant-card-head-wrapper]:flex-wrap max-[520px]:[&_.ant-card-head-wrapper]:gap-2 max-[520px]:[&_.ant-card-head-wrapper]:py-4'
      : `!px-6 max-[700px]:!px-[18px] [&_.ant-card-head-wrapper]:min-w-0 ${prompts ? '!min-h-[76px] [&_.ant-card-head-wrapper]:gap-5 [&_.ant-card-head-wrapper]:py-4 max-[700px]:[&_.ant-card-head-wrapper]:flex-col max-[700px]:[&_.ant-card-head-wrapper]:items-start max-[700px]:[&_.ant-card-head-wrapper]:gap-3' : ''}`,
    title: `min-w-0 !whitespace-normal !font-bold [overflow-wrap:anywhere] ${account ? '!leading-[1.35]' : `w-0 [&>div]:w-full [&>div]:min-w-0 [&_.anticon]:text-[var(--accent)] ${prompts ? 'max-[700px]:!w-full' : ''}`}`,
    body: `min-w-0 max-w-full overflow-x-clip ${account ? '!p-7 max-[520px]:!px-4' : `${prompts ? '!px-6 !pt-5 !pb-6' : '!px-6 !py-[26px]'} max-[700px]:!px-[18px] max-[700px]:!py-5`}`,
    extra: account ? 'max-[520px]:!ms-0' : `${prompts ? 'max-[700px]:!ms-0' : 'max-[700px]:[&_.ant-tag:last-child]:!hidden'}`,
  }} />;
}

export const settingsTextarea = '!min-h-60 !px-[14px] !py-[14px] !leading-[1.65] max-[700px]:!min-h-[280px]';
export const promptItemClasses = {
  header: '!items-center min-h-[52px] font-semibold transition-colors hover:bg-[color-mix(in_srgb,var(--accent)_6%,var(--surface))]',
  body: '!p-6 max-[700px]:!p-4',
};
export const settingsFooter = 'border border-[var(--border)] rounded-[10px] bg-[var(--surface)] shadow-[0_4px_16px_color-mix(in_srgb,var(--black)_4%,transparent)] [&>[role=status]]:min-h-[22px] [&>.ant-btn]:shrink-0 max-[700px]:[&>.ant-btn]:w-full';
