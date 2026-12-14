<script lang="ts" setup>
import type { Dayjs } from 'dayjs';

import type { PerformanceReviewVO, PerformanceTaskHintVO } from '#/api/hr';

import { computed, onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  DatePicker,
  Form,
  Input,
  message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
} from 'ant-design-vue';
import dayjs from 'dayjs';

import {
  confirmPerformance,
  createPerformance,
  deletePerformance,
  fetchAllEmployees,
  getPerformanceReviews,
  getPerformanceTaskHint,
  submitPerformance,
  updatePerformance,
} from '#/api/hr';
import { confirmBatchAction, toCheckedIds } from '#/views/hr/batch-action';
import { useHrAccess } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const GRADE_OPTIONS = [
  { label: '优', value: 1 },
  { label: '良', value: 2 },
  { label: '中', value: 3 },
  { label: '合格', value: 4 },
  { label: '差', value: 5 },
];

const STATUS_COLOR: Record<number, string> = {
  0: 'default',
  1: 'processing',
  2: 'success',
};

const PERFORMANCE_STATUS_MAP: Record<number, string> = {
  0: '草稿',
  1: '已提交',
  2: '已确认',
};

const { canFeat } = useHrAccess();
const canManage = computed(() => canFeat('feat.performance.score'));
const canView = computed(() => canFeat('feat.performance.view'));
const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();

const loading = ref(false);
const list = ref<PerformanceReviewVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const employeeOptions = ref<{ label: string; value: number }[]>([]);

const query = reactive({
  employeeId: undefined as number | undefined,
  periodKey: '',
  periodType: undefined as number | undefined,
  status: undefined as number | undefined,
});

const modalOpen = ref(false);
const editingId = ref<null | number>(null);
const hint = ref<null | PerformanceTaskHintVO>(null);
const hintLoading = ref(false);
const form = reactive({
  comment: '',
  employeeId: undefined as number | undefined,
  periodKey: dayjs().format('YYYY-MM'),
  periodType: 1,
  scoreGrade: 2,
});

function currentPeriodKey(periodType = 1) {
  if (periodType === 2) {
    const q = Math.ceil((dayjs().month() + 1) / 3);
    return `${dayjs().format('YYYY')}-Q${q}`;
  }
  return dayjs().format('YYYY-MM');
}

/** 周期展示：2026年9月 / 2026年第3季度（不要显示「月 2026-09」这种半成品） */
function formatPeriodLabel(periodType?: number, periodKey?: string) {
  const key = (periodKey || '').trim();
  if (!key) return '-';
  if (periodType === 2) {
    const m = key.match(/^(\d{4})-Q([1-4])$/i);
    if (m) return `${m[1]}年第${m[2]}季度`;
    return `季度 ${key}`;
  }
  const m = key.match(/^(\d{4})-(\d{2})$/);
  if (m) {
    const month = Number(m[2]);
    if (month >= 1 && month <= 12) return `${m[1]}年${month}月`;
  }
  return `月度 ${key}`;
}

function quarterOptionsForYear(year = dayjs().year()) {
  return [1, 2, 3, 4].map((q) => ({
    label: `${year}年第${q}季度`,
    value: `${year}-Q${q}`,
  }));
}

const monthPickerValue = computed(() =>
  form.periodType === 1 && form.periodKey
    ? dayjs(form.periodKey, 'YYYY-MM')
    : undefined,
);

function onMonthPick(value: Dayjs | null | string) {
  form.periodKey = value ? dayjs(value).format('YYYY-MM') : '';
}

const columns = [
  { dataIndex: 'employeeName', key: 'employeeName', title: '员工', width: 100 },
  { dataIndex: 'empNo', key: 'empNo', title: '工号', width: 90 },
  { dataIndex: 'deptName', key: 'deptName', title: '部门', width: 100 },
  { dataIndex: 'period', key: 'period', title: '周期', width: 140 },
  { dataIndex: 'scoreGradeLabel', key: 'score', title: '评级', width: 70 },
  { dataIndex: 'task', key: 'task', title: '任务表现', width: 140 },
  {
    dataIndex: 'reviewerName',
    key: 'reviewerName',
    title: '评分人',
    width: 90,
  },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  { key: 'action', title: '操作', width: 220 },
];

async function loadEmployees() {
  if (!canManage.value) return;
  const emps = await fetchAllEmployees();
  employeeOptions.value = emps
    .filter((e) => e.status !== 3)
    .map((e) => ({ label: `${e.name}（${e.empNo}）`, value: e.id }));
}

