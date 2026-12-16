<script lang="ts" setup>
import type {
  AttendanceAppealVO,
  FieldWorkRequestVO,
  OvertimeRequestVO,
} from '#/api/hr';

import { computed, onMounted, reactive, ref, watch } from 'vue';

import {
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  TimePicker,
} from 'ant-design-vue';
import dayjs from 'dayjs';

import {
  cancelAppealRequest,
  cancelFieldWorkRequest,
  cancelOvertimeRequest,
  createAppealRequest,
  createFieldWorkRequest,
  createOvertimeRequest,
  getAppealRequests,
  getFieldWorkRequests,
  getOvertimeRequests,
} from '#/api/hr';
import {
  ATTENDANCE_STATUS_COLOR,
  ATTENDANCE_STATUS_MAP,
  LEAVE_REQUEST_STATUS_COLOR,
  LEAVE_REQUEST_STATUS_MAP,
  statusTagColor,
} from '#/views/hr/constants';
import { useHrAccess } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import {
  useRefreshOnReturn,
  workflowChanged,
} from '#/views/hr/todo/workflow-state';
import WorkflowDecision from '#/views/hr/todo/WorkflowDecision.vue';
import WorkflowDrawer from '#/views/hr/todo/WorkflowDrawer.vue';
import { useHolidayMarks } from '#/views/hr/use-holiday-marks';

import '#/views/hr/hr-common.css';

const decision = ref<InstanceType<typeof WorkflowDecision>>();
const drawer = ref<InstanceType<typeof WorkflowDrawer>>();

const { canFeat } = useHrAccess();
const canApprove = computed(() => canFeat('feat.attendance.approve'));
const { ensureForMonth, markOf } = useHolidayMarks();
void ensureForMonth(dayjs());

function onOtPanelChange(value: [dayjs.Dayjs, dayjs.Dayjs] | [string, string]) {
  const [d] = value;
  if (d) void ensureForMonth(d);
}

const activeTab = ref('overtime');
const loading = ref(false);

const overtimeList = ref<OvertimeRequestVO[]>([]);
const appealList = ref<AttendanceAppealVO[]>([]);
const fieldList = ref<FieldWorkRequestVO[]>([]);
const otPag = reactive({ current: 1, pageSize: 10, total: 0 });
const appealPag = reactive({ current: 1, pageSize: 10, total: 0 });
const fieldPag = reactive({ current: 1, pageSize: 10, total: 0 });

const STATUS_OPTIONS = [
  { label: '待审', value: 0 },
  { label: '已通过', value: 1 },
  { label: '已驳回', value: 2 },
  { label: '已撤销', value: 3 },
];

const otFilter = reactive({
  dateRange: undefined as [dayjs.Dayjs, dayjs.Dayjs] | undefined,
  status: undefined as number | undefined,
});
const appealFilter = reactive({
  dateRange: undefined as [dayjs.Dayjs, dayjs.Dayjs] | undefined,
  status: undefined as number | undefined,
});

const otModal = ref(false);
const appealModal = ref(false);
const fieldModal = ref(false);

const otForm = reactive({
  dateRange: undefined as [dayjs.Dayjs, dayjs.Dayjs] | undefined,
  endTime: undefined as dayjs.Dayjs | undefined,
  hours: undefined as number | undefined,
  reason: '',
  startTime: undefined as dayjs.Dayjs | undefined,
});

function calcOtHours(
  start?: dayjs.Dayjs,
  end?: dayjs.Dayjs,
): number | undefined {
  if (!start || !end) return undefined;
  const mins = end.diff(start, 'minute');
  if (mins <= 0) return undefined;
  return Math.round((mins / 60) * 10) / 10;
}

watch(
  () => [otForm.startTime, otForm.endTime] as const,
  ([start, end]) => {
    otForm.hours = calcOtHours(start, end);
  },
);

const appealForm = reactive({
  attendDate: undefined as dayjs.Dayjs | undefined,
  checkIn: undefined as dayjs.Dayjs | undefined,
  checkOut: undefined as dayjs.Dayjs | undefined,
  fromStatus: undefined as number | undefined,
  reason: '',
  toStatus: 1,
});

const fieldForm = reactive({
  location: '',
  reason: '',
  workDate: undefined as dayjs.Dayjs | undefined,
});

