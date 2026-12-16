<script lang="ts" setup>
import type { Dayjs } from 'dayjs';

import type { ContractRenewVO, HrContractVO } from '#/api/hr/contract';

import { computed, onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  DatePicker,
  Drawer,
  Form,
  Input,
  message,
  Modal,
  Popconfirm,
  Select,
  Table,
  Tag,
} from 'ant-design-vue';

import { fetchAllEmployees } from '#/api/hr';
import {
  cancelContractRenew,
  createContract,
  effectContractRenew,
  listContractRenews,
  pageContracts,
  renewContract,
} from '#/api/hr/contract';
import {
  CONTRACT_STATUS_COLOR,
  CONTRACT_STATUS_MAP,
  mapLabel,
  statusTagColor,
} from '#/views/hr/constants';
import { hasAnyRole, ROLE_HR_SSC, useHrAccess } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import {
  formatTime,
  useRefreshOnReturn,
  workflowChanged,
} from '#/views/hr/todo/workflow-state';
import WorkflowDrawer from '#/views/hr/todo/WorkflowDrawer.vue';

import '#/views/hr/hr-common.css';

const { userRoles } = useHrAccess();
const canManage = computed(() => hasAnyRole(userRoles.value, ROLE_HR_SSC));

const loading = ref(false);
const list = ref<HrContractVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const open = ref(false);
const historyOpen = ref(false);
const currentContract = ref<HrContractVO>();
const renewals = ref<ContractRenewVO[]>([]);
const drawer = ref<InstanceType<typeof WorkflowDrawer>>();
const historyLoading = ref(false);
const managing = ref<number>();
const renewStatuses = ['待审批', '已通过待生效', '已驳回', '已撤销', '已生效'];
const colors = ['gold', 'blue', 'red', 'default', 'green'];

async function showHistory(row: HrContractVO) {
  currentContract.value = row;
  historyOpen.value = true;
  historyLoading.value = true;
  renewals.value = [];
  try {
    const data = await listContractRenews(row.id);
    if (currentContract.value?.id === row.id) renewals.value = data;
  } finally {
    if (currentContract.value?.id === row.id) historyLoading.value = false;
  }
}

async function refresh() {
  await Promise.all([
    load(),
    currentContract.value && historyOpen.value
      ? showHistory(currentContract.value)
      : undefined,
  ]);
}

async function processRenewal(id: number, apply: boolean) {
  if (managing.value) return;
  managing.value = id;
  try {
    await (apply ? effectContractRenew(id) : cancelContractRenew(id));
    message.success(apply ? '续签已生效' : '续签已撤销');
    workflowChanged();
    await refresh();
  } finally {
    managing.value = undefined;
  }
}
const renewOpen = ref(false);
const renewId = ref<null | number>(null);
const employeeOptions = ref<{ label: string; value: number }[]>([]);
const form = reactive({
  contractNo: '',
  employeeId: undefined as number | undefined,
  startDate: undefined as Dayjs | undefined,
  endDate: undefined as Dayjs | undefined,
});
const renewForm = reactive({
  newEndDate: undefined as Dayjs | undefined,
  effectiveDate: undefined as Dayjs | undefined,
});

function employeeLabel(id?: number) {
  if (id === undefined || id === null) return '-';
  return employeeOptions.value.find((o) => o.value === id)?.label ?? String(id);
}

async function loadEmployees() {
  const emps = await fetchAllEmployees();
  employeeOptions.value = emps
    .filter((e) => e.status !== 3)
    .map((e) => ({ label: `${e.name}（${e.empNo}）`, value: e.id }));
}

async function load() {
  loading.value = true;
  try {
    const res = await pageContracts({
      pageNum: pagination.current,
      pageSize: pagination.pageSize,
    });
    list.value = res.records || [];
    pagination.total = Number(res.total ?? 0);
  } finally {
    loading.value = false;
  }
}
async function submit() {
  if (!form.contractNo || !form.employeeId || !form.startDate) {
    message.warning('请完善合同编号、员工与开始日');
    return;
  }
  await createContract({
    contractNo: form.contractNo,
    employeeId: form.employeeId,
    startDate: form.startDate.format('YYYY-MM-DD'),
    endDate: form.endDate?.format('YYYY-MM-DD'),
  });
  message.success('已创建');
  open.value = false;
  pagination.current = 1;
  await load();
}
async function submitRenew() {
  if (!renewId.value || !renewForm.newEndDate) {
    message.warning('请选择新结束日');
    return;
  }
  const prior = list.value.find((row) => row.id === renewId.value)?.endDate;
  if (prior && renewForm.newEndDate.format('YYYY-MM-DD') <= prior) {
    message.warning('续签结束日必须晚于原到期日');
    return;
  }
  await renewContract(renewId.value, {
    newEndDate: renewForm.newEndDate.format('YYYY-MM-DD'),
    effectiveDate: renewForm.effectiveDate?.format('YYYY-MM-DD'),
  });
  workflowChanged();
  message.success('续签已提交审批');
  renewOpen.value = false;
  await load();
}
function openRenew(id: number) {
  renewId.value = id;
  renewForm.newEndDate = undefined;
  renewForm.effectiveDate = undefined;
  renewOpen.value = true;
}

