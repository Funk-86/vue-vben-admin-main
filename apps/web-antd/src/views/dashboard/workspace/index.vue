<script lang="ts" setup>
import type { WorkbenchQuickNavItem } from '@vben/common-ui';

import type { DashboardStats } from '#/api/hr/dashboard';
import type { TaskTodoStatsVO, TaskVO } from '#/api/hr/task';
import type { WfTodoVO } from '#/api/hr/workflow';

import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';

import { WorkbenchHeader, WorkbenchQuickNav } from '@vben/common-ui';
import { preferences } from '@vben/preferences';
import { useUserStore } from '@vben/stores';

import {
  Card,
  Col,
  Empty,
  List,
  Progress,
  Row,
  Spin,
  Statistic,
  Tabs,
  Tag,
} from 'ant-design-vue';
import dayjs from 'dayjs';

import { getDashboardStats, getMyTaskStats, getMyTodoTasks } from '#/api/hr';
import { getWorkflowTodos } from '#/api/hr/workflow';
import {
  TASK_ASSIGNEE_STATUS_MAP,
  TASK_PRIORITY_MAP,
} from '#/views/hr/constants';
import {
  hasAnyRole,
  isPureSuperAdmin,
  ROLE_ALL,
  ROLE_HR_COMP,
  ROLE_HR_STAFF,
  ROLE_MANAGER_UP,
  ROLE_NAME_MAP,
} from '#/views/hr/roles';
import {
  formatTime,
  pendingCount,
  refreshPendingCount,
  useRefreshOnReturn,
} from '#/views/hr/todo/workflow-state';

import AttendanceCalendar from './AttendanceCalendar.vue';

const userStore = useUserStore();
const router = useRouter();

const loading = ref(false);
const stats = ref<DashboardStats>();
const approvals = ref<WfTodoVO[]>([]);
const taskStats = ref<TaskTodoStatsVO>({ overdueCount: 0, todoCount: 0 });
const todoTasks = ref<TaskVO[]>([]);

const userRoles = computed(() => userStore.userInfo?.roles ?? []);

/** 关联员工档案的账号才有「我的任务」 */
const showTaskPanel = computed(() => !isPureSuperAdmin(userRoles.value));

const showCalendar = computed(() => !isPureSuperAdmin(userRoles.value));

const showManagerStats = computed(() =>
  hasAnyRole(userRoles.value, ROLE_MANAGER_UP),
);

const showHrStats = computed(() => hasAnyRole(userRoles.value, ROLE_HR_STAFF));

const roleLabels = computed(() =>
  userRoles.value.map((role) => ROLE_NAME_MAP[role] ?? role).join('、'),
);

const greeting = computed(() => {
  const hour = dayjs().hour();
  if (hour < 12) return '上午好';
  if (hour < 18) return '下午好';
  return '晚上好';
});

const recentTodos = computed(() => todoTasks.value.slice(0, 5));

const approvalCount = computed(() =>
  showManagerStats.value ? pendingCount.value : 0,
);
const totalTodos = computed(
  () => taskStats.value.todoCount + approvalCount.value,
);
const selectedTodo = ref<'approval' | 'task'>();
const currentTodo = computed(() => {
  if (!showManagerStats.value) return 'task';
  if (!showTaskPanel.value) return 'approval';
  return selectedTodo.value ?? (approvalCount.value > 0 ? 'approval' : 'task');
});
const headerStats = computed(() => [
  { label: '待办', value: String(totalTodos.value) },
  { label: '项目', value: String(stats.value?.projectCount ?? 0) },
  { label: '团队', value: String(stats.value?.teamCount ?? 0) },
]);

const statCards = computed(() => {
  const data = stats.value;
  return [
    {
      color: '#ff4d4f',
      show: showTaskPanel.value && showManagerStats.value,
      title: '逾期任务',
      value: taskStats.value.overdueCount,
    },
    {
      color: '#1677ff',
      show: showManagerStats.value,
      title: '在职员工',
      value: data?.employeeCount ?? 0,
    },
    {
      color: '#52c41a',
      show: showHrStats.value,
      title: '部门数量',
      value: data?.departmentCount ?? 0,
    },
    {
      color: '#13c2c2',
      show: showManagerStats.value,
      title: '本月新入职',
      value: data?.newHiresThisMonth ?? 0,
    },
    {
      color: '#eb2f96',
      show: hasAnyRole(userRoles.value, ROLE_HR_COMP),
      title: '本月待发薪资',
      value: data?.pendingSalaryCount ?? 0,
    },
  ].filter((item) => item.show);
});