const otColumns = [
  {
    dataIndex: 'employeeName',
    key: 'employeeName',
    title: '申请人',
    width: 100,
  },
  { dataIndex: 'workDate', key: 'workDate', title: '日期', width: 110 },
  { dataIndex: 'startTime', key: 'startTime', title: '开始', width: 90 },
  { dataIndex: 'endTime', key: 'endTime', title: '结束', width: 90 },
  { dataIndex: 'hours', key: 'hours', title: '时长', width: 70 },
  { dataIndex: 'reason', key: 'reason', title: '原因', ellipsis: true },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  {
    dataIndex: 'currentAssigneeHint',
    key: 'currentAssigneeHint',
    title: '当前审批',
    width: 160,
  },
  { key: 'action', title: '操作', width: 200 },
];

const appealColumns = [
  {
    dataIndex: 'employeeName',
    key: 'employeeName',
    title: '申请人',
    width: 100,
  },
  { dataIndex: 'attendDate', key: 'attendDate', title: '补卡日期', width: 110 },
  { dataIndex: 'fromStatus', key: 'fromStatus', title: '原状态', width: 90 },
  { dataIndex: 'toStatus', key: 'toStatus', title: '目标状态', width: 90 },
  { dataIndex: 'reason', key: 'reason', title: '原因', ellipsis: true },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  {
    dataIndex: 'currentAssigneeHint',
    key: 'currentAssigneeHint',
    title: '当前审批',
    width: 160,
  },
  { key: 'action', title: '操作', width: 200 },
];

const fieldColumns = [
  {
    dataIndex: 'employeeName',
    key: 'employeeName',
    title: '申请人',
    width: 100,
  },
  { dataIndex: 'workDate', key: 'workDate', title: '日期', width: 110 },
  { dataIndex: 'location', key: 'location', title: '地点', width: 140 },
  { dataIndex: 'reason', key: 'reason', title: '原因', ellipsis: true },
  { dataIndex: 'status', key: 'status', title: '状态', width: 90 },
  {
    dataIndex: 'currentAssigneeHint',
    key: 'currentAssigneeHint',
    title: '当前审批',
    width: 160,
  },
  { key: 'action', title: '操作', width: 200 },
];

async function loadOvertime() {
  loading.value = true;
  try {
    const res = await getOvertimeRequests({
      dateFrom: otFilter.dateRange?.[0]?.format('YYYY-MM-DD'),
      dateTo: otFilter.dateRange?.[1]?.format('YYYY-MM-DD'),
      pageNum: otPag.current,
      pageSize: otPag.pageSize,
      status: otFilter.status,
    });
    overtimeList.value = res.records;
    otPag.total = res.total;
  } finally {
    loading.value = false;
  }
}

async function loadAppeals() {
  loading.value = true;
  try {
    const res = await getAppealRequests({
      dateFrom: appealFilter.dateRange?.[0]?.format('YYYY-MM-DD'),
      dateTo: appealFilter.dateRange?.[1]?.format('YYYY-MM-DD'),
      pageNum: appealPag.current,
      pageSize: appealPag.pageSize,
      status: appealFilter.status,
    });
    appealList.value = res.records;
    appealPag.total = res.total;
  } finally {
    loading.value = false;
  }
}

async function loadField() {
  loading.value = true;
  try {
    const res = await getFieldWorkRequests({
      pageNum: fieldPag.current,
      pageSize: fieldPag.pageSize,
    });
    fieldList.value = res.records;
    fieldPag.total = res.total;
  } finally {
    loading.value = false;
  }
}

async function submitOt() {
  if (
    !otForm.dateRange?.[0] ||
    !otForm.dateRange?.[1] ||
    !otForm.startTime ||
    !otForm.endTime ||
    !otForm.reason?.trim()
  ) {
    message.warning('请填写完整');
    return;
  }
  const hours = calcOtHours(otForm.startTime, otForm.endTime);
  if (hours === undefined || hours <= 0) {
    message.warning('结束时间必须晚于开始时间');
    return;
  }
  const start = otForm.dateRange[0].format('YYYY-MM-DD');
  const end = otForm.dateRange[1].format('YYYY-MM-DD');
  const dayCount =
    otForm.dateRange[1]
      .startOf('day')
      .diff(otForm.dateRange[0].startOf('day'), 'day') + 1;
  await createOvertimeRequest({
    endTime: otForm.endTime.format('HH:mm:ss'),
    hours,
    reason: otForm.reason.trim(),
    startTime: otForm.startTime.format('HH:mm:ss'),
    workDate: start,
    workDateEnd: end,
  });
  workflowChanged();
  message.success(
    dayCount > 1 ? `已提交 ${dayCount} 天加班申请` : '已提交加班申请',
  );
  otModal.value = false;
  otForm.dateRange = undefined;
  otForm.startTime = undefined;
  otForm.endTime = undefined;
  otForm.hours = undefined;
  otForm.reason = '';
  await loadOvertime();
}

