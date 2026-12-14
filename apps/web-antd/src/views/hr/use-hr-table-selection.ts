import type { TableProps } from 'ant-design-vue';

import { computed, ref } from 'vue';

/** Table multi-select without blue row highlight (see hr-common.css) */
export function useHrTableSelection() {
  const checkedKeys = ref<(number | string)[]>([]);

  const rowSelection = computed<TableProps['rowSelection']>(() => ({
    selectedRowKeys: checkedKeys.value,
    onChange: (keys) => {
      checkedKeys.value = keys as (number | string)[];
    },
    // 翻页后保留已勾选记录，便于逐页勾选后一次性批量处理
    preserveSelectedRowKeys: true,
  }));

  function clearChecked() {
    checkedKeys.value = [];
  }

  const checkedCount = computed(() => checkedKeys.value.length);

  return {
    checkedCount,
    checkedKeys,
    clearChecked,
    rowSelection,
  };
}