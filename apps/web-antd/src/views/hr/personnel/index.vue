<script lang="ts" setup>
import type { DepartmentVO, PersonnelChangeVO, PositionVO } from '#/api/hr';

import { computed, onMounted, reactive, ref, watch } from 'vue';

import { Page } from '@vben/common-ui';
import { useUserStore } from '@vben/stores';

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

import {
  cancelPersonnelChange,
  createPersonnelChange,
  effectPersonnelChange,
  fetchAllEmployees,
  getDepartmentTree,
  getPersonnelChanges,
  getPositionsByDept,
} from '#/api/hr';
import { confirmBatchAction } from '#/views/hr/batch-action';
import {
  flattenDepartmentOptions,
  flattenDepartments,
} from '#/views/hr/constants';
import {
  hasAnyRole,
  HR_ROLE,
  ROLE_HR_COMP,
  ROLE_HR_ER,
  ROLE_HR_SSC,
  ROLE_NAME_MAP,
  useHrAccess,
} from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import {
  useRefreshOnReturn,
  workflowChanged,
} from '#/views/hr/todo/workflow-state';
import WorkflowDecision from '#/views/hr/todo/WorkflowDecision.vue';
import WorkflowDrawer from '#/views/hr/todo/WorkflowDrawer.vue';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const STATUS_COLOR: Record<number, string> = {
  0: 'gold',
  1: 'blue',
  2: 'red',
  3: 'default',
  4: 'green',
};

const PERSONNEL_STATUS_MAP: Record<number, string> = {
  0: '待审批',
  1: '已通过待生效',
  2: '已拒绝',
  3: '已撤销',
  4: '已生效',
};

const { canFeat, userRoles } = useHrAccess();
const userStore = useUserStore();
const myEmployeeId = ref<number>();
const creating = ref(false);
const canApprove = computed(() => canFeat('feat.personnel.approve'));
const canApply = computed(
  () => canFeat('feat.personnel.apply') && !!myEmployeeId.value,
);
const canEffect = computed(() => canFeat('feat.personnel.effect'));
const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();

const drawer = ref<InstanceType<typeof WorkflowDrawer>>();
const decision = ref<InstanceType<typeof WorkflowDecision>>();
const loading = ref(false);
const list = ref<PersonnelChangeVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const query = reactive({
  changeType: undefined as number | undefined,
  status: undefined as number | undefined,
});

const employees = ref<
  {
    label: string;
    managerEmployeeId?: number;
    managerName?: string;
    value: number;
  }[]
>([]);
const deptOptions = ref<{ label: string; value: number }[]>([]);
const positionOptions = ref<{ label: string; value: number }[]>([]);

const createOpen = ref(false);
const form = reactive({
  changeType: 1,
  effectiveDate: undefined as dayjs.Dayjs | undefined,
  employeeId: undefined as number | undefined,
  newSalary: undefined as number | undefined,
  reason: '',
  toDeptId: undefined as number | undefined,
  toPositionId: undefined as number | undefined,
});

const employeeOptions = computed(() => {
  const required =
    form.changeType === 2
      ? ROLE_HR_COMP
      : form.changeType === 4
        ? ROLE_HR_SSC
        : ROLE_HR_ER;
  return hasAnyRole(userRoles.value, [...required, HR_ROLE.DEPT_MANAGER])
    ? employees.value
    : employees.value.filter((row) => row.value === myEmployeeId.value);
});
const initialReviewer = computed(() => {
  const employee = employeeOptions.value.find(
    (row) => row.value === form.employeeId,
  );
  if (!employee) return '';
  if (employee.managerEmployeeId === myEmployeeId.value)
    return '您是该员工的直属上级，系统将向上一级查找审批人。';
  return employee.managerName
    ? `直属上级初审 · ${employee.managerName}`
    : '未找到有效上级，将直接转人事终审。';
});
watch(employeeOptions, (options) => {
  if (!options.some((row) => row.value === form.employeeId))
    form.employeeId = myEmployeeId.value;
});

const columns = [
  { dataIndex: 'employeeName', title: '员工', width: 90 },
  { dataIndex: 'changeTypeLabel', title: '类型', width: 90 },
  { dataIndex: 'summary', key: 'summary', title: '变更摘要' },
  { dataIndex: 'effectiveDate', title: '生效日', width: 110 },
  { dataIndex: 'applicantName', title: '申请人', width: 90 },
  { dataIndex: 'status', key: 'status', title: '审批进度', width: 180 },
  { key: 'action', title: '操作', width: 240 },
];

