<script lang="ts" setup>
import type { EmployeeVO } from '#/api/hr';

import { computed, onMounted, reactive, ref } from 'vue';

import { Page } from '@vben/common-ui';

import {
  Button,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Select,
  Table,
  Tag,
} from 'ant-design-vue';
import dayjs from 'dayjs';

import { fetchAllEmployees } from '#/api/hr';
import {
  createGroup,
  createShift,
  deleteGroup,
  generateSchedules,
  listGroups,
  listMembers,
  listSchedules,
  listShifts,
  setMembers,
} from '#/api/hr/attendance-group';
import { confirmBatchAction, toCheckedIds } from '#/views/hr/batch-action';
import { mapLabel, SCHEDULE_DAY_TYPE_MAP } from '#/views/hr/constants';
import { ROLE_NAME_MAP } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';
import { useHrTableSelection } from '#/views/hr/use-hr-table-selection';

import '#/views/hr/hr-common.css';

const groups = ref<any[]>([]);
const shifts = ref<any[]>([]);
const schedules = ref<any[]>([]);
const schedulePag = reactive({ current: 1, pageSize: 10, total: 0 });
const selectedId = ref<null | number>(null);
const year = ref(dayjs().year());
const month = ref(dayjs().month() + 1);
const newName = ref('');
const newShiftId = ref<number | undefined>(undefined);
const loadingGroups = ref(false);
const loadingSchedules = ref(false);
const generatingId = ref<null | number>(null);
const { checkedCount, checkedKeys, clearChecked, rowSelection } =
  useHrTableSelection();

const employeeCatalog = ref<EmployeeVO[]>([]);
const employeeOptions = computed(() =>
  employeeCatalog.value.map((e) => {
    const role = e.roleCode ? ROLE_NAME_MAP[e.roleCode] || e.roleCode : '';
    const pos = e.positionName || '';
    const extra = [role, pos].filter(Boolean).join(' / ');
    return {
      label: extra
        ? `${e.name}（${e.empNo}）· ${extra}`
        : `${e.name}（${e.empNo}）`,
      value: e.id,
    };
  }),
);
const rolePick = ref<string[]>([]);
const positionPick = ref<number[]>([]);
const roleOptions = computed(() => {
  const codes = new Set<string>();
  for (const e of employeeCatalog.value) {
    if (e.roleCode) codes.add(e.roleCode);
  }
  return [...codes]
    .sort()
    .map((code) => ({ label: ROLE_NAME_MAP[code] || code, value: code }));
});
const positionOptions = computed(() => {
  const map = new Map<number, string>();
  for (const e of employeeCatalog.value) {
    if (e.positionId != null) {
      map.set(e.positionId, e.positionName || `岗位#${e.positionId}`);
    }
  }
  return [...map.entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'))
    .map(([value, label]) => ({ label, value }));
});
const memberOpen = ref(false);
const memberGroupId = ref<null | number>(null);
const memberGroupName = ref('');
const memberIds = ref<number[]>([]);
const memberLoading = ref(false);
const memberSaving = ref(false);
const memberCountMap = ref<Record<number, number>>({});

const shiftForm = reactive({
  shiftName: '',
  startTime: '09:00',
  endTime: '18:00',
});
const creatingShift = ref(false);

/** 防止快速切换考勤组时，旧请求回写覆盖新数据 */
let scheduleReqSeq = 0;

const selectedGroupName = computed(() => {
  const g = groups.value.find((item) => item.id === selectedId.value);
  return g?.groupName ? String(g.groupName) : '';
});

const scheduleTableKey = computed(
  () => `sched-${selectedId.value ?? 0}-${year.value}-${month.value}`,
);

const shiftOptions = computed(() =>
  shifts.value.map((s) => ({
    label: shiftLabel(s),
    value: s.id,
  })),
);

function shiftLabel(s: any) {
  const name = s?.shiftName || s?.name || `班次#${s?.id ?? '-'}`;
  const start = String(s?.startTime || s?.startHm || '').slice(0, 5);
  const end = String(s?.endTime || s?.endHm || '').slice(0, 5);
  const time = start && end ? ` ${start}-${end}` : '';
  return `${name}${time}`;
}

function shiftNameById(id?: null | number) {
  if (id == null) return '-';
  const s = shifts.value.find((item) => item.id === id);
  return s ? shiftLabel(s) : String(id);
}

function normalizeMemberIds(raw: unknown): number[] {
  if (!raw) return [];
  const source = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any).employeeIds)
      ? (raw as any).employeeIds
      : Array.isArray((raw as any).data)
        ? (raw as any).data
        : [];
  return source
    .map((item: any) => {
      if (typeof item === 'number') return item;
      if (typeof item === 'string' && Number.isFinite(Number(item))) {
        return Number(item);
      }
      if (item && typeof item === 'object') {
        return Number(item.employeeId ?? item.id);
      }
      return Number.NaN;
    })
    .filter((n: number) => !Number.isNaN(n));
}

