import type { TablePaginationConfig } from 'ant-design-vue/es/table';

/** Ant Design Table bodyCell record cast */
export function asRow<T>(record: Record<string, unknown>): T {
  return record as T;
}

export const HR_PAGE_SIZE_OPTIONS = ['10', '20', '50', '100'];

/** Unified table pagination: always show page-size selector */
export function hrTablePagination(
  pagination: {
    current?: number;
    pageSize?: number;
    total?: number;
  },
  extra?: TablePaginationConfig,
): TablePaginationConfig {
  return {
    current: pagination.current ?? 1,
    pageSize: pagination.pageSize ?? 10,
    total: pagination.total ?? 0,
    showSizeChanger: true,
    pageSizeOptions: HR_PAGE_SIZE_OPTIONS,
    showTotal: (t: number) => `共 ${t} 条`,
    ...extra,
  };
}

/** Unified Table pagination change callback */
export function onTablePageChange(
  pag: TablePaginationConfig,
  pagination: { current: number; pageSize: number },
  reload: () => void,
) {
  pagination.current = pag.current ?? 1;
  pagination.pageSize = pag.pageSize ?? 10;
  reload();
}

/** Parse Select change value to number */
export function asSelectNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string' && value !== '') {
    const n = Number(value);
    return Number.isNaN(n) ? undefined : n;
  }
  return undefined;
}