async function loadMeta() {
  const [emps, tree] = await Promise.all([
    fetchAllEmployees(),
    getDepartmentTree(),
  ]);
  myEmployeeId.value = emps.find(
    (e) => e.username === userStore.userInfo?.username,
  )?.id;
  employees.value = emps
    .filter((e) => e.status === 1 || e.status === 2)
    .map((e) => ({
      label: `${e.name}（${e.empNo}）`,
      value: e.id,
      managerName: e.managerName,
      managerEmployeeId: e.managerEmployeeId,
    }));
  const active = new Set(
    flattenDepartments(tree as DepartmentVO[])
      .filter((d) => d.status === 1)
      .map((d) => d.id),
  );
  deptOptions.value = flattenDepartmentOptions(tree as DepartmentVO[]).filter(
    (d) => active.has(d.value),
  );
}

async function loadPositions(deptId?: number) {
  if (!deptId) {
    positionOptions.value = [];
    return;
  }
  const listPos = await getPositionsByDept(deptId);
  if (form.toDeptId !== deptId) return;
  positionOptions.value = (listPos as PositionVO[])
    .filter((p) => p.deptId === deptId && p.status === 1)
    .map((p) => ({
      label: p.positionName,
      value: p.id,
    }));
}

watch(
  () => form.toDeptId,
  (deptId) => {
    form.toPositionId = undefined;
    void loadPositions(deptId);
  },
);

async function loadList() {
  clearChecked();
  loading.value = true;
  try {
    const res = await getPersonnelChanges({
      pageNum: pagination.current,
      pageSize: pagination.pageSize,
      changeType: query.changeType,
      status: query.status,
    });
    list.value = res.records || [];
    pagination.total = Number(res.total || 0);
  } finally {
    loading.value = false;
  }
}

function summaryText(row: PersonnelChangeVO) {
  if (row.changeType === 1) {
    const roleHint =
      row.fromRoleCode || row.toRoleCode
        ? `（角色 ${ROLE_NAME_MAP[row.fromRoleCode || ''] || row.fromRoleCode || '-'} → ${ROLE_NAME_MAP[row.toRoleCode || ''] || row.toRoleCode || '-'}）`
        : '';
    return `${row.fromDeptName || '-'} / ${row.fromPositionName || '-'} → ${row.toDeptName || '-'} / ${row.toPositionName || '-'}${roleHint}`;
  }
  if (row.changeType === 2) {
    if (!row.salaryVisible) return '调薪金额仅对经办人可见';
    return `底薪 ${row.oldSalary ?? '-'} → ${row.newSalary ?? '-'}`;
  }
  if (row.changeType === 3) {
    return row.reason || '申请离职';
  }
  return `合同文档 ${row.contractDocCount ?? 0} 份${row.reason ? ` · ${row.reason}` : ''}`;
}

function openCreate() {
  form.changeType = 1;
  form.employeeId = myEmployeeId.value;
  form.toDeptId = undefined;
  form.toPositionId = undefined;
  form.newSalary = undefined;
  form.effectiveDate = dayjs();
  form.reason = '';
  createOpen.value = true;
}

async function submitCreate() {
  if (!form.employeeId) {
    message.warning('请选择员工');
    return;
  }
  if (form.changeType === 1 && (!form.toDeptId || !form.toPositionId)) {
    message.warning('调岗请选择目标部门与岗位');
    return;
  }
  if (
    form.changeType === 2 &&
    (form.newSalary === null ||
      form.newSalary === undefined ||
      form.newSalary <= 0)
  ) {
    message.warning('请填写新底薪');
    return;
  }
  if (creating.value) return;
  creating.value = true;
  try {
    await createPersonnelChange({
      changeType: form.changeType,
      employeeId: form.employeeId,
      toDeptId: form.toDeptId,
      toPositionId: form.toPositionId,
      newSalary: form.newSalary,
      effectiveDate: form.effectiveDate?.format('YYYY-MM-DD'),
      reason: form.reason || undefined,
    });
    workflowChanged();
    message.success('已提交申请');
    createOpen.value = false;
    await loadList();
  } finally {
    creating.value = false;
  }
}