/** 百分比列宽铺满，避免编号列被拉得过宽 */
const columns = [
  { title: '编号', dataIndex: 'contractNo', width: '17%', ellipsis: true },
  {
    title: '员工',
    dataIndex: 'employeeId',
    key: 'employeeId',
    width: '22%',
    ellipsis: true,
  },
  { title: '开始', dataIndex: 'startDate', width: '16%' },
  { title: '结束', dataIndex: 'endDate', width: '16%' },
  {
    title: '状态',
    dataIndex: 'status',
    width: '13%',
    align: 'center' as const,
  },
  { title: '操作', key: 'a', width: '16%', align: 'center' as const },
];

useRefreshOnReturn(refresh);
onMounted(async () => {
  await loadEmployees();
  await load();
});
</script>
<template>
  <Page title="合同主数据">
    <div class="hr-toolbar">
      <Button v-if="canManage" type="primary" @click="open = true">
        新建合同
      </Button>
    </div>
    <Table
      :columns="columns"
      :data-source="list"
      :loading="loading"
      :pagination="
        hrTablePagination(pagination, {
          onChange: (page: number, pageSize: number) => {
            pagination.current = page;
            pagination.pageSize = pageSize;
            load();
          },
        })
      "
      row-key="id"
      table-layout="fixed"
      :scroll="{ x: 960 }"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'employeeId'">
          {{ employeeLabel(record.employeeId) }}
        </template>
        <template v-else-if="column.dataIndex === 'status'">
          <Tag :color="statusTagColor(CONTRACT_STATUS_COLOR, record.status)">
            {{ mapLabel(CONTRACT_STATUS_MAP, record.status, record.status) }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'a'">
          <Button
            v-if="canManage && record.status === 'ACTIVE'"
            size="small"
            type="link"
            @click="openRenew(record.id)"
          >
            续签
          </Button>
          <Button
            size="small"
            type="link"
            @click="showHistory(record as HrContractVO)"
          >
            续签记录
          </Button>
        </template>
      </template>
    </Table>
    <Drawer
      v-model:open="historyOpen"
      :title="`续签记录 · ${currentContract?.contractNo || ''}`"
      width="min(720px, 100vw)"
    >
      <Table
        :data-source="renewals"
        :loading="historyLoading"
        :pagination="false"
        row-key="id"
        :scroll="{ x: 620 }"
        size="small"
        :columns="[
          { title: '提交时间', key: 'created', width: 144 },
          { title: '新到期日', dataIndex: 'newEndDate', width: 108 },
          { title: '生效日', dataIndex: 'effectiveDate', width: 108 },
          { title: '状态', key: 'status', width: 117 },
          { title: '操作', key: 'actions', width: 174 },
        ]"
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'created'">
            {{ formatTime(record.createdAt) }}
          </template>
          <template v-else-if="column.key === 'status'">
            <Tag
              :color="
                record.workflow?.effectNote ? 'red' : colors[record.status]
              "
            >
              {{
                record.workflow?.effectNote
                  ? '生效失败'
                  : renewStatuses[record.status]
              }}
            </Tag>
          </template>
          <template v-else-if="column.key === 'actions'">
            <Button
              type="link"
              size="small"
              @click="drawer?.open('CONTRACT_RENEW', record.id)"
            >
              详情
            </Button>
            <Popconfirm
              v-if="record.workflow?.effectiveByMe"
              title="现在更新合同到期日？"
              @confirm="processRenewal(record.id, true)"
            >
              <Button type="link" size="small" :disabled="!!managing">
                立即生效
              </Button>
            </Popconfirm>
            <Popconfirm
              v-if="record.workflow?.cancellableByMe"
              title="确定撤销这次续签？"
              @confirm="processRenewal(record.id, false)"
            >
              <Button type="link" size="small" :disabled="!!managing" danger>
                撤销
              </Button>
            </Popconfirm>
          </template>
        </template>
      </Table>
    </Drawer>
    <WorkflowDrawer ref="drawer" @changed="refresh" />
    <Modal v-model:open="open" title="新建合同" @ok="submit">
      <Form layout="vertical">
        <Form.Item label="合同编号" required>
          <Input v-model:value="form.contractNo" />
        </Form.Item>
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
        <Form.Item label="开始日" required>
          <DatePicker v-model:value="form.startDate" class="w-full" />
        </Form.Item>
        <Form.Item label="结束日">
          <DatePicker v-model:value="form.endDate" class="w-full" />
        </Form.Item>
      </Form>
    </Modal>
    <Modal v-model:open="renewOpen" title="发起续签" @ok="submitRenew">
      <Form layout="vertical">
        <Form.Item label="新结束日" required>
          <DatePicker v-model:value="renewForm.newEndDate" class="w-full" />
        </Form.Item>
        <Form.Item label="生效日">
          <DatePicker v-model:value="renewForm.effectiveDate" class="w-full" />
        </Form.Item>
      </Form>
    </Modal>
  </Page>
</template>
