import { Progress } from 'antd';

/** Server-rendered fallback: visible even before the table's JavaScript arrives. */
export default function ProductsLoadingProgress() {
  return <div data-products-boot-progress role="status" aria-label="Ładowanie tabeli produktów" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px overflow-hidden">
    <div aria-hidden="true" className="w-1/4 motion-safe:animate-loading-slide motion-reduce:w-full">
      <Progress percent={100} status="normal" showInfo={false} strokeColor="var(--accent)" strokeLinecap="butt" size="small"
        className="!m-0 !block !w-full !p-0 !leading-none [&_.ant-progress-outer]:!block [&_.ant-progress-outer]:!w-full [&_.ant-progress-inner]:!block [&_.ant-progress-inner]:!overflow-hidden [&_.ant-progress-inner]:!rounded-none [&_.ant-progress-bg]:!h-px [&_.ant-progress-bg]:!rounded-none" />
    </div>
  </div>;
}