async function submitAppeal() {
  if (!appealForm.attendDate || !appealForm.reason) {
    message.warning('请填写完整');
    return;
  }
  await createAppealRequest({
    attendDate: appealForm.attendDate.format('YYYY-MM-DD'),
    checkIn: appealForm.checkIn?.format('HH:mm:ss'),
    checkOut: appealForm.checkOut?.format('HH:mm:ss'),
    fromStatus: appealForm.fromStatus,
    reason: appealForm.reason,
    toStatus: appealForm.toStatus,
  });
  workflowChanged();
  message.success('已提交');
  appealModal.value = false;
  await loadAppeals();
}

async function submitField() {
  if (!fieldForm.workDate || !fieldForm.location || !fieldForm.reason) {
    message.warning('请填写完整');
    return;
  }
  await createFieldWorkRequest({
    location: fieldForm.location,
    reason: fieldForm.reason,
    workDate: fieldForm.workDate.format('YYYY-MM-DD'),
  });
  workflowChanged();
  message.success('已提交');
  fieldModal.value = false;
  await loadField();
}

function reloadActive() {
  if (activeTab.value === 'overtime') return loadOvertime();
  if (activeTab.value === 'appeal') return loadAppeals();
  return loadField();
}

useRefreshOnReturn(reloadActive);
onMounted(() => {
  void loadOvertime();
});
</script>

