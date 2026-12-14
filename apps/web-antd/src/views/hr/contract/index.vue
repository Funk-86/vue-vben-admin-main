<script lang="ts" setup>
import type { Dayjs } from 'dayjs';

import type { HrContractVO } from '#/api/hr/contract';

import { onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  DatePicker,
  Form,
  Input,
  message,
  Modal,
  Select,
  Table,
  Tag,
} from 'ant-design-vue';

import {
  CONTRACT_STATUS_MAP,
  CONTRACT_STATUS_COLOR,
  mapLabel,
  statusTagColor,
} from '#/views/hr/constants';

import { fetchAllEmployees } from '#/api/hr';
import {
  createContract,
  pageContracts,
  renewContract,
} from '#/api/hr/contract';
import { hrTablePagination } from '#/views/hr/table-utils';

import '#/views/hr/hr-common.css';

const loading = ref(false);
const list = ref<HrContractVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const open = ref(false);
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
  if (id == null) return '-';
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
  await renewContract(renewId.value, {
    newEndDate: renewForm.newEndDate.format('YYYY-MM-DD'),
    effectiveDate: renewForm.effectiveDate?.format('YYYY-MM-DD'),
  });
  message.success('续签已提交审批');
  renewOpen.value = false;
  await load();
}
function openRenew(id: number) {
  renewId.value = id;
  renewOpen.value = true;
}

/** 百分比列宽铺满，避免编号列被拉得过宽 */
const columns = [
  { title: '编号', dataIndex: 'contractNo', width: '20%', ellipsis: true },
  {
    title: '员工',
    dataIndex: 'employeeId',
    key: 'employeeId',
    width: '22%',
    ellipsis: true,
  },
  { title: '开始', dataIndex: 'startDate', width: '16%' },
  { title: '结束', dataIndex: 'endDate', width: '16%' },
  { title: '状态', dataIndex: 'status', width: '13%', align: 'center' as const },
  { title: '操作', key: 'a', width: '13%', align: 'center' as const },
];

onMounted(async () => {
  await loadEmployees();
  await load();
});
</script>
<template>
  <Page title="合同主数据">
    <div class="hr-toolbar">
      <Button type="primary" @click="open = true">新建合同</Button>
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
        <Button
          v-else-if="column.key === 'a' && record.status === 'ACTIVE'"
          size="small"
          type="link"
          @click="openRenew(record.id)"
        >
          续签
        </Button>
      </template>
    </Table>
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
