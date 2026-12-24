import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Table, Typography, type TableProps } from "antd";
import { authenticatedFetch } from "../../lib/auth";
type DirectoryColumn<T> = {
  title: string;
  width?: number | string;
  sorter?: (a: T, b: T) => number;
  render: (value: unknown, row: T) => ReactNode;
  actions?: boolean;
};

// Use the space available inside the panel, including when the sidebar is open.
export function DirectoryTable<T extends object>({
  columns,
  minWidth,
  ...props
}: Pick<
  TableProps<T>,
  "rowKey" | "loading" | "dataSource" | "pagination" | "locale" | "size"
> & {
  columns: DirectoryColumn<T>[];
  minWidth: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const element = container.current!;
    setCompact(element.clientWidth < minWidth);
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry.contentRect.width < minWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [minWidth]);
  const [first, ...others] = columns;
  return (
    <div ref={container} className="min-w-0 wrap-anywhere">
      <Table<T>
        {...props}
        className="[&_.ant-table-thead_th]:text-[length:var(--list-font)]!"
        tableLayout="fixed"
        size={compact ? "small" : props.size}
        columns={
          compact
            ? [
                {
                  title: first.title,
                  sorter: first.sorter,
                  render: (_, row) => (
                    <div className="grid min-w-0 grid-cols-1 gap-3 py-2">
                      {first.render(undefined, row)}
                      {others.map((column) => {
                        const value = column.render(undefined, row);
                        if (value === "—") return null;
                        return (
                          <div
                            key={column.title}
                            className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1"
                          >
                            {!column.actions && (
                              <Typography.Text type="secondary">
                                {column.title}
                              </Typography.Text>
                            )}
                            {value}
                          </div>
                        );
                      })}
                    </div>
                  ),
                },
              ]
            : columns
        }
      />
    </div>
  );
}
export function TableLoading() {
  return (
    <div role="status" aria-busy="true" aria-label="Wczytywanie danych Allegro">
      <div aria-hidden="true" className="divide-y divide-border">
        <div className="h-11 rounded-t-lg bg-border" />
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between gap-6 px-4 py-5"
          >
            <div className="h-4 w-1/3 rounded bg-border" />
            <div className="h-4 w-1/4 rounded bg-border" />
            <div className="h-8 w-1/5 rounded-lg bg-border" />
          </div>
        ))}
      </div>
    </div>
  );
}

export async function api(path: string, init?: RequestInit) {
  const response = await authenticatedFetch("/v1/admin/" + path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw new Error(
      data?.error || "Nie udało się pobrać danych. Spróbuj ponownie.",
    );
  return data;
}
