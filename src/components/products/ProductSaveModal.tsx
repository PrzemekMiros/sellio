import { useSyncExternalStore } from 'react';
import { Alert, Button, ConfigProvider, Flex, Modal, Progress, Space, Typography, theme } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';
import { productSave } from '../../lib/product-save-store';
import './product-save-modal.css';

function ProductSaveContent() {
  const state = useSyncExternalStore(productSave.subscribe, productSave.snapshot, productSave.serverSnapshot);
  const { token } = theme.useToken();
  const saving = state.phase === 'saving';
  const failed = state.phase === 'error';
  return <Modal open={state.open} title="Zapisywanie produktu" centered width={720}
    className="product-save-ant-modal" wrapClassName="product-save-ant-modal-wrap"
    getContainer={() => document.querySelector<HTMLElement>('.page-shell') || document.body}
    zIndex={token.zIndexPopupBase + 100} closable={false} maskClosable={false}
    keyboard={!saving} onCancel={productSave.close}
    footer={<Button type="primary" disabled={saving} onClick={productSave.close} data-product-save-close>Gotowe</Button>}>
    <Space direction="vertical" size={token.paddingLG} style={{ width: '100%' }} data-product-save-popup>
      <Typography.Text type="secondary" data-product-save-summary>
        Produkt: {state.name}{saving ? '' : failed ? ' — zapis wymaga poprawy.' : ' — zmiany zostały zapisane.'}
      </Typography.Text>
      <div>
        <Flex justify="space-between" gap={token.paddingSM}>
          <Typography.Text role="status" aria-live="polite" data-product-save-status>
            {saving ? 'Zapisywanie zmian…' : failed ? 'Nie udało się zapisać zmian.' : 'Zapis zakończony.'}
          </Typography.Text>
          <Typography.Text type="secondary" data-product-save-count>{saving ? '0 / 1' : '1 / 1'}</Typography.Text>
        </Flex>
        <Progress percent={100} status={saving ? 'active' : failed ? 'exception' : 'normal'}
          showInfo={false} strokeColor={failed ? token.colorError : token.colorPrimary}
          trailColor={token.colorFillSecondary} aria-label="Postęp zapisywania produktu"
          aria-valuenow={saving ? undefined : 100} aria-valuetext={saving ? 'Zapisywanie zmian' : failed ? 'Błąd zapisu' : 'Zapis zakończony'}
          data-product-save-progress />
      </div>
      {!saving && <Alert showIcon type={failed ? 'error' : 'success'} data-product-save-results
        message={failed ? state.error : 'Zmiany produktu zapisano w katalogu Sellnexo.'} />}
      {state.warning && <Alert showIcon type="warning" message={state.warning} />}
    </Space>
  </Modal>;
}

export default function ProductSaveModal() {
  return <AdminAntProvider><ConfigProvider componentSize="middle"><ProductSaveContent /></ConfigProvider></AdminAntProvider>;
}
