<script lang="ts" setup>
import type { DepartmentVO } from '#/api/hr';

import { computed, onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'ant-design-vue';

import {
  createDepartment,
  deleteDepartment,
  getDepartmentLeaders,
  getDepartmentTree,
  updateDepartment,
} from '#/api/hr';
import { reconcileWorkflow } from '#/api/hr/workflow';
import { confirmBatchAction, toCheckedIds } from '#/views/hr/batch-action';
import {
  COMMON_STATUS,
  COMMON_STATUS_COLOR,
  flattenDepartmentOptions,
  flattenDepartments,
  statusTagColor,
} from '#/views/hr/constants';
import { hasAnyRole, ROLE_HR_SSC, useHrAccess } from '#/views/hr/roles';
import {
  useRefreshOnReturn,
  workflowChanged,
} from '#/views/hr/todo/workflow-state';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const { canFeat, userRoles } = useHrAccess();
const syncing = ref(false);
async function syncApprovers() {
  if (syncing.value) return;
  syncing.value = true;
  try {
    const count = await reconcileWorkflow();
    workflowChanged();
    message.success(
      count ? `已重新分派 ${count} 条初审待办` : '待办已与部门负责人一致',
    );
    await loadData();
  } finally {
    syncing.value = false;
  }
}
const canManageOrg = computed(() => canFeat('feat.org.manage'));
const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();
const loading = ref(false);
const treeData = ref<DepartmentVO[]>([]);
const expandedDepartments = ref<number[]>([]);
let initialized = false;
const modalOpen = ref(false);
const editing = ref<DepartmentVO | null>(null);

const leaderOptions = ref<
  { disabled?: boolean; label: string; value: number }[]
>([]);

const formState = reactive({
  deptCode: '',
  deptName: '',
  leaderId: undefined as number | undefined,
  parentId: 0,
  sortOrder: 0,
  status: 1,
});

const parentOptions = computed(() => {
  const excluded = new Set(
    editing.value ? flattenDepartments([editing.value]).map((d) => d.id) : [],
  );
  return [
    { label: '顶级部门', value: 0 },
    ...flattenDepartmentOptions(treeData.value).filter(
      (d) => !excluded.has(d.value),
    ),
  ];
});

const columns = [
  { dataIndex: 'deptName', key: 'deptName', title: '部门名称', width: 220 },
  { dataIndex: 'deptCode', key: 'deptCode', title: '部门编码', width: 140 },
  {
    dataIndex: 'leaderName',
    key: 'leaderName',
    title: '部门负责人',
    width: 140,
  },
  { dataIndex: 'sortOrder', key: 'sortOrder', title: '排序', width: 80 },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  { key: 'action', title: '操作', width: 220 },
];

async function loadData() {
  loading.value = true;
  try {
    treeData.value = await getDepartmentTree();
    // Ant Design Vue 会把空的 children 数组也视作可展开节点。
    for (const node of flattenDepartments(treeData.value)) {
      if (!node.children?.length) node.children = undefined;
    }
    if (!initialized) {
      expandedDepartments.value = flattenDepartments(treeData.value)
        .filter((node) => node.children?.length)
        .map((node) => node.id);
      initialized = true;
    }
  } finally {
    loading.value = false;
  }
}

function resetForm() {
  formState.deptCode = '';
  formState.deptName = '';
  formState.leaderId = undefined;
  formState.parentId = 0;
  formState.sortOrder = 0;
  formState.status = 1;
  leaderOptions.value = [];
}

async function loadLeaderOptions(deptId: number) {
  leaderOptions.value = [];
  const options = await getDepartmentLeaders(deptId);
  if (editing.value?.id !== deptId) return;
  const current = editing.value;
  leaderOptions.value =
    current?.leaderId &&
    !options.some((item) => item.value === current.leaderId)
      ? [
          {
            value: current.leaderId,
            label: `${current.leaderName || '原负责人'}（不可用，请更换或清空）`,
            disabled: true,
          },
          ...options,
        ]
      : options;
}

function openCreate(parentId = 0) {
  editing.value = null;
  resetForm();
  formState.parentId = parentId;
  modalOpen.value = true;
}

async function openEdit(record: DepartmentVO) {
  editing.value = record;
  formState.deptCode = record.deptCode;
  formState.deptName = record.deptName;
  formState.leaderId = record.leaderId;
  formState.parentId = record.parentId ?? 0;
  formState.sortOrder = record.sortOrder ?? 0;
  formState.status = record.status ?? 1;
  modalOpen.value = true;
  await loadLeaderOptions(record.id);
}

async function handleSubmit() {
  if (!formState.deptName || !formState.deptCode) {
    message.warning('请填写部门名称和编码');
    return;
  }
  try {
    if (editing.value) {
      await updateDepartment(editing.value.id, {
        deptName: formState.deptName,
        parentId: formState.parentId,
        leaderId: formState.leaderId ?? null,
        sortOrder: formState.sortOrder,
        status: formState.status,
      });
      workflowChanged();
      message.success('部门已更新，相关待办已同步');
    } else {
      await createDepartment({ ...formState });
      if (
        formState.parentId &&
        !expandedDepartments.value.includes(formState.parentId)
      )
        expandedDepartments.value.push(formState.parentId);
      message.success('创建成功');
    }
    modalOpen.value = false;
    await loadData();
  } catch {
    // 错误已由拦截器提示
  }
}

async function handleDelete(record: DepartmentVO) {
  await deleteDepartment(record.id);
  message.success('删除成功');
  await loadData();
}

function batchDelete() {
  confirmBatchAction({
    title: '批量删除部门',
    content: `确认删除选中的 ${checkedCount.value} 个部门？`,
    ids: toCheckedIds(checkedKeys.value),
    run: (id) => deleteDepartment(id),
    onDone: async () => {
      clearChecked();
      await loadData();
    },
  });
}

useRefreshOnReturn(loadData);
onMounted(loadData);
</script>

<template>
  <Page
    description="部门负责人是本部门员工的直属上级。调整负责人时自动交接待初审的申请，已完成的审批记录保留。"
    title="部门管理"
  >
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <Button v-if="canManageOrg" type="primary" @click="openCreate(0)">
        新增根部门
      </Button>
      <Button
        v-if="canManageOrg && hasAnyRole(userRoles, ROLE_HR_SSC)"
        :loading="syncing"
        @click="syncApprovers"
      >
        同步审批负责人
      </Button>
      <Button
        v-if="canManageOrg"
        danger
        :disabled="checkedCount === 0"
        @click="batchDelete"
      >
        批量删除
      </Button>
      <Tag v-if="checkedCount > 0" color="blue">已勾选 {{ checkedCount }}</Tag>
      <Button v-if="checkedCount > 0" size="small" @click="clearChecked">
        取消选择
      </Button>
    </div>
    <Table
      :columns="columns"
      :data-source="treeData"
      :loading="loading"
      :pagination="false"
      :row-selection="canManageOrg ? rowSelection : undefined"
      children-column-name="children"
      v-model:expanded-row-keys="expandedDepartments"
      row-key="id"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'leaderName'">
          <span v-if="record.leaderActive">{{ record.leaderName }}</span>
          <Tag v-else-if="record.leaderId" color="orange">
            {{ record.leaderName || '原负责人' }} · 不可用
          </Tag>
          <span v-else class="text-gray-400">未设置</span>
        </template>
        <template v-else-if="column.key === 'status'">
          <Tag :color="statusTagColor(COMMON_STATUS_COLOR, record.status)">
            {{ COMMON_STATUS[record.status] ?? record.status }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'action'">
          <Space v-if="canManageOrg">
            <Button size="small" type="link" @click="openEdit(record as any)">
              编辑
            </Button>
            <Button size="small" type="link" @click="openCreate(record.id)">
              新增子部门
            </Button>
            <Popconfirm
              title="确定删除该部门？"
              @confirm="handleDelete(record as any)"
            >
              <Button danger size="small" type="link">删除</Button>
            </Popconfirm>
          </Space>
        </template>
      </template>
    </Table>

    <Modal
      v-model:open="modalOpen"
      :title="editing ? '编辑部门' : '新增部门'"
      @ok="handleSubmit"
    >
      <Form layout="vertical">
        <Form.Item label="部门名称" required>
          <Input v-model:value="formState.deptName" />
        </Form.Item>
        <Form.Item v-if="!editing" label="部门编码" required>
          <Input v-model:value="formState.deptCode" />
        </Form.Item>
        <Form.Item label="上级部门" required>
          <Select
            v-model:value="formState.parentId"
            :options="parentOptions"
            show-search
            option-filter-prop="label"
          />
        </Form.Item>
        <Form.Item v-if="editing" label="部门负责人">
          <Select
            v-model:value="formState.leaderId"
            allow-clear
            class="w-full"
            option-filter-prop="label"
            :options="leaderOptions"
            placeholder="选择本部门负责人"
            show-search
          />
          <div class="mt-1 text-xs text-gray-500">
            只列出本部门有有效管理账号的在职或试用员工。更换时自动交接待初审申请，清空后向上级部门查找。
          </div>
        </Form.Item>
        <Form.Item label="排序">
          <InputNumber v-model:value="formState.sortOrder" class="w-full" />
        </Form.Item>
        <Form.Item label="状态">
          <Select v-model:value="formState.status">
            <Select.Option :value="1">启用</Select.Option>
            <Select.Option :value="0">禁用</Select.Option>
          </Select>
        </Form.Item>
      </Form>
    </Modal>
  </Page>
</template>
