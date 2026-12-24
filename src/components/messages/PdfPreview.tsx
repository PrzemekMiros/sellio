import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Flex, Spin } from 'antd';
import { DownloadOutlined, LeftOutlined, RightOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';

export default function PdfPreview({ file, fileName }: { file: Blob; fileName: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [error, setError] = useState('');
  const [download, setDownload] = useState('');
  const [rendering, setRendering] = useState(true);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setDownload(url);
    let stopped = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function load() {
      const [lib, worker, data] = await Promise.all([
        import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'), file.arrayBuffer(),
      ]);
      if (stopped) return;
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      task = lib.getDocument({ data, useWasm: false, maxImageSize: 24_000_000 });
      const doc = await task.promise;
      if (!stopped) setPdf(doc);
    }
    load().catch(reason => {
      if (!stopped) setError(reason?.name === 'PasswordException' ? 'Dokument jest chroniony hasłem. Pobierz go, aby otworzyć na urządzeniu.' : 'Nie można otworzyć dokumentu PDF.');
    });
    return () => { stopped = true; URL.revokeObjectURL(url); void task?.destroy(); };
  }, [file]);

  useEffect(() => {
    const target = canvas.current;
    if (!pdf || !target) return;
    let stopped = false;
    let render: RenderTask | undefined;
    setRendering(true);
    setError('');
    pdf.getPage(page).then(async sheet => {
      if (stopped) return;
      const original = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({ scale: Math.min(1800 / original.width, 3000 / original.height) });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      target.parentElement?.scrollTo(0, 0);
      render = sheet.render({ canvas: target, viewport });
      await render.promise;
    }).catch(() => {
      if (!stopped) setError('Nie można wyświetlić strony dokumentu.');
    }).finally(() => { if (!stopped) setRendering(false); });
    return () => { stopped = true; render?.cancel(); };
  }, [pdf, page]);

  return <Flex vertical gap={12}>
    <Flex align="center" justify="space-between" wrap gap={8}>
      {pdf && <>
        <Flex align="center" gap={8}>
          <Button aria-label="Poprzednia strona" icon={<LeftOutlined />} disabled={page === 1} onClick={() => setPage(page - 1)} />
          <span aria-live="polite">{page} / {pdf.numPages}</span>
          <Button aria-label="Następna strona" icon={<RightOutlined />} disabled={page === pdf.numPages} onClick={() => setPage(page + 1)} />
        </Flex>
        <Flex align="center" gap={8}>
          <Button aria-label="Pomniejsz" icon={<ZoomOutOutlined />} disabled={zoom === 100} onClick={() => setZoom(zoom - 50)} />
          {zoom}%
          <Button aria-label="Powiększ" icon={<ZoomInOutlined />} disabled={zoom === 300} onClick={() => setZoom(zoom + 50)} />
        </Flex>
      </>}
      {download && <Button href={download} download={fileName} icon={<DownloadOutlined />}>Pobierz PDF</Button>}
    </Flex>
    {error ? <Alert type="error" showIcon message={error} /> : rendering && <Spin />}
    <div style={{ overflow: 'auto', maxHeight: '60dvh' }}>
      <canvas ref={canvas} aria-label={fileName} style={{ display: rendering || error ? 'none' : 'block', width: zoom + '%', maxWidth: 'none', height: 'auto' }} />
    </div>
  </Flex>;
}
