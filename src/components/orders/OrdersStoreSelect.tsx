import { useEffect, useState } from 'react';
import { ConfigProvider, Select } from 'antd';
import AdminAntProvider from '../ui/AdminAntProvider';

export default function OrdersStoreSelect() {
  const [value, setValue] = useState('');
  const [options, setOptions] = useState([{ value: '', label: 'Wszystkie sklepy' }]);
  useEffect(() => {
    const source = document.querySelector<HTMLSelectElement>('[data-orders-store]');
    if (!source) return;
    const sync = () => {
      setOptions(Array.from(source.options, option => ({ value: option.value, label: option.text })));
      setValue(source.value);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(source, { childList: true, subtree: true, attributes: true });
    source.addEventListener('change', sync);
    return () => { observer.disconnect(); source.removeEventListener('change', sync); };
  }, []);
  return <AdminAntProvider><ConfigProvider componentSize="middle" theme={{ token: { controlHeight: 42, fontSize: 14 } }}>
    <Select aria-label="Sklep z zamówieniami" style={{ width: '100%', fontWeight: 600 }} value={value} options={options} onChange={next => {
      setValue(next);
      const source = document.querySelector<HTMLSelectElement>('[data-orders-store]');
      if (source) { source.value = next; source.dispatchEvent(new Event('change', { bubbles: true })); }
    }} />
  </ConfigProvider></AdminAntProvider>;
}