async function loadList() {
  loading.value = true;
  try {
    const res = await getPerformanceReviews({
      pageNum: pagination.current,
      pageSize: pagination.pageSize,
      employeeId: query.employeeId,
      periodType: query.periodType,
      periodKey: query.periodKey || undefined,
      status: query.status,
    });
    list.value = res.records || [];
    pagination.total = Number(res.total || 0);
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.employeeId = undefined;
  form.periodType = 1;
  form.periodKey = currentPeriodKey(1);
  form.scoreGrade = 2;
  form.comment = '';
  hint.value = null;
  modalOpen.value = true;
}

function openEdit(row: PerformanceReviewVO) {
  if (row.status === 2) {
    message.warning('已确认考核不可修改');
    return;
  }
  editingId.value = row.id;
  form.employeeId = row.employeeId;
  form.periodType = row.periodType;
  form.periodKey = row.periodKey;
  form.scoreGrade = row.scoreGrade ?? 2;
  form.comment = row.comment || '';
  hint.value = {
    employeeId: row.employeeId,
    periodType: row.periodType,
    periodKey: row.periodKey,
    taskDoneCount: row.taskDoneCount,
    taskTotalCount: row.taskTotalCount,
    taskAvgGrade: row.taskAvgGrade,
  };
  modalOpen.value = true;
}

async function loadHint() {
  if (!form.employeeId || !form.periodKey) {
    message.warning('请先选择员工与周期');
    return;
  }
  hintLoading.value = true;
  try {
    hint.value = await getPerformanceTaskHint({
      employeeId: form.employeeId,
      periodType: form.periodType,
      periodKey: form.periodKey.trim(),
    });
  } finally {
    hintLoading.value = false;
  }
}

async function save(submit: boolean) {
  if (!form.employeeId) {
    message.warning('请选择员工');
    return;
  }
  if (!form.periodKey.trim()) {
    message.warning('请填写周期');
    return;
  }
  const payload = {
    employeeId: form.employeeId,
    periodType: form.periodType,
    periodKey: form.periodKey.trim(),
    scoreGrade: form.scoreGrade,
    comment: form.comment || undefined,
    submit,
  };
  await (editingId.value !== null && editingId.value !== undefined
    ? updatePerformance(editingId.value, payload)
    : createPerformance(payload));
  message.success(submit ? '已提交' : '已保存草稿');
  modalOpen.value = false;
  await loadList();
}

async function onSubmit(id: number) {
  await submitPerformance(id);
  message.success('已提交');
  await loadList();
}

async function onConfirm(id: number) {
  await confirmPerformance(id);
  message.success('已确认归档');
  await loadList();
}

async function onDelete(id: number) {
  await deletePerformance(id);
  message.success('已删除');
  await loadList();
}

function batchDelete() {
  confirmBatchAction({
    title: '批量删除绩效',
    content: `确认删除选中的 ${checkedCount.value} 条绩效记录？`,
    ids: toCheckedIds(checkedKeys.value),
    run: (id) => deletePerformance(id),
    onDone: async () => {
      clearChecked();
      await loadList();
    },
  });
}

onMounted(async () => {
  if (!canView.value) return;
  await loadEmployees();
  await loadList();
});
</script>

<template>
  <Page
    title="绩效考核"
    description="月/季考核单，经理五级评分，确认后进入员工档案"
  >
    <div class="hr-toolbar">
      <Select
        v-if="canManage"
        v-model:value="query.employeeId"
        :options="employeeOptions"
        :popup-match-select-width="false"
        allow-clear
        class="w-52"
        option-filter-prop="label"
        placeholder="员工"
        popup-class-name="hr-filter-select-dropdown"
        show-search
      />
      <Select
        v-model:value="query.periodType"
        :options="[
          { label: '月度', value: 1 },
          { label: '季度', value: 2 },
        ]"
        :popup-match-select-width="false"
        allow-clear
        class="w-28"
        placeholder="周期类型"
        popup-class-name="hr-filter-select-dropdown"
      />
      <Input
        v-model:value="query.periodKey"
        allow-clear
        class="hr-w-period"
        placeholder="周期：2026-09 或 2026-Q3"
      />
      <Select
        v-model:value="query.status"
        :options="[
          { label: '草稿', value: 0 },
          { label: '已提交', value: 1 },
          { label: '已确认', value: 2 },
        ]"
        :popup-match-select-width="false"
        allow-clear
        class="w-28"
        placeholder="状态"
        popup-class-name="hr-filter-select-dropdown"
      />
      <Button
        type="primary"
        @click="
          () => {
            pagination.current = 1;
            loadList();
          }
        "
      >
        查询
      </Button>
      <Button v-if="canManage" type="primary" @click="openCreate">
        新建考核
      </Button>
      <Button
        v-if="canManage"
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
      :data-source="list"
      :loading="loading"
      :row-selection="rowSelection"
      row-key="id"
      :pagination="
        hrTablePagination(pagination, {
          onChange: (page: number, pageSize: number) => {
            pagination.current = page;
            pagination.pageSize = pageSize;
            loadList();
          },
        })
      "
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'period'">
          {{ formatPeriodLabel(record.periodType, record.periodKey) }}
        </template>
        <template v-else-if="column.key === 'task'">
          <span class="text-xs text-gray-600">
            完成 {{ record.taskDoneCount ?? 0 }}/{{
              record.taskTotalCount ?? 0
            }}
            <template v-if="record.taskAvgGrade != null">
              · 均分 {{ record.taskAvgGrade }}
            </template>
          </span>
        </template>
        <template v-else-if="column.key === 'status'">
          <Tag :color="STATUS_COLOR[record.status ?? 0]">
            {{
              record.statusLabel ||
              PERFORMANCE_STATUS_MAP[record.status ?? 0] ||
              record.status
            }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'action'">
          <Space>
            <Button
              v-if="canManage && record.status !== 2"
              type="link"
              size="small"
              @click="openEdit(record as any)"
            >
              编辑
            </Button>
            <Button
              v-if="canManage && record.status === 0"
              type="link"
              size="small"
              @click="onSubmit(record.id)"
            >
              提交
            </Button>
            <Button
              v-if="canManage && record.status === 1"
              type="link"
              size="small"
              @click="onConfirm(record.id)"
            >
              确认
            </Button>
            <Popconfirm
              v-if="canManage && record.status !== 2"
              title="确认删除？"
              @confirm="onDelete(record.id)"
            >
              <Button type="link" size="small" danger>删除</Button>
            </Popconfirm>
          </Space>
        </template>
      </template>
    </Table>

    <Modal
      v-model:open="modalOpen"
      :title="editingId ? '编辑考核' : '新建考核'"
      :footer="null"
      centered
      width="480px"
      destroy-on-close
    >
      <Form layout="vertical" class="mx-auto mt-2 max-w-md">
        <Form.Item label="员工" required>
          <Select
            v-model:value="form.employeeId"
            :disabled="!!editingId"
            show-search
            option-filter-prop="label"
            :options="employeeOptions"
            class="w-full"
            placeholder="选择被考核人"
          />
        </Form.Item>
        <Form.Item label="周期类型" required>
          <Select
            v-model:value="form.periodType"
            :disabled="!!editingId"
            :options="[
              { label: '月度', value: 1 },
              { label: '季度', value: 2 },
            ]"
            @change="
              () => {
                form.periodKey = currentPeriodKey(form.periodType);
              }
            "
          />
        </Form.Item>
        <Form.Item label="考核周期" required>
          <DatePicker
            v-if="form.periodType === 1"
            :value="monthPickerValue"
            :disabled="!!editingId"
            class="w-full"
            format="YYYY年M月"
            picker="month"
            placeholder="选择月份"
            @change="onMonthPick"
          />
          <Select
            v-else
            v-model:value="form.periodKey"
            :disabled="!!editingId"
            :options="quarterOptionsForYear()"
            class="w-full"
            placeholder="选择季度"
          />
        </Form.Item>
        <Form.Item label="任务表现参考">
          <Space>
            <Button size="small" :loading="hintLoading" @click="loadHint">
              拉取周期任务数据
            </Button>
            <span v-if="hint" class="text-sm text-gray-600">
              完成 {{ hint.taskDoneCount ?? 0 }}/{{ hint.taskTotalCount ?? 0 }}
              <template v-if="hint.taskAvgGrade != null">
                · 任务评分均分 {{ hint.taskAvgGrade }}
              </template>
              <template v-else> · 暂无任务评分</template>
            </span>
          </Space>
        </Form.Item>
        <Form.Item label="五级评分" required>
          <Select
            v-model:value="form.scoreGrade"
            :options="GRADE_OPTIONS"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="评语">
          <Input.TextArea v-model:value="form.comment" :rows="3" />
        </Form.Item>
        <Space>
          <Button @click="save(false)">存草稿</Button>
          <Button type="primary" @click="save(true)">提交</Button>
        </Space>
      </Form>
    </Modal>
  </Page>
</template>