function canReview(row: PersonnelChangeVO) {
  return (
    canApprove.value &&
    row.status === 0 &&
    row.actionableByMe === true &&
    !!row.currentTaskId
  );
}
function canActivate(row: PersonnelChangeVO) {
  return canEffect.value && row.status === 1 && row.effectiveByMe === true;
}
const permittedSelection = computed(() =>
  canApprove.value || canEffect.value
    ? {
        ...rowSelection.value,
        preserveSelectedRowKeys: false,
        getCheckboxProps: (row: PersonnelChangeVO) => ({
          disabled: !canReview(row) && !canActivate(row),
        }),
      }
    : undefined,
);
const selectedApprovals = computed(() =>
  list.value.filter((r) => checkedKeys.value.includes(r.id) && canReview(r)),
);
const selectedEffects = computed(() =>
  list.value.filter((r) => checkedKeys.value.includes(r.id) && canActivate(r)),
);
function review(rows: PersonnelChangeVO[], approved: boolean) {
  decision.value?.open(
    rows
      .filter((row): row is PersonnelChangeVO & { currentTaskId: number } =>
        canReview(row),
      )
      .map((r) => ({
        bizId: r.id,
        bizType: 'PERSONNEL',
        taskId: r.currentTaskId,
        title: `${r.employeeName} · ${r.changeTypeLabel}申请 #${r.id}`,
      })),
    approved,
  );
}

async function onCancel(id: number) {
  await cancelPersonnelChange(id);
  workflowChanged();
  message.success('已撤销');
  await loadList();
}

async function onEffect(id: number) {
  const row = list.value.find((r) => r.id === id);
  await effectPersonnelChange(id);
  workflowChanged();
  if (
    row?.changeType === 1 &&
    row.toRoleCode &&
    row.fromRoleCode !== row.toRoleCode
  ) {
    message.success(
      `已生效并回写档案，系统角色已同步为 ${ROLE_NAME_MAP[row.toRoleCode] || row.toRoleCode}`,
    );
  } else {
    message.success('已生效并回写档案');
  }
  await loadList();
}

function batchEffect() {
  const ids = selectedEffects.value.map((r) => r.id);
  if (ids.length === 0) {
    message.warning('请勾选已通过待生效的单据');
    return;
  }
  confirmBatchAction({
    title: '批量生效',
    content: `确认生效选中的 ${ids.length} 条申请？`,
    ids,
    run: (id) => effectPersonnelChange(id),
    onDone: async () => {
      workflowChanged();
      clearChecked();
      await loadList();
    },
  });
}

useRefreshOnReturn(loadList);
onMounted(async () => {
  await Promise.all([loadList(), loadMeta()]);
});
</script>