function memberCountOf(record: any) {
  if (memberCountMap.value[record.id] != null) {
    return memberCountMap.value[record.id];
  }
  if (record.memberCount != null) return Number(record.memberCount);
  if (Array.isArray(record.memberIds)) return record.memberIds.length;
  if (Array.isArray(record.members)) return record.members.length;
  return undefined;
}

async function loadEmployees() {
  if (employeeCatalog.value.length > 0) return;
  const emps = await fetchAllEmployees();
  employeeCatalog.value = emps.filter((e) => e.status !== 3);
}

function mergeMemberIds(ids: number[]) {
  const next = new Set(memberIds.value);
  for (const id of ids) {
    if (id != null && !Number.isNaN(Number(id))) next.add(Number(id));
  }
  memberIds.value = [...next];
}

function addMembersByRoles() {
  if (rolePick.value.length === 0) {
    message.warning('请先选择角色');
    return;
  }
  const picked = new Set(rolePick.value);
  const ids = employeeCatalog.value
    .filter((e) => e.roleCode && picked.has(e.roleCode))
    .map((e) => e.id);
  if (ids.length === 0) {
    message.info('所选角色下暂无在职员工');
    return;
  }
  mergeMemberIds(ids);
  message.success(`已按角色加入 ${ids.length} 人`);
}

function addMembersByPositions() {
  if (positionPick.value.length === 0) {
    message.warning('请先选择岗位');
    return;
  }
  const picked = new Set(positionPick.value);
  const ids = employeeCatalog.value
    .filter((e) => e.positionId != null && picked.has(e.positionId))
    .map((e) => e.id);
  if (ids.length === 0) {
    message.info('所选岗位下暂无在职员工');
    return;
  }
  mergeMemberIds(ids);
  message.success(`已按岗位加入 ${ids.length} 人`);
}

async function loadMemberCounts(groupList: any[]) {
  const next: Record<number, number> = { ...memberCountMap.value };
  await Promise.all(
    groupList.map(async (g) => {
      if (g?.id == null) return;
      if (g.memberCount != null) {
        next[g.id] = Number(g.memberCount);
        return;
      }
      if (Array.isArray(g.memberIds)) {
        next[g.id] = g.memberIds.length;
        return;
      }
      try {
        next[g.id] = normalizeMemberIds(await listMembers(g.id)).length;
      } catch {
        /* 列表仍可展示，人数稍后点「成员」再刷新 */
      }
    }),
  );
  memberCountMap.value = next;
}

async function load() {
  loadingGroups.value = true;
  try {
    groups.value = (await listGroups()) as any[];
    shifts.value = (await listShifts()) as any[];
    if (newShiftId.value == null && shifts.value[0]?.id) {
      newShiftId.value = shifts.value[0].id;
    }
    void loadMemberCounts(groups.value);
  } catch (error: any) {
    message.error(error?.message || error?.msg || '加载考勤组失败');
  } finally {
    loadingGroups.value = false;
  }
}

