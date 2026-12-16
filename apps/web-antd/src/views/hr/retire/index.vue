<script lang="ts" setup>
import type { Dayjs } from 'dayjs';

import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { Page } from '@vben/common-ui';

import {
  Button,
  DatePicker,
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
import dayjs from 'dayjs';

import { fetchAllEmployees } from '#/api/hr';
import {
  cancelRetire,
  createRetire,
  deletePensionGrade,
  effectRetire,
  generatePensionPayments,
  listPensionGrades,
  listPensionPayments,
  listRetireRecords,
  markPensionPaymentPaid,
  resumeRetirePay,
  savePensionGrade,
  stopRetirePay,
} from '#/api/hr/retire';
import {
  mapLabel,
  PAYMENT_STATUS_COLOR,
  PAYMENT_STATUS_MAP,
  RETIRE_STATUS_COLOR,
  RETIRE_STATUS_MAP,
  statusTagColor,
} from '#/views/hr/constants';
import {
  hasAnyRole,
  ROLE_HR_COMP,
  ROLE_HR_ER,
  useHrAccess,
} from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import {
  useRefreshOnReturn,
  workflowChanged,
} from '#/views/hr/todo/workflow-state';
import WorkflowDrawer from '#/views/hr/todo/WorkflowDrawer.vue';

import '#/views/hr/hr-common.css';

const router = useRouter();
const { userRoles } = useHrAccess();
const canEr = computed(() => hasAnyRole(userRoles.value, ROLE_HR_ER));
const canComp = computed(() => hasAnyRole(userRoles.value, ROLE_HR_COMP));

const drawer = ref<InstanceType<typeof WorkflowDrawer>>();
const records = ref<any[]>([]);
const grades = ref<any[]>([]);
const payments = ref<any[]>([]);
const recordPag = reactive({ current: 1, pageSize: 10, total: 0 });
const gradePag = reactive({ current: 1, pageSize: 10, total: 0 });
const paymentPag = reactive({ current: 1, pageSize: 10, total: 0 });
const open = ref(false);
const gradeOpen = ref(false);
const employeeOptions = ref<{ label: string; value: number }[]>([]);
const form = reactive({
  employeeId: undefined as number | undefined,
  reason: '',
  retireDate: undefined as Dayjs | undefined,
});
const gradeForm = reactive({
  id: undefined as number | undefined,
  minYears: 0,
  maxYears: 10,
  monthlyAmount: 1500 as number,
});

const recordColumns = [
  { dataIndex: 'employeeId', key: 'employeeId', title: '员工', width: '22%' },
  { dataIndex: 'retireDate', title: '退休日', width: '14%' },
  { dataIndex: 'seniorityYearsAtRetire', title: '工龄', width: '10%' },
  { dataIndex: 'monthlyPensionAmount', title: '月退休金', width: '14%' },
  { dataIndex: 'status', title: '状态', width: '14%' },
  { key: 'a', title: '操作', width: '26%' },
];

const gradeColumns = computed(() => {
  const cols: any[] = [
    { dataIndex: 'minYears', title: '工龄下限' },
    { dataIndex: 'maxYears', title: '上限' },
    { dataIndex: 'monthlyAmount', title: '月金额' },
  ];
  if (canComp.value) cols.push({ key: 'g', title: '操作', width: 140 });
  return cols;
});

const paymentColumns = computed(() => {
  const cols: any[] = [
    { dataIndex: 'employeeId', key: 'employeeId', title: '员工' },
    { dataIndex: 'payMonth', title: '月份' },
    { dataIndex: 'amount', title: '金额' },
    { dataIndex: 'status', title: '状态' },
  ];
  if (canComp.value) cols.push({ key: 'p', title: '操作', width: 120 });
  return cols;
});

function employeeLabel(id?: number) {
  if (id === undefined || id === null) return '-';
  return employeeOptions.value.find((o) => o.value === id)?.label ?? String(id);
}

function unwrapResultData(raw: unknown): unknown {
  if (
    raw &&
    typeof raw === 'object' &&
    'data' in (raw as Record<string, unknown>) &&
    ('code' in (raw as Record<string, unknown>) ||
      'msg' in (raw as Record<string, unknown>))
  ) {
    return (raw as { data: unknown }).data;
  }
  return raw;
}

function asCount(raw: unknown): number {
  const data = unwrapResultData(raw);
  if (typeof data === 'number' && Number.isFinite(data)) return data;
  if (
    typeof data === 'string' &&
    data.trim() &&
    Number.isFinite(Number(data))
  ) {
    return Number(data);
  }
  if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    for (const key of ['count', 'generated', 'n', 'total', 'size']) {
      const v = o[key];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) {
        return Number(v);
      }
    }
  }
  return 0;
}