<template>
  <Page
    title="入转调离"
    description="可查看权限范围内的全部异动，只有轮到你处理的事项才会显示审批操作。"
  >
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <Select
        v-model:value="query.changeType"
        allow-clear
        class="w-32"
        placeholder="类型"
        :options="[
          { label: '调岗', value: 1 },
          { label: '调薪', value: 2 },
          { label: '离职', value: 3 },
          { label: '入职完善', value: 4 },
        ]"
      />
      <Select
        v-model:value="query.status"
        allow-clear
        class="w-32"
        placeholder="状态"
        :options="[
          { label: '待审批', value: 0 },
          { label: '已通过待生效', value: 1 },
          { label: '已拒绝', value: 2 },
          { label: '已撤销', value: 3 },
          { label: '已生效', value: 4 },
        ]"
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
      <Button v-if="canApply" type="primary" @click="openCreate">
        发起申请
      </Button>
      <Button
        v-if="selectedApprovals.length"
        type="primary"
        :disabled="checkedCount === 0"
        @click="review(selectedApprovals, true)"
      >
        批量通过
      </Button>
      <Button
        v-if="selectedApprovals.length"
        danger
        :disabled="checkedCount === 0"
        @click="review(selectedApprovals, false)"
      >
        批量驳回
      </Button>
      <Button
        v-if="selectedEffects.length"
        :disabled="checkedCount === 0"
        @click="batchEffect"
      >
        批量生效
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
      :row-selection="permittedSelection"
      :scroll="{ x: 1170 }"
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
        <template v-if="column.key === 'summary'">
          {{ summaryText(record as any) }}
        </template>
        <template v-else-if="column.key === 'status'">
          <Tag
            v-if="record.effectNote"
            color="error"
            :title="record.effectNote"
          >
            生效失败
          </Tag>
          <Tag v-else-if="record.actionableByMe" color="processing">
            待我审批
          </Tag>
          <Tag v-else :color="STATUS_COLOR[record.status] || 'default'">
            {{
              record.status === 0
                ? record.currentAssigneeHint || '待审批'
                : PERSONNEL_STATUS_MAP[record.status]
            }}
          </Tag>
          <div
            v-if="record.actionableByMe"
            class="mt-1 text-xs text-muted-foreground"
          >
            {{ record.currentAssigneeHint }}
          </div>
        </template>
        <template v-else-if="column.key === 'action'">
          <Space :size="0">
            <Button
              type="link"
              size="small"
              @click="drawer?.open('PERSONNEL', record.id)"
            >
              详情
            </Button>
            <template v-if="canReview(record as PersonnelChangeVO)">
              <Button
                type="link"
                size="small"
                @click="review([record as PersonnelChangeVO], true)"
              >
                通过
              </Button>
              <Button
                type="link"
                size="small"
                danger
                @click="review([record as PersonnelChangeVO], false)"
              >
                驳回
              </Button>
            </template>
            <Popconfirm
              v-if="canActivate(record as PersonnelChangeVO)"
              title="确认立即更新员工档案？"
              @confirm="onEffect(record.id)"
            >
              <Button type="link" size="small">
                {{ record.effectNote ? '重试生效' : '立即生效' }}
              </Button>
            </Popconfirm>
            <Popconfirm
              v-if="record.cancellableByMe"
              title="确认撤销该申请？"
              @confirm="onCancel(record.id)"
            >
              <Button type="link" size="small" danger>撤销</Button>
            </Popconfirm>
          </Space>
        </template>
      </template>
    </Table>

    <WorkflowDrawer ref="drawer" @changed="loadList" />
    <WorkflowDecision ref="decision" @changed="loadList" />
    <Modal
      v-model:open="createOpen"
      title="发起异动申请"
      :confirm-loading="creating"
      :width="480"
      destroy-on-close
      @ok="submitCreate"
    >
      <Form layout="vertical" class="mt-4">
        <Form.Item label="类型" required>
          <Select
            v-model:value="form.changeType"
            :options="[
              { label: '调岗', value: 1 },
              { label: '调薪', value: 2 },
              { label: '离职', value: 3 },
              { label: '入职完善', value: 4 },
            ]"
          />
        </Form.Item>
        <Form.Item label="员工" required>
          <Select
            v-model:value="form.employeeId"
            :disabled="employeeOptions.length === 1"
            :options="employeeOptions"
            :popup-match-select-width="false"
            class="w-full"
            option-filter-prop="label"
            popup-class-name="hr-filter-select-dropdown"
            show-search
          />
        </Form.Item>
        <p
          v-if="initialReviewer"
          class="-mt-2 mb-4 text-sm text-muted-foreground"
        >
          {{ initialReviewer }}
        </p>
        <template v-if="form.changeType === 1">
          <Form.Item label="目标部门" required>
            <Select
              v-model:value="form.toDeptId"
              :options="deptOptions"
              :popup-match-select-width="false"
              class="w-full"
              option-filter-prop="label"
              popup-class-name="hr-filter-select-dropdown"
              show-search
            />
          </Form.Item>
          <Form.Item label="目标岗位" required>
            <Select
              v-model:value="form.toPositionId"
              :options="positionOptions"
              :popup-match-select-width="false"
              class="w-full"
              option-filter-prop="label"
              popup-class-name="hr-filter-select-dropdown"
              show-search
            />
          </Form.Item>
        </template>
        <Form.Item v-if="form.changeType === 2" label="新底薪" required>
          <InputNumber v-model:value="form.newSalary" :min="0" class="w-full" />
        </Form.Item>
        <Form.Item label="计划生效日">
          <DatePicker v-model:value="form.effectiveDate" class="w-full" />
        </Form.Item>
        <Form.Item :label="form.changeType === 4 ? '完善说明' : '原因'">
          <Input.TextArea v-model:value="form.reason" :rows="3" />
        </Form.Item>
        <p v-if="form.changeType === 4" class="text-xs text-gray-400">
          生效前需在「文档管理」上传劳动合同或保密协议
        </p>
      </Form>
    </Modal>
  </Page>
</template>
