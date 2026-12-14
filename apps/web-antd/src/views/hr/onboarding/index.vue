<script lang="ts" setup>
import type { TablePaginationConfig } from 'ant-design-vue/es/table';

import type { EmployeeVO } from '#/api/hr';

import { onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  Input,
  message,
  Modal,
  Select,
  Table,
  Tag,
} from 'ant-design-vue';

import {
  completeChecklistItem,
  listChecklistInstances,
  startChecklist,
} from '#/api/hr/checklist';
import { getEmployees } from '#/api/hr/employee';
import {
  CHECKLIST_ITEM_STATUS_COLOR,
  CHECKLIST_ITEM_STATUS_MAP,
  EMPLOYEE_STATUS_COLOR,
  EMPLOYEE_STATUS_MAP,
  mapLabel,
  statusTagColor,
} from '#/views/hr/constants';
import { ROLE_NAME_MAP } from '#/views/hr/roles';
import { hrTablePagination, onTablePageChange } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const SCENE = 'ONBOARD' as const;

const loading = ref(false);
const employees = ref<EmployeeVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const keyword = ref('');
/** 入职清单默认看试用期，至少排除离职 */
const status = ref<number | undefined>(2);
const statusOptions = Object.entries(EMPLOYEE_STATUS_MAP).map(
  ([val, label]) => ({
    label,
    value: Number(val),
  }),
);

const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();

const viewingEmployee = ref<EmployeeVO | null>(null);
const checklist = ref<any[]>([]);
const checklistLoading = ref(false);
const generating = ref(false);

const employeeColumns = [
  { title: 'ID', dataIndex: 'id', width: 80 },
  { title: '姓名', dataIndex: 'name', width: 100 },
  { title: '工号', dataIndex: 'empNo', width: 120 },
  { title: '部门', dataIndex: 'deptName' },
  { title: '岗位', dataIndex: 'positionName' },
  { title: '状态', dataIndex: 'status', key: 'status', width: 90 },
  { title: '操作', key: 'action', width: 180 },
];

const checklistColumns = [
  {
    title: '事项',
    dataIndex: 'itemName',
    key: 'itemName',
    width: 220,
    ellipsis: true,
  },
  { title: '角色', dataIndex: 'assigneeRole', key: 'assigneeRole', width: 140 },
  { title: '必做', dataIndex: 'requiredFlag', key: 'requiredFlag', width: 100 },
  { title: '状态', dataIndex: 'status', key: 'status', width: 100 },
  { title: '操作', key: 'action', width: 100 },
];

async function loadEmployees() {
  loading.value = true;
  try {
    const result = await getEmployees({
      pageNum: pagination.current,
      pageSize: pagination.pageSize,
      keyword: keyword.value.trim() || undefined,
      status: status.value,
    });
    employees.value = result.records ?? [];
    pagination.total = Number(result.total ?? 0);
    pagination.current = result.pageNum ?? pagination.current;
    pagination.pageSize = result.pageSize ?? pagination.pageSize;
  } catch (error: any) {
    message.error(error?.message || error?.msg || '加载员工失败');
  } finally {
    loading.value = false;
  }
}

function handleSearch() {
  pagination.current = 1;
  void loadEmployees();
}

function handleTableChange(pag: TablePaginationConfig) {
  onTablePageChange(pag, pagination, () => {
    void loadEmployees();
  });
}

async function viewChecklist(record: EmployeeVO) {
  viewingEmployee.value = record;
  checklistLoading.value = true;
  checklist.value = [];
  try {
    const rows = await listChecklistInstances(record.id, SCENE);
    checklist.value = Array.isArray(rows) ? rows : [];
  } catch (error: any) {
    message.error(error?.message || error?.msg || '加载清单失败');
  } finally {
    checklistLoading.value = false;
  }
}

function confirmGenerate(ids: number[], label: string) {
  if (ids.length === 0) {
    message.warning('请先选择员工');
    return;
  }
  Modal.confirm({
    title: '确认生成清单',
    content: label,
    okText: '确认',
    cancelText: '取消',
    async onOk() {
      generating.value = true;
      try {
        for (const id of ids) {
          await startChecklist(id, SCENE);
        }
        message.success(
          ids.length > 1 ? '已批量生成入职清单' : '已生成入职清单',
        );
        if (viewingEmployee.value && ids.includes(viewingEmployee.value.id)) {
          await viewChecklist(viewingEmployee.value);
        }
      } catch (error: any) {
        message.error(error?.message || error?.msg || '生成失败');
        throw error;
      } finally {
        generating.value = false;
      }
    },
  });
}