async function loadEmployees() {
  const emps = await fetchAllEmployees();
  employeeOptions.value = emps.map((e) => ({
    label: `${e.name}(${e.empNo})`,
    value: e.id,
  }));
}

async function load() {
  records.value = (await listRetireRecords()) as any[];
  grades.value = (await listPensionGrades()) as any[];
  payments.value = (await listPensionPayments()) as any[];
  recordPag.total = records.value.length;
  recordPag.current = 1;
  gradePag.total = grades.value.length;
  gradePag.current = 1;
  paymentPag.total = payments.value.length;
  paymentPag.current = 1;
}

async function submit() {
  if (!form.employeeId || !form.retireDate) {
    message.warning(form.employeeId ? '请选择退休日' : '请选择员工');
    return;
  }
  await createRetire({
    employeeId: form.employeeId,
    reason: form.reason,
    retireDate: form.retireDate.format('YYYY-MM-DD'),
  });
  workflowChanged();
  message.success('已提交退休审批');
  open.value = false;
  await load();
}

async function genPay() {
  const m = dayjs().format('YYYY-MM');
  const n = asCount(await generatePensionPayments(m));
  message.success(
    n > 0 ? `已生成 ${n} 条发放单` : '本月无可发放记录（需退休单已生效）',
  );
  await load();
}

async function doEffect(id: number) {
  await effectRetire(id);
  workflowChanged();
  message.success('已生效');
  await load();
}

async function doCancel(id: number) {
  await cancelRetire(id);
  workflowChanged();
  message.success('已撤销');
  await load();
}

async function doStopPay(id: number) {
  await stopRetirePay(id);
  message.success('已停发养老金');
  await load();
}

async function doResumePay(id: number) {
  await resumeRetirePay(id);
  message.success('已恢复发放');
  await load();
}

function goTodo() {
  router.push('/hr/todo');
}

function openGrade(row?: any) {
  if (row) {
    gradeForm.id = row.id;
    gradeForm.minYears = row.minYears;
    gradeForm.maxYears = row.maxYears;
    gradeForm.monthlyAmount = Number(row.monthlyAmount);
  } else {
    gradeForm.id = undefined;
    gradeForm.minYears = 0;
    gradeForm.maxYears = 10;
    gradeForm.monthlyAmount = 1500;
  }
  gradeOpen.value = true;
}

async function submitGrade() {
  await savePensionGrade({
    id: gradeForm.id,
    minYears: gradeForm.minYears,
    maxYears: gradeForm.maxYears,
    monthlyAmount: gradeForm.monthlyAmount,
    status: 1,
  });
  message.success('档位已保存');
  gradeOpen.value = false;
  await load();
}

async function removeGrade(id: number) {
  await deletePensionGrade(id);
  message.success('已删除');
  await load();
}

async function doMarkPaid(id: number) {
  await markPensionPaymentPaid(id);
  message.success('已确认发放');
  await load();
}

useRefreshOnReturn(load);
onMounted(async () => {
  await loadEmployees();
  await load();
});
</script>

