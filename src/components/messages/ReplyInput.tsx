import { ConfigProvider, Input } from 'antd';
import type { ComponentProps } from 'react';

/** Both reply fields share typography and state tokens, so hover cannot resize text. */
export default function ReplyInput(props: ComponentProps<typeof Input.TextArea>) {
  return <ConfigProvider theme={{ components: { Input: {
    lineWidth: 0,
    lineHeight: 1.7,
    borderRadius: 6,
    inputFontSize: 14,
    inputFontSizeSM: 14,
    paddingBlock: 10,
    paddingBlockSM: 10,
    paddingInline: 12,
    paddingInlineSM: 12,
    colorText: 'var(--text)',
    colorBgContainer: 'var(--surface)',
    hoverBg: 'var(--surface)',
    activeBg: 'var(--surface)',
    activeShadow: 'inset 0 0 0 1px var(--accent)',
  } } }}><Input.TextArea {...props} variant="outlined" /></ConfigProvider>;
}
