<script lang="ts" setup>
import type { TablePaginationConfig } from 'ant-design-vue/es/table';

import type { EmployeeVO, SalaryVO } from '#/api/hr';
import type { AttendanceDeductRuleVO } from '#/api/hr/salary';

import { computed, onMounted, reactive, ref, watch } from 'vue';

import { Page } from '@vben/common-ui';
import { useUserStore } from '@vben/stores';

import {
  Alert,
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
  Switch,
  Table,
  Tabs,
  Tag,
  Tooltip,
} from 'ant-design-vue';
import dayjs from 'dayjs';

import {
  approveSalaryRecalculate,
  createSalary,
  deleteSalary,
  fetchAllEmployees,
  generateSalaryBatch,
  getDeductRules,
  getRewardSwitch,
  getSalaryList,
  getStatutoryRules,
  paySalary,
  previewSalary,
  rejectSalaryRecalculate,
  requestSalaryRecalculate,
  setRewardSwitch,
  updateDeductRule,
  updateStatutoryRate,
} from '#/api/hr';
import { confirmBatchAction, toCheckedIds } from '#/views/hr/batch-action';
import {
  SALARY_STATUS_COLOR,
  SALARY_STATUS_MAP,
  statusTagColor,
} from '#/views/hr/constants';
import { hasAnyRole, HR_ROLE, useHrAccess } from '#/views/hr/roles';
import { hrTablePagination, onTablePageChange } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const userStore = useUserStore();
const { canFeat } = useHrAccess();
const canManageSalary = computed(() => canFeat('feat.salary.manage'));
const canPayrollManager = computed(() =>
  hasAnyRole(userStore.userInfo?.roles, [
    HR_ROLE.SUPER_ADMIN,
    HR_ROLE.HR_ADMIN,
  ]),
);
const {
  checkedCount,
  checkedKeys,
  clearChecked,
  rowSelection: selection,
} = useHrTableSelection();

function canChangeSalary(record: Partial<SalaryVO>) {
  return record.status === 0 && record.adjustPending !== 1;
}

const rowSelection = computed(() => ({
  ...selection.value,
  getCheckboxProps: (row: Partial<SalaryVO>) => ({
    disabled: !canChangeSalary(row),
  }),
}));

const loading = ref(false);
const list = ref<SalaryVO[]>([]);
const employees = ref<EmployeeVO[]>([]);
const modalOpen = ref(false);
const editing = ref<null | SalaryVO>(null);
const previewTip = ref('');
const deductDetail = ref('');
const previewLoading = ref(false);
const previewValid = ref(false);
let previewSequence = 0;
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const activeTab = ref('list');
const deductRules = ref<AttendanceDeductRuleVO[]>([]);
const loadingRules = ref(false);
const adjustOpen = ref(false);
const adjustMode = ref<'reject' | 'request'>('request');
const adjustReason = ref('');
const adjustTarget = ref<null | SalaryVO>(null);
const rewardMonth = ref(dayjs());
const rewardEnabled = ref(true);
const statutoryRules = ref<
  {
    enabled: number;
    id: number;
    rate: number;
    ruleCode: string;
    ruleName: string;
  }[]
>([]);

const showPayReminder = computed(() => {
  if (!canManageSalary.value) return false;
  return dayjs().date() === 5;
});

const lastSalaryMonth = computed(() =>
  dayjs().subtract(1, 'month').format('YYYY-MM'),
);

const formState = reactive({
  baseSalary: 0,
  bonus: 0,
  deduction: 0,
  employeeId: undefined as number | undefined,
  positionId: undefined as number | undefined,
  remark: '',
  salaryMonth: undefined as dayjs.Dayjs | undefined,
  seniorityPay: 0,
  seniorityYears: undefined as number | undefined,
  taskBonus: 0,
});

const employeeOptions = ref<{ label: string; value: number }[]>([]);

const actualPreview = ref('');