<template>
  <Tabs
    v-model:active-key="activeTab"
    @change="
      (key) => {
        if (key === 'overtime') loadOvertime();
        else if (key === 'appeal') loadAppeals();
        else loadField();
      }
    "
  >
    <Tabs.TabPane key="overtime" tab="加班申请">
      <div class="mb-3 text-xs text-gray-500">
        休息日、节假日上班前请先在此申请加班并等待审批通过，否则当天无法打卡。审批按「直属上级
        →
        人事」顺序，未轮到本人时本页不显示通过/拒绝，请看「当前审批」或前往审批中心。
      </div>
      <div class="mb-3 flex flex-wrap items-center gap-3">
        <Button type="primary" @click="otModal = true">提交加班</Button>
        <Select
          v-model:value="otFilter.status"
          :options="STATUS_OPTIONS"
          allow-clear
          class="w-32"
          placeholder="状态"
          @change="
            () => {
              otPag.current = 1;
              loadOvertime();
            }
          "
        />
        <DatePicker.RangePicker
          v-model:value="otFilter.dateRange"
          @change="
            () => {
              otPag.current = 1;
              loadOvertime();
            }
          "
        />
      </div>
      <Table
        :columns="otColumns"
        :data-source="overtimeList"
        :loading="loading"
        :pagination="hrTablePagination(otPag)"
        row-key="id"
        @change="
          (p) => {
            otPag.current = p.current ?? 1;
            otPag.pageSize = p.pageSize ?? 10;
            loadOvertime();
          }
        "
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <Tag
              :color="statusTagColor(LEAVE_REQUEST_STATUS_COLOR, record.status)"
            >
              {{ LEAVE_REQUEST_STATUS_MAP[record.status] }}
            </Tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <Space :size="0">
              <Button
                size="small"
                type="link"
                @click="drawer?.open('OVERTIME', record.id)"
              >
                详情
              </Button>
              <template v-if="canApprove && record.actionableByMe">
                <Button
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'OVERTIME',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 加班申请 #${record.id}`,
                        },
                      ],
                      true,
                    )
                  "
                >
                  通过
                </Button>
                <Button
                  danger
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'OVERTIME',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 加班申请 #${record.id}`,
                        },
                      ],
                      false,
                    )
                  "
                >
                  驳回
                </Button>
              </template>
              <Button
                v-if="record.cancellableByMe"
                size="small"
                type="link"
                @click="
                  cancelOvertimeRequest(record.id).then(() => {
                    workflowChanged();
                    message.success('已撤销');
                    loadOvertime();
                  })
                "
              >
                撤销
              </Button>
            </Space>
          </template>
        </template>
      </Table>
    </Tabs.TabPane>

    <Tabs.TabPane key="appeal" tab="补卡申请">
      <div class="mb-3 flex flex-wrap items-center gap-3">
        <Button type="primary" @click="appealModal = true">提交补卡</Button>
        <Select
          v-model:value="appealFilter.status"
          :options="STATUS_OPTIONS"
          allow-clear
          class="w-32"
          placeholder="状态"
          @change="
            () => {
              appealPag.current = 1;
              loadAppeals();
            }
          "
        />
        <DatePicker.RangePicker
          v-model:value="appealFilter.dateRange"
          @change="
            () => {
              appealPag.current = 1;
              loadAppeals();
            }
          "
        />
      </div>
      <Table
        :columns="appealColumns"
        :data-source="appealList"
        :loading="loading"
        :pagination="hrTablePagination(appealPag)"
        row-key="id"
        @change="
          (p) => {
            appealPag.current = p.current ?? 1;
            appealPag.pageSize = p.pageSize ?? 10;
            loadAppeals();
          }
        "
      >
        <template #bodyCell="{ column, record }">
          <template
            v-if="column.key === 'fromStatus' || column.key === 'toStatus'"
          >
            <Tag
              :color="
                statusTagColor(ATTENDANCE_STATUS_COLOR, record[column.key])
              "
            >
              {{
                ATTENDANCE_STATUS_MAP[record[column.key]] ??
                record[column.key] ??
                '-'
              }}
            </Tag>
          </template>
          <template v-else-if="column.key === 'status'">
            <Tag
              :color="statusTagColor(LEAVE_REQUEST_STATUS_COLOR, record.status)"
            >
              {{ LEAVE_REQUEST_STATUS_MAP[record.status] }}
            </Tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <Space :size="0">
              <Button
                size="small"
                type="link"
                @click="drawer?.open('MAKEUP', record.id)"
              >
                详情
              </Button>
              <template v-if="canApprove && record.actionableByMe">
                <Button
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'MAKEUP',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 补卡申请 #${record.id}`,
                        },
                      ],
                      true,
                    )
                  "
                >
                  通过
                </Button>
                <Button
                  danger
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'MAKEUP',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 补卡申请 #${record.id}`,
                        },
                      ],
                      false,
                    )
                  "
                >
                  驳回
                </Button>
              </template>
              <Button
                v-if="record.cancellableByMe"
                size="small"
                type="link"
                @click="
                  cancelAppealRequest(record.id).then(() => {
                    workflowChanged();
                    message.success('已撤销');
                    loadAppeals();
                  })
                "
              >
                撤销
              </Button>
            </Space>
          </template>
        </template>
      </Table>
    </Tabs.TabPane>

    <Tabs.TabPane key="field" tab="外勤申请">
      <div class="mb-3">
        <Button type="primary" @click="fieldModal = true">提交外勤</Button>
      </div>
      <Table
        :columns="fieldColumns"
        :data-source="fieldList"
        :loading="loading"
        :pagination="hrTablePagination(fieldPag)"
        row-key="id"
        @change="
          (p) => {
            fieldPag.current = p.current ?? 1;
            fieldPag.pageSize = p.pageSize ?? 10;
            loadField();
          }
        "
      >
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'status'">
            <Tag
              :color="statusTagColor(LEAVE_REQUEST_STATUS_COLOR, record.status)"
            >
              {{ LEAVE_REQUEST_STATUS_MAP[record.status] }}
            </Tag>
          </template>
          <template v-else-if="column.key === 'action'">
            <Space :size="0">
              <Button
                size="small"
                type="link"
                @click="drawer?.open('FIELD', record.id)"
              >
                详情
              </Button>
              <template v-if="canApprove && record.actionableByMe">
                <Button
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'FIELD',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 外勤申请 #${record.id}`,
                        },
                      ],
                      true,
                    )
                  "
                >
                  通过
                </Button>
                <Button
                  danger
                  size="small"
                  type="link"
                  @click="
                    decision?.open(
                      [
                        {
                          bizId: record.id,
                          bizType: 'FIELD',
                          taskId: record.currentTaskId,
                          title: `${record.employeeName} · 外勤申请 #${record.id}`,
                        },
                      ],
                      false,
                    )
                  "
                >
                  驳回
                </Button>
              </template>
              <Button
                v-if="record.cancellableByMe"
                size="small"
                type="link"
                @click="
                  cancelFieldWorkRequest(record.id).then(() => {
                    workflowChanged();
                    message.success('已撤销');
                    loadField();
                  })
                "
              >
                撤销
              </Button>
            </Space>
          </template>
        </template>
      </Table>
    </Tabs.TabPane>
  </Tabs>
  <WorkflowDecision ref="decision" @changed="reloadActive" />
  <WorkflowDrawer ref="drawer" @changed="reloadActive" />

  <Modal v-model:open="otModal" title="提交加班申请" @ok="submitOt">
    <Form layout="vertical">
      <Form.Item label="加班日期" required>
        <DatePicker.RangePicker
          v-model:value="otForm.dateRange"
          allow-clear
          class="w-full"
          :placeholder="['开始日期', '结束日期']"
          @panel-change="onOtPanelChange"
        >
          <template #dateRender="{ current }">
            <div class="hr-day-cell ant-picker-cell-inner">
              <span>{{ current.date() }}</span>
              <span
                v-if="markOf(current) === 'rest'"
                class="hr-day-mark is-rest"
                >休</span>
              <span
                v-else-if="markOf(current) === 'work'"
                class="hr-day-mark is-work"
                >班</span>
            </div>
          </template>
        </DatePicker.RangePicker>
        <div class="mt-1 text-xs text-slate-500">
          可选连续多天（如节假日），每天各生成一条申请
        </div>
      </Form.Item>
      <Form.Item label="开始时间" required>
        <TimePicker
          v-model:value="otForm.startTime"
          class="w-full"
          format="HH:mm"
        />
      </Form.Item>
      <Form.Item label="结束时间" required>
        <TimePicker
          v-model:value="otForm.endTime"
          class="w-full"
          format="HH:mm"
        />
      </Form.Item>
      <Form.Item label="时长(小时)" required>
        <InputNumber
          v-model:value="otForm.hours"
          :disabled="true"
          class="w-full"
          placeholder="根据起止时间自动计算"
        />
        <div class="mt-1 text-xs text-slate-500">
          由开始/结束时间自动计算，无需手工填写
        </div>
      </Form.Item>
      <Form.Item label="原因" required>
        <Input.TextArea v-model:value="otForm.reason" :rows="3" />
      </Form.Item>
    </Form>
  </Modal>

  <Modal
    v-model:open="appealModal"
    title="提交补卡申请"
    width="560px"
    @ok="submitAppeal"
  >
    <Form layout="vertical">
      <Form.Item label="补卡日期" required>
        <DatePicker v-model:value="appealForm.attendDate" class="w-full" />
      </Form.Item>
      <Form.Item label="原状态">
        <Select
          v-model:value="appealForm.fromStatus"
          allow-clear
          class="w-full"
        >
          <Select.Option
            v-for="(label, val) in ATTENDANCE_STATUS_MAP"
            :key="val"
            :value="Number(val)"
          >
            {{ label }}
          </Select.Option>
        </Select>
      </Form.Item>
      <Form.Item label="目标状态" required>
        <Select v-model:value="appealForm.toStatus" class="w-full">
          <Select.Option
            v-for="(label, val) in ATTENDANCE_STATUS_MAP"
            :key="val"
            :value="Number(val)"
          >
            {{ label }}
          </Select.Option>
        </Select>
      </Form.Item>
      <Form.Item label="补上班时间">
        <TimePicker v-model:value="appealForm.checkIn" class="w-full" />
      </Form.Item>
      <Form.Item label="补下班时间">
        <TimePicker v-model:value="appealForm.checkOut" class="w-full" />
      </Form.Item>
      <Form.Item label="原因" required>
        <Input.TextArea v-model:value="appealForm.reason" :rows="3" />
      </Form.Item>
    </Form>
  </Modal>

  <Modal v-model:open="fieldModal" title="提交外勤申请" @ok="submitField">
    <Form layout="vertical">
      <Form.Item label="日期" required>
        <DatePicker v-model:value="fieldForm.workDate" class="w-full" />
      </Form.Item>
      <Form.Item label="地点" required>
        <Input v-model:value="fieldForm.location" />
      </Form.Item>
      <Form.Item label="原因" required>
        <Input.TextArea v-model:value="fieldForm.reason" :rows="3" />
      </Form.Item>
    </Form>
  </Modal>
</template>