const quickNavItems = computed<WorkbenchQuickNavItem[]>(() => {
  const roles = userRoles.value;
  const items: Array<WorkbenchQuickNavItem & { roles: string[] }> = [
    {
      color: '#fa541c',
      icon: 'lucide:list-todo',
      roles: ROLE_ALL,
      title: '任务管理',
      url: '/hr/task',
    },
    {
      color: '#1677ff',
      icon: 'lucide:git-branch',
      roles: ROLE_HR_STAFF,
      title: '部门管理',
      url: '/hr/department',
    },
    {
      color: '#2f54eb',
      icon: 'lucide:briefcase',
      roles: ROLE_HR_STAFF,
      title: '岗位管理',
      url: '/hr/position',
    },
    {
      color: '#52c41a',
      icon: 'lucide:users',
      roles: ROLE_MANAGER_UP,
      title: '员工管理',
      url: '/hr/employee',
    },
    {
      color: '#13c2c2',
      icon: 'lucide:clock',
      roles: ROLE_ALL,
      title: '考勤管理',
      url: '/hr/attendance',
    },
    {
      color: '#fa8c16',
      icon: 'lucide:calendar-off',
      roles: ROLE_ALL,
      title: '请假管理',
      url: '/hr/leave',
    },
    {
      color: '#eb2f96',
      icon: 'lucide:wallet',
      roles: ROLE_HR_STAFF,
      title: '薪资管理',
      url: '/hr/salary',
    },
    {
      color: '#2f54eb',
      icon: 'lucide:file-text',
      roles: ROLE_ALL,
      title: '文档管理',
      url: '/hr/document',
    },
  ];
  return items.filter((item) => hasAnyRole(roles, item.roles));
});

function priorityColor(priority?: number) {
  if (priority === 3) return 'red';
  if (priority === 1) return 'default';
  return 'blue';
}

function progressColor(percent: number) {
  if (percent >= 100) return '#52c41a';
  if (percent >= 70) return '#1677ff';
  if (percent >= 30) return '#faad14';
  return '#ff4d4f';
}

async function loadTaskPanel() {
  if (!showTaskPanel.value) {
    taskStats.value = { overdueCount: 0, todoCount: 0 };
    todoTasks.value = [];
    return;
  }
  try {
    const [statsRes, todos] = await Promise.all([
      getMyTaskStats(),
      getMyTodoTasks(),
    ]);
    taskStats.value = {
      overdueCount: statsRes?.overdueCount ?? 0,
      todoCount: statsRes?.todoCount ?? 0,
    };
    todoTasks.value = todos ?? [];
  } catch {
    taskStats.value = { overdueCount: 0, todoCount: 0 };
    todoTasks.value = [];
  }
}

async function loadStats() {
  loading.value = true;
  try {
    const [dashboard] = await Promise.all([
      getDashboardStats(),
      loadTaskPanel(),
    ]);
    stats.value = dashboard;
  } finally {
    loading.value = false;
  }
}

function navTo(item: WorkbenchQuickNavItem) {
  if (item.url?.startsWith('/')) {
    router.push(item.url);
  }
}

let approvalRequest = 0;
async function loadApprovals() {
  if (!showManagerStats.value) return;
  const request = ++approvalRequest;
  const page = await getWorkflowTodos({
    pageNum: 1,
    pageSize: 5,
    scope: 'pending',
  });
  if (request === approvalRequest) approvals.value = page.records || [];
}
watch(pendingCount, () => void loadApprovals());

function selectTodo(value: number | string) {
  if (value === 'approval' || value === 'task') selectedTodo.value = value;
}

useRefreshOnReturn(() =>
  Promise.all([loadApprovals(), refreshPendingCount(), loadStats()]),
);
onMounted(() => {
  void loadStats();
  void loadApprovals();
  void refreshPendingCount();
});
</script>