<template>
  <Page description="退休办理与退休金档位 / 发放台账" title="退休管理">
    <div class="mb-3 text-sm text-gray-500">
      员工关系专员负责发起和办理退休，薪酬专员维护退休金档位和发放台账。点击审批详情可查看当前经办人。
    </div>
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <Button v-if="canEr" type="primary" @click="open = true">发起退休</Button>
      <Button v-if="canComp" type="primary" @click="genPay">
        生成本月退休金
      </Button>
      <Button v-if="canEr || canComp" @click="goTodo">审批待办</Button>
    </div>

    <WorkflowDrawer ref="drawer" @changed="load" />
    <h3 class="mb-3 text-base font-medium">退休单</h3>
    <Table
      class="mb-8"
      :columns="recordColumns"
      :data-source="records"
      :pagination="
        hrTablePagination(recordPag, {
          onChange: (page: number, pageSize: number) => {
            recordPag.current = page;
            recordPag.pageSize = pageSize;
          },
        })
      "
      row-key="id"
      table-layout="fixed"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'employeeId'">
          {{ employeeLabel(record.employeeId) }}
        </template>
        <template v-else-if="column.dataIndex === 'status'">
          <Tag v-if="record.workflow?.effectNote" color="red">生效失败</Tag>
          <Tag
            v-else
            :color="statusTagColor(RETIRE_STATUS_COLOR, record.status)"
          >
            {{ mapLabel(RETIRE_STATUS_MAP, record.status) }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'a'">
          <Space wrap>
            <Button
              size="small"
              type="link"
              @click="drawer?.open('RETIRE', record.id)"
            >
              审批详情
            </Button>
            <Popconfirm
              v-if="record.workflow?.effectiveByMe"
              title="确认立即办理退休并停用该员工账号？"
              @confirm="doEffect(record.id)"
            >
              <Button size="small" type="link">立即生效</Button>
            </Popconfirm>
            <Popconfirm
              v-if="record.workflow?.cancellableByMe"
              title="确定撤销该退休单？"
              @confirm="doCancel(record.id)"
            >
              <Button danger size="small" type="link">撤销</Button>
            </Popconfirm>
            <Popconfirm
              v-if="canComp && record.status === 4 && !record.stopPay"
              title="确定停发该员工养老金？"
              @confirm="doStopPay(record.id)"
            >
              <Button danger size="small" type="link">停发</Button>
            </Popconfirm>
            <Button
              v-if="canComp && record.status === 4 && record.stopPay"
              size="small"
              type="link"
              @click="doResumePay(record.id)"
            >
              恢复发放
            </Button>
            <span
              v-if="canComp && record.status === 0"
              class="text-xs text-gray-400"
            >
              生效后可发放
            </span>
            <span
              v-else-if="record.status === 4 && !record.stopPay"
              class="text-xs text-gray-400"
            >
              已生效
            </span>
            <span
              v-else-if="record.status === 4 && record.stopPay"
              class="text-xs text-orange-500"
            >
              已停发
            </span>
          </Space>
        </template>
      </template>
    </Table>

    <div class="mb-3 flex items-center justify-between">
      <h3 class="text-base font-medium">退休金档</h3>
      <Button v-if="canComp" size="small" type="primary" @click="openGrade()">
        新增档位
      </Button>
    </div>
    <Table
      class="mb-8"
      :columns="gradeColumns"
      :data-source="grades"
      :pagination="
        hrTablePagination(gradePag, {
          onChange: (page: number, pageSize: number) => {
            gradePag.current = page;
            gradePag.pageSize = pageSize;
          },
        })
      "
      row-key="id"
      size="small"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'g'">
          <Space>
            <Button size="small" type="link" @click="openGrade(record)">
              编辑
            </Button>
            <Popconfirm
              title="确认删除该档位？"
              @confirm="removeGrade(record.id)"
            >
              <Button danger size="small" type="link">删除</Button>
            </Popconfirm>
          </Space>
        </template>
      </template>
    </Table>

    <h3 class="mb-3 text-base font-medium">发放台账</h3>
    <Table
      :columns="paymentColumns"
      :data-source="payments"
      :pagination="
        hrTablePagination(paymentPag, {
          onChange: (page: number, pageSize: number) => {
            paymentPag.current = page;
            paymentPag.pageSize = pageSize;
          },
        })
      "
      row-key="id"
      size="small"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'employeeId'">
          {{ employeeLabel(record.employeeId) }}
        </template>
        <template v-else-if="column.dataIndex === 'status'">
          <Tag :color="statusTagColor(PAYMENT_STATUS_COLOR, record.status)">
            {{ mapLabel(PAYMENT_STATUS_MAP, record.status) }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'p'">
          <Button
            v-if="record.status === 0"
            size="small"
            type="link"
            @click="doMarkPaid(record.id)"
          >
            确认发放
          </Button>
          <span v-else class="text-xs text-gray-400">已发放</span>
        </template>
      </template>
    </Table>

    <Modal v-model:open="open" title="发起退休" @ok="submit">
      <Form layout="vertical">
        <Form.Item label="员工" required>
          <Select
            v-model:value="form.employeeId"
            :options="employeeOptions"
            :popup-match-select-width="false"
            class="w-full"
            option-filter-prop="label"
            placeholder="选择员工"
            popup-class-name="hr-filter-select-dropdown"
            show-search
          />
        </Form.Item>
        <Form.Item label="退休日" required>
          <DatePicker v-model:value="form.retireDate" class="w-full" />
        </Form.Item>
        <Form.Item label="原因">
          <Input v-model:value="form.reason" />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="gradeOpen"
      :title="gradeForm.id ? '编辑退休金档' : '新增退休金档'"
      @ok="submitGrade"
    >
      <Form layout="vertical">
        <Form.Item label="工龄下限（含）" required>
          <InputNumber
            v-model:value="gradeForm.minYears"
            :min="0"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="工龄上限（不含）" required>
          <InputNumber
            v-model:value="gradeForm.maxYears"
            :min="1"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="月金额" required>
          <InputNumber
            v-model:value="gradeForm.monthlyAmount"
            :min="0"
            class="w-full"
          />
        </Form.Item>
      </Form>
    </Modal>
  </Page>
</template>