const columns = [
  { dataIndex: 'salaryMonth', key: 'salaryMonth', title: '月份', width: 100 },
  { dataIndex: 'empNo', key: 'empNo', title: '工号', width: 100 },
  { dataIndex: 'employeeName', key: 'employeeName', title: '姓名', width: 100 },
  { dataIndex: 'positionName', key: 'positionName', title: '岗位', width: 110 },
  { dataIndex: 'baseSalary', key: 'baseSalary', title: '基本工资', width: 100 },
  {
    dataIndex: 'seniorityPay',
    key: 'seniorityPay',
    title: '工龄津贴',
    width: 100,
  },
  { dataIndex: 'taskBonus', key: 'taskBonus', title: '任务奖金', width: 100 },
  { dataIndex: 'bonus', key: 'bonus', title: '最终奖金', width: 100 },
  { dataIndex: 'deduction', key: 'deduction', title: '扣款', width: 90 },
  { dataIndex: 'actualSalary', key: 'actualSalary', title: '实发', width: 110 },
  { dataIndex: 'versionNo', key: 'versionNo', title: '版本', width: 70 },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  { dataIndex: 'payDate', key: 'payDate', title: '发放日', width: 110 },
  { key: 'action', title: '操作', width: 200 },
];

async function loadEmployees() {
  employees.value = await fetchAllEmployees();
  employeeOptions.value = employees.value.map((e) => ({
    label: `${e.name}（${e.empNo}）`,
    value: e.id,
  }));
}

async function loadData(page?: { current: number; pageSize: number }) {
  loading.value = true;
  try {
    const params = {
      pageNum: page?.current ?? pagination.current,
      pageSize: page?.pageSize ?? pagination.pageSize,
    };
    const result = await getSalaryList(params);
    list.value = result.records;
    const unavailable = new Set(
      result.records
        .filter((row) => !canChangeSalary(row))
        .map((row) => row.id),
    );
    checkedKeys.value = checkedKeys.value.filter(
      (id) => !unavailable.has(Number(id)),
    );
    pagination.total = result.total;
    pagination.current = result.pageNum;
    pagination.pageSize = result.pageSize;
  } finally {
    loading.value = false;
  }
}

function handleTableChange(pag: TablePaginationConfig) {
  onTablePageChange(pag, pagination, () =>
    loadData({ current: pagination.current, pageSize: pagination.pageSize }),
  );
}

function openCreate() {
  editing.value = null;
  previewValid.value = false;
  previewTip.value = '';
  deductDetail.value = '';
  Object.assign(formState, {
    baseSalary: 0,
    bonus: 0,
    deduction: 0,
    employeeId: undefined,
    positionId: undefined,
    remark: '',
    salaryMonth: dayjs(),
    taskBonus: 0,
  });
  modalOpen.value = true;
}

function openAdjust(record: SalaryVO, mode: 'reject' | 'request') {
  adjustTarget.value = record;
  adjustMode.value = mode;
  adjustReason.value = '';
  adjustOpen.value = true;
}

async function submitAdjust() {
  if (!adjustTarget.value) return;
  if (!adjustReason.value.trim()) {
    message.warning('请填写原因');
    return;
  }
  const reason = adjustReason.value.trim();
  if (adjustMode.value === 'request') {
    await requestSalaryRecalculate(adjustTarget.value.id, reason);
    message.success('已提交重算申请');
  } else {
    await rejectSalaryRecalculate(adjustTarget.value.id, reason);
    message.success('已驳回重算');
  }
  adjustOpen.value = false;
  await loadData();
}

async function approveAdjust(record: SalaryVO) {
  await approveSalaryRecalculate(record.id);
  message.success('已重算并保留旧版本');
  await loadData();
}

async function applyPreview() {
  const sequence = ++previewSequence;
  actualPreview.value = '';
  previewValid.value = false;
  previewTip.value = '';
  deductDetail.value = '';
  Object.assign(formState, {
    baseSalary: 0,
    bonus: 0,
    deduction: 0,
    positionId: undefined,
    seniorityPay: 0,
    seniorityYears: undefined,
    taskBonus: 0,
  });
  previewLoading.value = false;
  if (
    !modalOpen.value ||
    editing.value ||
    !formState.employeeId ||
    !formState.salaryMonth
  ) {
    return;
  }
  previewLoading.value = true;
  try {
    const preview = await previewSalary({
      employeeId: formState.employeeId,
      salaryMonth: formState.salaryMonth.format('YYYY-MM'),
    });
    if (sequence !== previewSequence) return;
    actualPreview.value = Number(preview.actualSalary).toFixed(2);
    previewValid.value = true;
    formState.baseSalary = Number(preview.baseSalary ?? 0);
    formState.seniorityPay = Number(preview.seniorityPay ?? 0);
    formState.seniorityYears = preview.seniorityYears;
    formState.taskBonus = Number(preview.taskBonus ?? 0);
    formState.bonus = Number(preview.bonus ?? preview.taskBonus ?? 0);
    formState.deduction = Number(preview.deduction ?? 0);
    formState.positionId = preview.positionId;
    previewTip.value = preview.tip || '';
    deductDetail.value = preview.traceDetail || preview.deductDetail || '';
    if (preview.tip) {
      message.warning(preview.tip);
    }
  } catch {
    if (sequence === previewSequence) {
      previewTip.value = '预核算失败，请核对员工在职日期和薪资月份。';
    }
  } finally {
    if (sequence === previewSequence) previewLoading.value = false;
  }
}