async function addShift() {
  const name = shiftForm.shiftName.trim();
  const start = shiftForm.startTime.trim();
  const end = shiftForm.endTime.trim();
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
  if (!name) {
    message.warning('请输入班次名称');
    return;
  }
  if (!timeRe.test(start) || !timeRe.test(end)) {
    message.warning('请填写正确的上下班时间，例如 09:00');
    return;
  }
  creatingShift.value = true;
  try {
    await createShift({
      shiftName: name,
      name,
      startTime: start.length === 5 ? `${start}:00` : start,
      endTime: end.length === 5 ? `${end}:00` : end,
    });
    shiftForm.shiftName = '';
    message.success('已创建班次');
    shifts.value = (await listShifts()) as any[];
    if (newShiftId.value == null && shifts.value[0]?.id) {
      newShiftId.value = shifts.value[0].id;
    }
  } catch (error: any) {
    message.error(error?.message || error?.msg || '创建班次失败');
  } finally {
    creatingShift.value = false;
  }
}

async function addGroup() {
  if (!newName.value.trim()) {
    message.warning('请输入考勤组名称');
    return;
  }
  const shiftId = newShiftId.value ?? shifts.value[0]?.id;
  if (!shiftId) {
    message.warning('请先配置班次后再新建考勤组');
    return;
  }
  try {
    await createGroup({
      defaultShiftId: shiftId,
      groupName: newName.value.trim(),
      status: 1,
    });
    newName.value = '';
    message.success('已创建');
    await load();
  } catch (error: any) {
    message.error(error?.message || error?.msg || '创建失败');
  }
}

async function openMembers(record: any) {
  memberGroupId.value = record.id;
  memberGroupName.value = record.groupName ? String(record.groupName) : '';
  memberOpen.value = true;
  memberLoading.value = true;
  memberIds.value = [];
  rolePick.value = [];
  positionPick.value = [];
  try {
    await loadEmployees();
    const ids = normalizeMemberIds(await listMembers(record.id));
    memberIds.value = ids;
    memberCountMap.value = { ...memberCountMap.value, [record.id]: ids.length };
  } catch (error: any) {
    message.error(error?.message || error?.msg || '加载成员失败');
  } finally {
    memberLoading.value = false;
  }
}

async function saveMembers() {
  if (!memberGroupId.value) {
    message.warning('未选择考勤组');
    return Promise.reject(new Error('no group'));
  }
  memberSaving.value = true;
  try {
    await setMembers(memberGroupId.value, memberIds.value);
    memberCountMap.value = {
      ...memberCountMap.value,
      [memberGroupId.value]: memberIds.value.length,
    };
    message.success('已保存成员');
    memberOpen.value = false;
  } catch (error: any) {
    message.error(error?.message || error?.msg || '保存成员失败');
    throw error;
  } finally {
    memberSaving.value = false;
  }
}

async function selectGroup(id: number) {
  if (loadingSchedules.value && selectedId.value === id) return;
  selectedId.value = id;
  const seq = ++scheduleReqSeq;
  loadingSchedules.value = true;
  schedules.value = [];
  schedulePag.current = 1;
  schedulePag.total = 0;
  try {
    const from = dayjs(`${year.value}-${month.value}-01`).format('YYYY-MM-DD');
    const to = dayjs(from).endOf('month').format('YYYY-MM-DD');
    const rows = (await listSchedules(id, from, to)) as any[];
    if (seq !== scheduleReqSeq) return;
    schedules.value = Array.isArray(rows) ? rows : [];
    schedulePag.total = schedules.value.length;
  } catch (error: any) {
    if (seq !== scheduleReqSeq) return;
    schedules.value = [];
    schedulePag.total = 0;
    message.error(error?.message || error?.msg || '加载排班失败');
  } finally {
    if (seq === scheduleReqSeq) {
      loadingSchedules.value = false;
    }
  }
}

async function genForGroup(id: number) {
  if (generatingId.value != null) return;
  generatingId.value = id;
  try {
    await generateSchedules(id, year.value, month.value);
    message.success(
      `已为「${groups.value.find((g) => g.id === id)?.groupName ?? id}」生成 ${year.value}-${month.value} 排班`,
    );
    await selectGroup(id);
  } catch (error: any) {
    message.error(error?.message || error?.msg || '生成排班失败');
  } finally {
    generatingId.value = null;
  }
}

