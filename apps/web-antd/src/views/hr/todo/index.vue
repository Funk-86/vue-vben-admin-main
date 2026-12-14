<script lang="ts" setup>
import type { WfFlowDetailVO, WfTodoVO } from '#/api/hr/workflow';

import { computed, onMounted, reactive, ref, watch } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  Drawer,
  Select,
  Space,
  Table,
  Tag,
  Timeline,
  message,
} from 'ant-design-vue';

import {
  getWorkflowFlow,
  getWorkflowTodos,
  workflowAction,
} from '#/api/hr/workflow';
import { confirmBatchAction, toCheckedIds } from '#/views/hr/batch-action';
import { hrTablePagination } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const loading = ref(false);
const list = ref<WfTodoVO[]>([]);
const total = ref(0);
const query = reactive({
  scope: 'pending',
  bizType: undefined as string | undefined,
  pageNum: 1,
  pageSize: 10,
});

const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();
const pendingSelection = computed(() =>
  query.scope === 'pending' ? rowSelection.value : undefined,
);
const rowCache = new Map<number, WfTodoVO>();

watch([list, checkedKeys], () => {
  const selected = new Set(toCheckedIds(checkedKeys.value));
  for (const row of list.value) {
    if (row.taskId != null && selected.has(row.taskId)) {
      rowCache.set(row.taskId, row);
    }
  }
  for (const id of [...rowCache.keys()]) {
    if (!selected.has(id)) {
      rowCache.delete(id);
    }
  }
});

const detailOpen = ref(false);
const detailLoading = ref(false);
const detail = ref<WfFlowDetailVO | null>(null);
const detailRow = ref<WfTodoVO | null>(null);

const BIZ_TYPE_LABEL: Record<string, string> = {
  LEAVE: '请假',
  OVERTIME: '加班',
  MAKEUP: '补卡',
  FIELD: '外勤',
  PERSONNEL: '人事异动',
  CONTRACT_RENEW: '合同续签',
  RETIRE: '退休办理',
};

const NODE_LABEL: Record<string, string> = {
  MANAGER: '直属经理',
  HR: '人事',
};

const STATUS_LABEL: Record<number, string> = {
  0: '待审批',
  1: '已通过',
  2: '已驳回',
  3: '已跳过',
  4: '已取消',
};

const STATUS_COLOR: Record<number, string> = {
  0: 'processing',
  1: 'success',
  2: 'error',
  3: 'default',
  4: 'default',
};

const columns = [
  { title: '类型', dataIndex: 'bizType', width: 120 },
  { title: '标题', dataIndex: 'title' },
  { title: '节点', dataIndex: 'nodeCode', width: 110 },
  { title: '状态', dataIndex: 'status', width: 100 },
  { title: '提交时间', dataIndex: 'createdAt', width: 180 },
  { title: '操作', key: 'action', width: 220 },
];

const scopeOptions = [
  { label: '待我审', value: 'pending' },
  { label: '我已审', value: 'done' },
  { label: '相关节点', value: 'mine' },
];

const bizTypeOptions = Object.entries(BIZ_TYPE_LABEL).map(([value, label]) => ({
  label,
  value,
}));

function bizTypeLabel(code?: string) {
  if (!code) return '-';
  return BIZ_TYPE_LABEL[code] ?? code;
}

function nodeLabel(code?: string) {
  if (!code) return '-';
  return NODE_LABEL[code] ?? code;
}

function statusLabel(status?: number) {
  if (status === null || status === undefined) return '-';
  return STATUS_LABEL[status] ?? String(status);
}

function formatTime(v?: string) {
  if (!v) return '-';
  return v.replace('T', ' ').slice(0, 19);
}

async function load() {
  loading.value = true;
  try {
    const res = await getWorkflowTodos(query);
    list.value = res.records || [];
    total.value = Number(res.total || 0);
  } finally {
    loading.value = false;
  }
}

function selectedPendingRows() {
  const rows: WfTodoVO[] = [];
  for (const id of toCheckedIds(checkedKeys.value)) {
    const row = rowCache.get(id);
    if (row && row.status === 0 && row.taskId != null) {
      rows.push(row);
    }
  }
  return rows;
}

function batchAct(approved: boolean) {
  const rows = selectedPendingRows();
  if (rows.length === 0) {
    message.warning('请勾选待审批单据');
    return;
  }
  const taskIds = rows.map((r) => r.taskId);
  const byTaskId = new Map(rows.map((r) => [r.taskId, r]));
  confirmBatchAction({
    title: approved ? '批量通过' : '批量驳回',
    content: approved
      ? `确认通过选中的 ${rows.length} 条待办？`
      : `确认驳回选中的 ${rows.length} 条待办？`,
    ids: taskIds,
    run: (taskId) => {
      const row = byTaskId.get(taskId);
      if (!row) {
        return Promise.reject(new Error('任务不存在'));
      }
      return workflowAction(row.bizType, row.bizId, { approved });
    },
    onDone: async () => {
      clearChecked();
      await load();
    },
  });
}

async function act(row: WfTodoVO, approved: boolean) {
  await workflowAction(row.bizType, row.bizId, { approved });
  message.success(approved ? '已通过' : '已驳回');
  await load();
  if (detailOpen.value && detailRow.value?.bizId === row.bizId) {
    await openDetail(row);
  }
}

async function openDetail(row: WfTodoVO) {
  detailRow.value = row;
  detailOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await getWorkflowFlow(row.bizType, row.bizId);
  } finally {
    detailLoading.value = false;
  }
}

async function actFromDetail(approved: boolean) {
  if (!detailRow.value) return;
  await act(detailRow.value, approved);
}

onMounted(load);
</script>