<template>
  <div class="p-5">
    <WorkbenchHeader
      :avatar="userStore.userInfo?.avatar || preferences.app.defaultAvatar"
    >
      <template #title>
        {{ greeting }}，{{
          userStore.userInfo?.realName || '用户'
        }}，欢迎使用人和云枢企业人事协同管理系统
      </template>
      <template #description>
        <span v-if="roleLabels">当前角色：{{ roleLabels }}</span>
        <span v-else>尚未分配角色</span>
        · 今日 {{ dayjs().format('YYYY-MM-DD dddd') }}
      </template>
      <template #actions>
        <div
          v-for="(item, index) in headerStats"
          :key="item.label"
          class="flex flex-col justify-center text-right"
          :class="
            index === 0
              ? ''
              : index === headerStats.length - 1
                ? 'ml-12 mr-4 md:ml-16 md:mr-10'
                : 'mx-12 md:mx-16'
          "
        >
          <span class="text-foreground/80">{{ item.label }}</span>
          <span class="text-2xl">{{ item.value }}</span>
        </div>
      </template>
    </WorkbenchHeader>

    <Spin :spinning="loading">
      <div
        v-if="statCards.length"
        class="mt-4 grid gap-4"
        style="grid-template-columns: repeat(auto-fit, minmax(150px, 1fr))"
      >
        <Card
          v-for="item in statCards"
          :key="item.title"
          :body-style="{ padding: '20px' }"
          class="h-full"
        >
          <Statistic
            :title="item.title"
            :value="item.value"
            :value-style="{ color: item.color, fontWeight: 600 }"
          />
        </Card>
      </div>

      <Row :gutter="16" class="mt-4">
        <Col :lg="14" :xs="24">
          <Card v-if="showTaskPanel || showManagerStats" title="我的待办">
            <template #extra>
              <span
                v-if="!showManagerStats && taskStats.overdueCount > 0"
                class="mr-3 text-sm text-red-500"
              >
                逾期 {{ taskStats.overdueCount }} 项
              </span>
              <RouterLink v-if="currentTodo === 'approval'" to="/hr/todo">
                进入审批中心 →
              </RouterLink>
              <RouterLink v-else to="/hr/task">全部任务 →</RouterLink>
            </template>
            <Tabs
              v-if="showTaskPanel && showManagerStats"
              :active-key="currentTodo"
              size="small"
              @change="selectTodo"
            >
              <Tabs.TabPane
                key="approval"
                :tab="`待我审批 (${approvalCount})`"
              />
              <Tabs.TabPane
                key="task"
                :tab="`项目任务 (${taskStats.todoCount})`"
              />
            </Tabs>
            <template v-if="currentTodo === 'approval'">
              <List
                v-if="approvals.length"
                item-layout="horizontal"
                :data-source="approvals"
              >
                <template #renderItem="{ item }">
                  <List.Item>
                    <List.Item.Meta
                      :title="
                        [item.subjectName, item.title]
                          .filter(Boolean)
                          .join(' · ')
                      "
                      :description="
                        [
                          item.nodeCode === 'MANAGER'
                            ? '直属上级初审'
                            : '人事终审',
                          formatTime(item.createdAt),
                        ].join(' · ')
                      "
                    />
                    <RouterLink :to="item.link">查看申请</RouterLink>
                  </List.Item>
                </template>
              </List>
              <Empty v-else description="暂无待审批事项" />
            </template>
            <template v-else>
              <template v-if="recentTodos.length">
                <List item-layout="horizontal" :data-source="recentTodos">
                  <template #renderItem="{ item }">
                    <List.Item>
                      <List.Item.Meta>
                        <template #title>
                          <div class="flex flex-wrap items-center gap-2">
                            <span>{{ item.title }}</span>
                            <Tag v-if="item.overdue" color="error"> 逾期 </Tag>
                            <Tag :color="priorityColor(item.priority)">
                              {{
                                TASK_PRIORITY_MAP[item.priority ?? 2] ?? '中'
                              }}
                            </Tag>
                            <Tag>
                              {{
                                TASK_ASSIGNEE_STATUS_MAP[item.myStatus ?? 0] ??
                                '待接收'
                              }}
                            </Tag>
                          </div>
                        </template>
                        <template #description>
                          <span>
                            截止：
                            {{
                              item.dueTime
                                ? dayjs(item.dueTime).format('YYYY-MM-DD HH:mm')
                                : '未设置'
                            }}
                            · 创建人：{{ item.creatorName || '-' }}
                          </span>
                        </template>
                      </List.Item.Meta>
                      <div class="w-28">
                        <Progress
                          :percent="item.myProgress ?? item.progress ?? 0"
                          :stroke-color="
                            progressColor(item.myProgress ?? item.progress ?? 0)
                          "
                          size="small"
                        />
                      </div>
                    </List.Item>
                  </template>
                </List>
              </template>
              <Empty v-else description="暂无待办任务" />
            </template>
          </Card>

          <div v-if="showCalendar" class="mt-4">
            <AttendanceCalendar />
          </div>
        </Col>

        <Col :lg="10" :xs="24">
          <WorkbenchQuickNav
            :items="quickNavItems"
            title="快捷入口"
            @click="navTo"
          />
        </Col>
      </Row>
    </Spin>
  </div>
</template>