async function genSelected() {
  if (!selectedId.value) {
    message.warning('请先点击「查看排班」选中一个考勤组');
    return;
  }
  await genForGroup(selectedId.value);
}

function batchGenerate() {
  const y = year.value;
  const m = month.value;
  confirmBatchAction({
    title: '批量生成排班',
    content: `确认为选中的 ${checkedCount.value} 个考勤组生成 ${y}-${m} 排班？`,
    ids: toCheckedIds(checkedKeys.value),
    run: (id) => generateSchedules(id, y, m),
    onDone: async () => {
      clearChecked();
      if (selectedId.value) {
        await selectGroup(selectedId.value);
      }
    },
  });
}

function batchDelete() {
  const ids = toCheckedIds(checkedKeys.value);
  confirmBatchAction({
    title: '批量删除考勤组',
    content: `确认删除选中的 ${ids.length} 个考勤组？`,
    ids,
    run: (id) => deleteGroup(id),
    onDone: async () => {
      if (selectedId.value && ids.includes(selectedId.value)) {
        selectedId.value = null;
        schedules.value = [];
      }
      clearChecked();
      await load();
    },
  });
}

function scheduleRowKey(record: any) {
  return record?.id ?? `${record?.groupId ?? ''}-${record?.workDate ?? ''}`;
}

onMounted(load);
</script>

