<script lang="ts" setup>
import type { WfTodoVO } from '#/api/hr/workflow';

import { computed, onActivated, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { Page } from '@vben/common-ui';

import { Button, Select, Table, Tabs, Tag } from 'ant-design-vue';

import { getWorkflowTodos } from '#/api/hr/workflow';
import { hasAnyRole, ROLE_HR_STAFF, useHrAccess } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import {
  effectLabels,
  formatTime,
  pendingCount,
  refreshPendingCount,
  workflowRevision,
} from './workflow-state';
import WorkflowDecision from './WorkflowDecision.vue';
import WorkflowDrawer from './WorkflowDrawer.vue';

import '#/views/hr/hr-common.css';

const route = useRoute();
const router = useRouter();
const { userRoles } = useHrAccess();
const drawer = ref<InstanceType<typeof WorkflowDrawer>>();
const decision = ref<InstanceType<typeof WorkflowDecision>>();
const loading = ref(false);
const list = ref<WfTodoVO[]>([]);
const total = ref(0);
const query = reactive({
  scope: 'pending',
  bizType: undefined as string | undefined,
  pageNum: 1,
  pageSize: 10,
});
const { checkedKeys, clearChecked, rowSelection } = useHrTableSelection();
const pendingSelection = computed(() =>
  query.scope === 'pending'
    ? {
        ...rowSelection.value,
        getCheckboxProps: (row: WfTodoVO) => ({
          disabled: !row.actionableByMe,
        }),
      }
    : undefined,
);
const cache = reactive(new Map<number, WfTodoVO>());
watch([list, checkedKeys], () => {
  const selected = new Set(checkedKeys.value.map(Number));
  for (const row of list.value) {
    if (row.actionableByMe && selected.has(row.taskId))
      cache.set(row.taskId, row);
    else cache.delete(row.taskId);
  }
  for (const id of cache.keys()) if (!selected.has(id)) cache.delete(id);
});

const labels: Record<string, string> = {
  LEAVE: '请假',
  OVERTIME: '加班',
  MAKEUP: '补卡',
  FIELD: '外勤',
  PERSONNEL: '人事异动',
  CONTRACT_RENEW: '合同续签',
  RETIRE: '退休办理',
};
const options = Object.entries(labels).map(([value, label]) => ({
  label,
  value,
}));
const columns = [
  { title: '申请事项', dataIndex: 'title', width: 180 },
  { title: '涉及员工', dataIndex: 'subjectName', width: 120 },
  { title: '发起人', dataIndex: 'applicantName', width: 120 },
  { title: '审批环节', dataIndex: 'nodeCode', width: 150 },
  { title: '状态', dataIndex: 'status', width: 145 },
  { title: '提交时间', dataIndex: 'createdAt', width: 156 },
  { title: '操作', key: 'action', width: 170, fixed: 'right' as const },
];
function status(row: WfTodoVO) {
  if (row.effectState) return effectLabels[row.effectState];
  if (row.actionableByMe) return '待我审批';
  return ['待审批', '已通过', '已驳回', '已跳过', '已撤销'][row.status];
}

function color(row: WfTodoVO) {
  if (row.effectState === 'FAILED' || row.status === 2) return 'error';
  if (row.effectState === 'CANCELLED' || row.status === 4) return 'default';
  if (row.effectState === 'WAITING') return 'gold';
  if (row.status === 1) return 'success';
  return row.actionableByMe ? 'processing' : 'default';
}

let loadVersion = 0;
async function load() {
  const id = ++loadVersion;
  loading.value = true;
  try {
    const result = await getWorkflowTodos({ ...query });
    if (id !== loadVersion) return;
    total.value = Number(result.total || 0);
    const lastPage = Math.max(1, Math.ceil(total.value / query.pageSize));
    if (query.pageNum > lastPage) {
      query.pageNum = lastPage;
      await load();
      return;
    }
    list.value = result.records || [];
  } finally {
    if (id === loadVersion) loading.value = false;
  }
}

function filter() {
  query.pageNum = 1;
  list.value = [];
  clearChecked();
  void load();
}
function decide(pass: boolean, row?: WfTodoVO) {
  const selected = row ? [row] : [...cache.values()];
  decision.value?.open(
    selected
      .filter((item) => item.actionableByMe)
      .map((item) => ({
        ...item,
        title: [item.subjectName, item.title].filter(Boolean).join(' · '),
      })),
    pass,
  );
}
function openLink() {
  const type = String(route.query.bizType || '');
  const id = Number(route.query.bizId);
  if (
    route.path === '/hr/todo' &&
    Object.hasOwn(labels, type) &&
    Number.isSafeInteger(id) &&
    id > 0
  ) {
    void drawer.value?.open(type, id);
  }
}
function closeLink() {
  if (route.path === '/hr/todo' && route.query.bizId)
    void router.replace({ path: '/hr/todo' });
}
function reload() {
  if (route.path !== '/hr/todo') return;
  clearChecked();
  void load();
}
watch(() => route.fullPath, openLink);
watch(workflowRevision, reload);
watch(pendingCount, () => {
  if (query.scope === 'pending' && !loading.value && route.path === '/hr/todo')
    void load();
});
onMounted(() => {
  openLink();
  void load();
  void refreshPendingCount();
});
onActivated(() => {
  if (!loading.value) reload();
});
</script>

<template>
  <Page
    title="审批中心"
    description="查看当前需要处理的申请，跟踪自己发起或收到抄送的事项。"
  >
    <div class="rounded-xl border bg-card px-5 pb-4">
      <Tabs v-model:active-key="query.scope" @change="filter">
        <Tabs.TabPane key="pending" tab="待我审批" />
        <Tabs.TabPane key="done" tab="我已审批" />
        <Tabs.TabPane key="mine" tab="我发起的" />
        <Tabs.TabPane key="cc" tab="抄送给我" />
        <Tabs.TabPane
          v-if="hasAnyRole(userRoles, ROLE_HR_STAFF)"
          key="all"
          tab="全部审批"
        />
      </Tabs>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <Select
          v-model:value="query.bizType"
          allow-clear
          :options="options"
          class="w-40"
          placeholder="全部业务类型"
          @change="filter"
        />
        <Button
          :loading="loading"
          @click="
            reload();
            refreshPendingCount();
          "
        >
          刷新
        </Button>
        <template v-if="query.scope === 'pending' && cache.size">
          <span class="ml-auto text-sm text-muted-foreground">已选 {{ cache.size }} 条</span>
          <Button type="primary" @click="decide(true)">批量通过</Button>
          <Button danger @click="decide(false)">批量驳回</Button>
          <Button type="link" @click="clearChecked">取消选择</Button>
        </template>
        <span
          v-else-if="query.scope === 'cc'"
          class="text-sm text-muted-foreground"
          >他人为你提交的申请会显示在这里</span>
      </div>
      <Table
        :columns="columns"
        :data-source="list"
        :loading="loading"
        :scroll="{ x: 1090 }"
        :pagination="
          hrTablePagination(
            { current: query.pageNum, pageSize: query.pageSize, total },
            {
              onChange: (page: number, size: number) => {
                query.pageNum = page;
                query.pageSize = size;
                load();
              },
            },
          )
        "
        :row-selection="pendingSelection"
        :locale="{
          emptyText:
            query.scope === 'pending' ? '暂无需要你处理的申请' : '暂无审批记录',
        }"
        row-key="taskId"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.dataIndex === 'title'">
            <button
              class="cursor-pointer text-left font-medium hover:text-primary"
              @click="drawer?.open(record.bizType, record.bizId)"
            >
              {{ record.title }}
            </button>
          </template>
          <template v-else-if="column.dataIndex === 'nodeCode'">
            <div>
              {{ record.nodeCode === 'MANAGER' ? '直属上级初审' : '人事终审' }}
            </div>
            <div class="mt-1 text-xs text-muted-foreground">
              {{ record.assigneeHint }}
            </div>
          </template>
          <template v-else-if="column.dataIndex === 'status'">
            <Tag :color="color(record as WfTodoVO)">
              {{ status(record as WfTodoVO) }}
            </Tag>
          </template>
          <template v-else-if="column.dataIndex === 'createdAt'">
            {{ formatTime(record.createdAt) }}
          </template>
          <template v-else-if="column.key === 'action'">
            <Button
              size="small"
              type="link"
              @click="drawer?.open(record.bizType, record.bizId)"
            >
              详情
            </Button>
            <template v-if="record.actionableByMe && query.scope === 'pending'">
              <Button
                size="small"
                type="link"
                @click="decide(true, record as WfTodoVO)"
              >
                通过
              </Button>
              <Button
                danger
                size="small"
                type="link"
                @click="decide(false, record as WfTodoVO)"
              >
                驳回
              </Button>
            </template>
          </template>
        </template>
      </Table>
    </div>
    <WorkflowDecision ref="decision" />
    <WorkflowDrawer ref="drawer" @close="closeLink" />
  </Page>
</template>