function generateOne(record: EmployeeVO) {
  confirmGenerate([record.id], `确认为「${record.name}」生成入职清单？`);
}

function generateBatch() {
  const ids = checkedKeys.value.map(Number).filter((n) => !Number.isNaN(n));
  confirmGenerate(ids, `确认为选中的 ${ids.length} 名员工生成入职清单？`);
}

async function completeItem(id: number) {
  try {
    await completeChecklistItem(id);
    message.success('已完成');
    if (viewingEmployee.value) {
      await viewChecklist(viewingEmployee.value);
    }
  } catch (error: any) {
    message.error(error?.message || error?.msg || '操作失败');
  }
}

function roleLabel(code: string | undefined) {
  if (!code) return '-';
  return ROLE_NAME_MAP[code] ?? code;
}

onMounted(() => {
  void loadEmployees();
});
</script>

<template>
  <Page title="入职清单">
    <div class="hr-toolbar">
      <Input
        v-model:value="keyword"
        allow-clear
        class="hr-w-md"
        placeholder="姓名/工号"
        @press-enter="handleSearch"
      />
      <Select
        v-model:value="status"
        allow-clear
        :options="statusOptions"
        class="w-32"
        placeholder="在职状态"
        popup-class-name="hr-filter-select-dropdown"
      />
      <Button @click="handleSearch">查询</Button>
      <Button
        type="primary"
        :disabled="checkedCount === 0 || generating"
        :loading="generating"
        @click="generateBatch"
      >
        批量生成清单
      </Button>
      <Tag v-if="checkedCount > 0" color="blue">已勾选 {{ checkedCount }}</Tag>
      <Button v-if="checkedCount > 0" size="small" @click="clearChecked">
        取消选择
      </Button>
    </div>

    <Table
      :columns="employeeColumns"
      :data-source="employees"
      :loading="loading"
      :pagination="hrTablePagination(pagination)"
      :row-selection="rowSelection"
      class="mb-4"
      row-key="id"
      @change="handleTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'status'">
          <Tag :color="statusTagColor(EMPLOYEE_STATUS_COLOR, record.status)">
            {{ mapLabel(EMPLOYEE_STATUS_MAP, record.status) }}
          </Tag>
        </template>
        <div v-else-if="column.key === 'action'" class="flex gap-1">
          <Button
            size="small"
            type="link"
            @click="viewChecklist(record as EmployeeVO)"
          >
            查看清单
          </Button>
          <Button
            size="small"
            type="link"
            :disabled="generating"
            @click="generateOne(record as EmployeeVO)"
          >
            生成清单
          </Button>
        </div>
      </template>
    </Table>

    <div v-if="viewingEmployee" class="mb-2 text-sm text-gray-500">
      「{{ viewingEmployee.name }}（{{ viewingEmployee.empNo }}）」的入职清单
    </div>

    <Table
      v-if="viewingEmployee"
      :columns="checklistColumns"
      :data-source="checklist"
      :loading="checklistLoading"
      :pagination="false"
      :scroll="{ x: 660 }"
      row-key="id"
      size="small"
      table-layout="fixed"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'assigneeRole'">
          {{ roleLabel(record.assigneeRole) }}
        </template>
        <template v-else-if="column.key === 'requiredFlag'">
          <Tag
            :color="
              record.requiredFlag === 1 || record.requiredFlag === true
                ? 'red'
                : 'green'
            "
          >
            {{
              record.requiredFlag === 1 || record.requiredFlag === true
                ? '必做'
                : '可选'
            }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'status'">
          <Tag
            :color="statusTagColor(CHECKLIST_ITEM_STATUS_COLOR, record.status)"
          >
            {{ mapLabel(CHECKLIST_ITEM_STATUS_MAP, record.status) }}
          </Tag>
        </template>
        <Button
          v-else-if="column.key === 'action' && Number(record.status) === 0"
          size="small"
          type="link"
          @click="completeItem(record.id)"
        >
          完成
        </Button>
      </template>
    </Table>
  </Page>
</template>