<template>
  <Page title="考勤组排班">
    <div class="hr-toolbar">
      <Input
        v-model:value="newName"
        class="hr-w-md"
        placeholder="新考勤组名称"
      />
      <Select
        v-model:value="newShiftId"
        :options="shiftOptions"
        :popup-match-select-width="false"
        allow-clear
        class="w-48"
        placeholder="默认班次"
        popup-class-name="hr-filter-select-dropdown"
      />
      <Button type="primary" @click="addGroup">新建考勤组</Button>
      <InputNumber v-model:value="year" :min="2024" class="hr-w-xs" />
      <InputNumber v-model:value="month" :max="12" :min="1" class="hr-w-xs" />
      <Button
        :disabled="!selectedId || generatingId != null"
        :loading="generatingId === selectedId"
        type="primary"
        ghost
        @click="genSelected"
      >
        为当前组生成排班
      </Button>
      <Button :disabled="checkedCount === 0" @click="batchGenerate">
        批量生成排班
      </Button>
      <Button danger :disabled="checkedCount === 0" @click="batchDelete">
        批量删除
      </Button>
      <Tag v-if="selectedId" color="processing">
        当前：{{ selectedGroupName || selectedId }} · {{ year }}-{{ month }}
      </Tag>
      <Tag v-if="checkedCount > 0" color="blue">已勾选 {{ checkedCount }}</Tag>
      <Button v-if="checkedCount > 0" size="small" @click="clearChecked">
        取消选择
      </Button>
    </div>

    <div class="hr-toolbar">
      <Input
        v-model:value="shiftForm.shiftName"
        class="hr-w-md"
        placeholder="班次名称"
      />
      <Input
        v-model:value="shiftForm.startTime"
        class="hr-w-sm"
        placeholder="上班 09:00"
      />
      <Input
        v-model:value="shiftForm.endTime"
        class="hr-w-sm"
        placeholder="下班 18:00"
      />
      <Button :loading="creatingShift" @click="addShift">新建班次</Button>
      <Tag v-for="s in shifts" :key="s.id" color="default">
        {{ shiftLabel(s) }}
      </Tag>
      <span v-if="shifts.length === 0" class="text-sm text-gray-500">
        暂无班次，请先新建后再创建考勤组
      </span>
    </div>

    <Table
      :columns="[
        { title: 'ID', dataIndex: 'id', width: 80 },
        { title: '名称', dataIndex: 'groupName' },
        { title: '默认班次', key: 'defaultShift', width: 180 },
        { title: '成员', key: 'memberCount', width: 80 },
        { title: '操作', key: 'a', width: 280 },
      ]"
      :data-source="groups"
      :loading="loadingGroups"
      :pagination="false"
      :row-selection="rowSelection"
      class="mb-4"
      row-key="id"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'defaultShift'">
          {{ shiftNameById(record.defaultShiftId) }}
        </template>
        <template v-else-if="column.key === 'memberCount'">
          {{ memberCountOf(record) ?? '-' }}
        </template>
        <div v-else-if="column.key === 'a'" class="flex gap-1">
          <Button size="small" type="link" @click="openMembers(record)">
            成员
          </Button>
          <Button
            size="small"
            type="link"
            :loading="loadingSchedules && selectedId === record.id"
            @click="selectGroup(record.id)"
          >
            查看排班
          </Button>
          <Button
            size="small"
            type="link"
            :loading="generatingId === record.id"
            :disabled="generatingId != null && generatingId !== record.id"
            @click="genForGroup(record.id)"
          >
            生成排班
          </Button>
        </div>
      </template>
    </Table>

    <div v-if="selectedId" class="mb-2 text-sm text-gray-500">
      「{{ selectedGroupName || selectedId }}」在 {{ year }}-{{ month }} 的排班
      <span v-if="!loadingSchedules && schedules.length === 0">
        （暂无数据，请点该行「生成排班」）
      </span>
    </div>

    <Table
      v-if="selectedId"
      :key="scheduleTableKey"
      :columns="[
        { title: '日期', dataIndex: 'workDate' },
        { title: '类型', dataIndex: 'dayType', key: 'dayType' },
        { title: '班次ID', dataIndex: 'shiftId' },
      ]"
      :data-source="schedules"
      :loading="loadingSchedules"
      :pagination="
        hrTablePagination(schedulePag, {
          onChange: (page: number, pageSize: number) => {
            schedulePag.current = page;
            schedulePag.pageSize = pageSize;
          },
        })
      "
      :row-key="scheduleRowKey"
      size="small"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'dayType'">
          <Tag :color="record.dayType === 'OFF' ? 'default' : 'processing'">
            {{ mapLabel(SCHEDULE_DAY_TYPE_MAP, record.dayType) }}
          </Tag>
        </template>
      </template>
    </Table>

    <Modal
      v-model:open="memberOpen"
      :confirm-loading="memberSaving"
      :title="`考勤组成员${memberGroupName ? ` · ${memberGroupName}` : ''}`"
      destroy-on-close
      ok-text="保存"
      width="640px"
      @ok="saveMembers"
    >
      <p class="mb-3 text-xs text-gray-500">
        可按角色 / 岗位批量加入，再微调人员；同一员工只会保留在一个考勤组。
      </p>
      <Form layout="vertical" class="mt-2">
        <Form.Item label="按角色加入">
          <div class="flex flex-wrap gap-2">
            <Select
              v-model:value="rolePick"
              :loading="memberLoading"
              :options="roleOptions"
              :popup-match-select-width="false"
              class="min-w-0 flex-1"
              mode="multiple"
              option-filter-prop="label"
              placeholder="选择角色，如普通员工、业务经理"
              popup-class-name="hr-filter-select-dropdown"
              show-search
            />
            <Button @click="addMembersByRoles">加入</Button>
          </div>
        </Form.Item>
        <Form.Item label="按岗位加入">
          <div class="flex flex-wrap gap-2">
            <Select
              v-model:value="positionPick"
              :loading="memberLoading"
              :options="positionOptions"
              :popup-match-select-width="false"
              class="min-w-0 flex-1"
              mode="multiple"
              option-filter-prop="label"
              placeholder="选择岗位"
              popup-class-name="hr-filter-select-dropdown"
              show-search
            />
            <Button @click="addMembersByPositions">加入</Button>
          </div>
        </Form.Item>
        <Form.Item :label="`成员名单（已选 ${memberIds.length} 人）`" required>
          <Select
            v-model:value="memberIds"
            :loading="memberLoading"
            :options="employeeOptions"
            :popup-match-select-width="false"
            class="w-full"
            mode="multiple"
            option-filter-prop="label"
            placeholder="也可直接搜索勾选员工"
            popup-class-name="hr-filter-select-dropdown"
            show-search
          />
        </Form.Item>
      </Form>
    </Modal>
  </Page>
</template>