watch(
  () => [formState.employeeId, formState.salaryMonth, modalOpen.value] as const,
  () => void applyPreview(),
);

async function handleSubmit() {
  if (!formState.employeeId || !formState.salaryMonth) {
    message.warning('请选择员工和月份');
    return;
  }
  if (editing.value || !previewValid.value || previewLoading.value) {
    return;
  }
  await createSalary({
    baseSalary: formState.baseSalary,
    bonus: formState.bonus,
    deduction: formState.deduction,
    employeeId: formState.employeeId,
    positionId: formState.positionId,
    remark: formState.remark || undefined,
    salaryMonth: formState.salaryMonth.format('YYYY-MM'),
    seniorityPay: formState.seniorityPay,
    seniorityYears: formState.seniorityYears,
    taskBonus: formState.taskBonus,
  });
  message.success('已按规则生成并锁定');
  modalOpen.value = false;
  await loadData();
}

async function handlePay(record: SalaryVO) {
  await paySalary(record.id);
  message.success('发放成功');
  await loadData();
}

async function handleDelete(record: SalaryVO) {
  await deleteSalary(record.id);
  message.success('删除成功');
  await loadData();
}

function batchPay() {
  confirmBatchAction({
    title: '批量发放薪资',
    content: `确认发放选中的 ${checkedCount.value} 条薪资？`,
    ids: toCheckedIds(checkedKeys.value),
    run: (id) => paySalary(id),
    onDone: async () => {
      clearChecked();
      await loadData();
    },
  });
}

async function batchGenerateMonth() {
  const month = dayjs().subtract(1, 'month').format('YYYY-MM');
  Modal.confirm({
    title: '按月批量生成薪资',
    content: `将为 ${month} 期间在职的员工生成薪资，含当月在职后离职或退休的员工。已有记录自动跳过，是否继续？`,
    onOk: async () => {
      const result = await generateSalaryBatch({ salaryMonth: month });
      const ok = result?.success ?? 0;
      const fail = result?.failed ?? 0;
      if (fail > 0) {
        message.warning(`成功 ${ok}，跳过/失败 ${fail}`);
      } else {
        message.success(`成功生成 ${ok} 条`);
      }
      await loadData();
    },
  });
}

function batchDelete() {
  confirmBatchAction({
    title: '批量删除薪资',
    content: `确认删除选中的 ${checkedCount.value} 条薪资？`,
    ids: toCheckedIds(checkedKeys.value),
    run: (id) => deleteSalary(id),
    onDone: async () => {
      clearChecked();
      await loadData();
    },
  });
}

const ruleColumns = [
  { dataIndex: 'ruleCode', key: 'ruleCode', title: '规则编码', width: 140 },
  { dataIndex: 'remark', key: 'remark', title: '说明' },
  { dataIndex: 'unitAmount', key: 'unitAmount', title: '单价', width: 120 },
  { dataIndex: 'enabled', key: 'enabled', title: '启用', width: 100 },
  { key: 'action', title: '操作', width: 100 },
];

async function loadDeductRules() {
  loadingRules.value = true;
  try {
    deductRules.value = await getDeductRules();
  } finally {
    loadingRules.value = false;
  }
}

async function saveRule(record: AttendanceDeductRuleVO) {
  if (!canPayrollManager.value) {
    message.warning('仅人事经理可修改规则');
    return;
  }
  await updateDeductRule(record.id, {
    enabled: record.enabled,
    remark: record.remark,
    ruleCode: record.ruleCode,
    unitAmount: record.unitAmount,
  });
  message.success('规则已保存');
  await loadDeductRules();
}

async function loadRewardSwitch() {
  const data = await getRewardSwitch(rewardMonth.value.format('YYYY-MM'));
  rewardEnabled.value = Number(data?.enabled ?? 1) === 1;
}

async function onRewardChange(checked: boolean | number | string) {
  const enabled = checked === true || checked === 1 || checked === '1';
  await setRewardSwitch(rewardMonth.value.format('YYYY-MM'), enabled);
  rewardEnabled.value = enabled;
  message.success(enabled ? '本月奖惩已启用' : '本月奖惩已关闭');
}