<template>
  <Page
    description="请假 / 考勤 / 人事 / 合同 / 退休的统一审批入口"
    title="审批待办"
  >
    <div class="hr-toolbar">
      <Select
        v-model:value="query.scope"
        :options="scopeOptions"
        class="w-28"
        @change="
          () => {
            query.pageNum = 1;
            clearChecked();
            load();
          }
        "
      />
      <Select
        v-model:value="query.bizType"
        allow-clear
        :options="bizTypeOptions"
        class="w-32"
        placeholder="业务类型"
        @change="
          () => {
            query.pageNum = 1;
            clearChecked();
            load();
          }
        "
      />
      <Button type="primary" @click="load">查询</Button>
      <template v-if="query.scope === 'pending'">
        <Button
          type="primary"
          :disabled="checkedCount === 0"
          @click="batchAct(true)"
        >
          批量通过
        </Button>
        <Button danger :disabled="checkedCount === 0" @click="batchAct(false)">
          批量驳回
        </Button>
        <Tag v-if="checkedCount > 0" color="blue">已选 {{ checkedCount }}</Tag>
      </template>
    </div>
    <Table
      :columns="columns"
      :data-source="list"
      :loading="loading"
      :pagination="
        hrTablePagination(
          {
            current: query.pageNum,
            pageSize: query.pageSize,
            total: total,
          },
          {
            onChange: (p: number, ps: number) => {
              query.pageNum = p;
              query.pageSize = ps;
              load();
            },
          },
        )
      "
      :row-selection="pendingSelection"
      row-key="taskId"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.dataIndex === 'bizType'">
          {{ bizTypeLabel(record.bizType) }}
        </template>
        <template v-else-if="column.dataIndex === 'nodeCode'">
          {{ nodeLabel(record.nodeCode) }}
        </template>
        <template v-else-if="column.dataIndex === 'status'">
          <Tag :color="STATUS_COLOR[record.status] || 'default'">
            {{ statusLabel(record.status) }}
          </Tag>
        </template>
        <template v-else-if="column.dataIndex === 'createdAt'">
          {{ formatTime(record.createdAt) }}
        </template>
        <template v-else-if="column.key === 'action'">
          <div class="flex flex-wrap items-center gap-1">
            <Button
              size="small"
              type="link"
              @click="openDetail(record as WfTodoVO)"
            >
              详情
            </Button>
            <Button
              v-if="query.scope === 'pending'"
              size="small"
              type="link"
              @click="act(record as WfTodoVO, true)"
            >
              通过
            </Button>
            <Button
              v-if="query.scope === 'pending'"
              danger
              size="small"
              type="link"
              @click="act(record as WfTodoVO, false)"
            >
              驳回
            </Button>
          </div>
        </template>
      </template>
    </Table>

    <Drawer
      v-model:open="detailOpen"
      title="审批流详情"
      width="520"
      destroy-on-close
    >
      <div v-if="detailLoading" class="text-gray-400">加载中…</div>
      <template v-else-if="detail">
        <h3 class="mb-2 text-lg font-medium">{{ detail.title }}</h3>
        <p class="mb-1 text-sm text-gray-600">
          类型：{{ bizTypeLabel(detail.bizType) }}
        </p>
        <p class="mb-1 text-sm text-gray-600">
          申请人：{{ detail.applicantName || '-' }}
        </p>
        <p class="mb-1 text-sm text-gray-600">
          提交时间：{{ formatTime(detail.createdAt) }}
        </p>
        <p v-if="detail.summary" class="mb-3 text-sm text-gray-700">
          {{ detail.summary }}
        </p>
        <div class="mb-4 rounded bg-gray-50 p-3 text-sm">
          <div class="mb-1 font-medium">申请原因</div>
          <div class="whitespace-pre-wrap text-gray-700">
            {{ detail.reason || '未填写' }}
          </div>
        </div>

        <h4 class="mb-3 font-medium">审批进度</h4>
        <Timeline class="mb-2">
          <Timeline.Item
            v-for="node in detail.nodes"
            :key="`log-${node.taskId}`"
            :color="
              node.status === 1 || node.status === 3
                ? 'green'
                : node.status === 2
                  ? 'red'
                  : node.stepStatus === 'process'
                    ? 'blue'
                    : 'gray'
            "
          >
            <div class="flex flex-wrap items-center gap-2">
              <strong>{{ node.nodeLabel }}</strong>
              <Tag
                :color="STATUS_COLOR[node.status] || 'default'"
                class="m-0"
              >
                {{ node.statusLabel }}
              </Tag>
              <Tag
                v-if="node.stepStatus === 'process'"
                color="processing"
                class="m-0"
              >
                当前节点
              </Tag>
            </div>
            <div class="mt-1 text-sm text-gray-500">
              {{
                node.actionEmpName
                  ? `处理人：${node.actionEmpName}`
                  : node.status === 0
                    ? `待处理：${node.assigneeHint || '-'}`
                    : `处理人：-`
              }}
            </div>
            <div v-if="node.remark" class="text-sm text-gray-500">
              备注：{{ node.remark }}
            </div>
            <div class="text-xs text-gray-400">
              {{
                formatTime(node.actedAt) !== '-'
                  ? formatTime(node.actedAt)
                  : `创建于 ${formatTime(node.createdAt)}`
              }}
            </div>
          </Timeline.Item>
        </Timeline>

        <Space
          v-if="query.scope === 'pending' && detail.actionableByMe && detailRow"
          class="mt-4"
        >
          <Button type="primary" @click="actFromDetail(true)">通过</Button>
          <Button danger @click="actFromDetail(false)">驳回</Button>
        </Space>
      </template>
    </Drawer>
  </Page>
</template>