async function loadStatutory() {
  statutoryRules.value = await getStatutoryRules();
}

async function saveStatutory(record: { rate: number; ruleCode: string }) {
  await updateStatutoryRate(record.ruleCode, Number(record.rate));
  message.success('扣款参数已保存');
  await loadStatutory();
}

onMounted(async () => {
  await Promise.all([
    loadEmployees(),
    loadData(),
    loadDeductRules(),
    loadRewardSwitch(),
    loadStatutory(),
  ]);
});
</script>

<template>
  <Page
    description="按岗位标准和已确认评分核算，结果锁定；改金额需申请重算"
    title="薪资管理"
  >
    <Alert
      v-if="showPayReminder"
      class="mb-4"
      show-icon
      type="warning"
      :message="`今天是本月 5 号，请尽快完成 ${lastSalaryMonth} 月工资发放`"
    />
    <Tabs v-model:active-key="activeTab">
      <Tabs.TabPane key="list" tab="薪资列表">
        <div class="mb-4 flex flex-wrap items-center gap-3">
          <Button v-if="canManageSalary" type="primary" @click="openCreate">
            生成/新增薪资
          </Button>
          <Button v-if="canManageSalary" @click="batchGenerateMonth">
            按月批量生成
          </Button>
          <Button
            v-if="canManageSalary"
            type="primary"
            :disabled="checkedCount === 0"
            @click="batchPay"
          >
            批量发放
          </Button>
          <Button
            v-if="canPayrollManager"
            danger
            :disabled="checkedCount === 0"
            @click="batchDelete"
          >
            批量删除
          </Button>
          <Tag v-if="checkedCount > 0" color="blue">
            已勾选 {{ checkedCount }}
          </Tag>
          <Button v-if="checkedCount > 0" size="small" @click="clearChecked">
            取消选择
          </Button>
        </div>

        <Table
          :columns="columns"
          :data-source="list"
          :loading="loading"
          :pagination="hrTablePagination(pagination)"
          :row-selection="rowSelection"
          :scroll="{ x: 1400 }"
          row-key="id"
          @change="handleTableChange"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'versionNo'">
              <Tooltip :title="record.traceDetail || '暂无追溯'">
                v{{ record.versionNo || 1 }}
              </Tooltip>
            </template>
            <template v-else-if="column.key === 'status'">
              <Tag :color="statusTagColor(SALARY_STATUS_COLOR, record.status)">
                {{ SALARY_STATUS_MAP[record.status] }}
              </Tag>
              <Tag v-if="record.adjustPending === 1" color="orange">待重算</Tag>
            </template>
            <template v-else-if="column.key === 'action'">
              <Space v-if="canManageSalary">
                <Button
                  v-if="canChangeSalary(record)"
                  size="small"
                  type="link"
                  @click="openAdjust(record as SalaryVO, 'request')"
                >
                  申请重算
                </Button>
                <Popconfirm
                  v-if="
                    canPayrollManager &&
                    record.status === 0 &&
                    record.adjustPending === 1
                  "
                  title="按当前规则重算并保留旧版本？"
                  @confirm="approveAdjust(record as SalaryVO)"
                >
                  <Button size="small" type="link">同意重算</Button>
                </Popconfirm>
                <Button
                  v-if="canPayrollManager && record.adjustPending === 1"
                  danger
                  size="small"
                  type="link"
                  @click="openAdjust(record as SalaryVO, 'reject')"
                >
                  驳回
                </Button>
                <Popconfirm
                  v-if="canChangeSalary(record)"
                  title="确认发放该薪资？"
                  @confirm="handlePay(record as SalaryVO)"
                >
                  <Button size="small" type="link">发放</Button>
                </Popconfirm>
                <Popconfirm
                  v-if="canPayrollManager && canChangeSalary(record)"
                  title="确定删除？"
                  @confirm="handleDelete(record as SalaryVO)"
                >
                  <Button danger size="small" type="link">删除</Button>
                </Popconfirm>
              </Space>
            </template>
          </template>
        </Table>
      </Tabs.TabPane>

      <Tabs.TabPane v-if="canManageSalary" key="rules" tab="规则与参数">
        <div class="mb-4 flex flex-wrap items-center gap-3">
          <span>奖惩月份</span>
          <DatePicker
            v-model:value="rewardMonth"
            picker="month"
            :disabled="!canPayrollManager"
            @change="loadRewardSwitch"
          />
          <span>本月奖惩</span>
          <Switch
            :checked="rewardEnabled"
            :disabled="!canPayrollManager"
            @change="onRewardChange"
          />
          <span class="text-xs text-gray-400">关闭后任务奖金和大厅扣款按 0 计，考勤扣款和比例扣款仍计算</span>
        </div>
        <h4 class="mb-2 font-medium">考勤扣款规则</h4>
        <Table
          :columns="ruleColumns"
          :data-source="deductRules"
          :loading="loadingRules"
          :pagination="false"
          row-key="id"
          class="mb-6"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'unitAmount'">
              <InputNumber
                v-model:value="record.unitAmount"
                :disabled="!canPayrollManager"
                :min="0"
                :precision="2"
                class="w-full"
              />
            </template>
            <template v-else-if="column.key === 'enabled'">
              <Switch
                :checked="record.enabled === 1"
                :disabled="!canPayrollManager"
                @change="
                  (checked) => (record.enabled = checked === true ? 1 : 0)
                "
              />
            </template>
            <template v-else-if="column.key === 'action'">
              <Button
                v-if="canPayrollManager"
                size="small"
                type="link"
                @click="saveRule(record as AttendanceDeductRuleVO)"
              >
                保存
              </Button>
            </template>
          </template>
        </Table>
        <h4 class="mb-2 font-medium">社保、公积金、个税比例</h4>
        <Table
          :columns="[
            { dataIndex: 'ruleName', title: '名称' },
            { dataIndex: 'ruleCode', title: '编码', width: 140 },
            { dataIndex: 'rate', key: 'rate', title: '比例', width: 160 },
            { key: 'action', title: '操作', width: 100 },
          ]"
          :data-source="statutoryRules"
          :pagination="false"
          row-key="id"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'rate'">
              <InputNumber
                v-model:value="record.rate"
                :disabled="!canPayrollManager"
                :max="1"
                :min="0"
                :precision="4"
                :step="0.01"
                class="w-full"
              />
            </template>
            <template v-else-if="column.key === 'action'">
              <Button
                v-if="canPayrollManager"
                size="small"
                type="link"
                @click="
                  saveStatutory(record as { rate: number; ruleCode: string })
                "
              >
                保存
              </Button>
            </template>
          </template>
        </Table>
      </Tabs.TabPane>
    </Tabs>

    <Modal
      v-model:open="modalOpen"
      :confirm-loading="previewLoading"
      :ok-button-props="{ disabled: !previewValid || previewLoading }"
      title="按规则生成薪资"
      width="560px"
      @ok="handleSubmit"
    >
      <Alert
        v-if="previewTip && !editing"
        :message="previewTip"
        class="mb-3"
        show-icon
        type="warning"
      />
      <Alert
        v-if="deductDetail && !editing"
        :message="`自动扣款：${deductDetail}`"
        class="mb-3"
        show-icon
        type="info"
      />
      <Form layout="vertical">
        <Form.Item label="员工" required>
          <Select
            v-model:value="formState.employeeId"
            :disabled="!!editing"
            :options="employeeOptions"
            class="w-full"
            show-search
            option-filter-prop="label"
          />
        </Form.Item>
        <Form.Item label="薪资月份" required>
          <DatePicker
            v-model:value="formState.salaryMonth"
            :disabled="!!editing"
            class="w-full"
            picker="month"
          />
        </Form.Item>
        <Form.Item label="底薪（岗位标准）">
          <InputNumber
            v-model:value="formState.baseSalary"
            disabled
            :min="0"
            :precision="2"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="任务奖金（已确认评分）">
          <InputNumber
            v-model:value="formState.taskBonus"
            disabled
            :min="0"
            :precision="2"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="最终奖金">
          <InputNumber
            v-model:value="formState.bonus"
            disabled
            :min="0"
            :precision="2"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="扣款">
          <InputNumber
            v-model:value="formState.deduction"
            disabled
            :min="0"
            :precision="2"
            class="w-full"
          />
        </Form.Item>
        <Form.Item label="实发预览">
          <Input :value="actualPreview" disabled />
        </Form.Item>
        <Form.Item label="备注">
          <Input v-model:value="formState.remark" />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="adjustOpen"
      :title="adjustMode === 'request' ? '申请重算' : '驳回重算'"
      @ok="submitAdjust"
    >
      <Form layout="vertical" class="mt-4">
        <Form.Item label="原因" required>
          <Input.TextArea v-model:value="adjustReason" :rows="3" />
        </Form.Item>
      </Form>
    </Modal>
  </Page>
</template>
