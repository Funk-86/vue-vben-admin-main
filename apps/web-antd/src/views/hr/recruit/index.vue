<script lang="ts" setup>
import type { DepartmentVO, PositionVO } from '#/api/hr';
import type { InterviewReportVO } from '#/api/hr/interview';
import type {
  ApplicationVO,
  CandidateAccountVO,
  JobPostVO,
} from '#/api/hr/recruit';

import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { Page } from '@vben/common-ui';
import { useAccessStore } from '@vben/stores';

import {
  Button,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Select,
  Table,
  Tabs,
  Tag,
  Textarea,
} from 'ant-design-vue';

import { getDepartmentTree, getPositionsByDept } from '#/api/hr';
import {
  createInterview,
  getReport,
  listProctorEvents,
  listRecordings,
} from '#/api/hr/interview';
import {
  createCandidateAccount,
  createInvite,
  createJob,
  decideApplication,
  listApplications,
  listCandidateAccounts,
  listJobs,
  reopenApplication,
  resetCandidatePassword,
  updateCandidateStatus,
  updateJob,
} from '#/api/hr/recruit';
import { ensureVideoDuration } from '#/utils/hr/fix-webm-duration';
import { flattenDepartmentOptions } from '#/views/hr/constants';
import {
  APP_STATUS_COLOR,
  APP_STATUS_LABEL,
  appStatusLabel,
  JOB_STATUS_COLOR,
  jobStatusLabel,
} from '#/views/hr/recruit/status';
import { useHrAccess } from '#/views/hr/roles';
import { hrTablePagination } from '#/views/hr/table-utils';

import '#/views/hr/hr-common.css';

defineOptions({ name: 'HrRecruit' });

const router = useRouter();
const accessStore = useAccessStore();
const { canFeat } = useHrAccess();
const canManage = computed(() => canFeat('feat.recruit.manage'));

const activeTab = ref('jobs');
const jobLoading = ref(false);
const appLoading = ref(false);
const jobs = ref<JobPostVO[]>([]);
const applications = ref<ApplicationVO[]>([]);
const jobTotal = ref(0);
const appTotal = ref(0);
const jobQuery = reactive({
  pageNum: 1,
  pageSize: 10,
  status: undefined as string | undefined,
});
const appQuery = reactive({
  jobPostId: undefined as number | undefined,
  minScore: undefined as number | undefined,
  pageNum: 1,
  pageSize: 10,
  status: undefined as string | undefined,
});

const jobModalOpen = ref(false);
const jobDetailOpen = ref(false);
const jobDetail = ref<JobPostVO | null>(null);
const jobEditingId = ref<null | number>(null);
const jobForm = reactive({
  deptId: undefined as number | undefined,
  jdText: '',
  positionId: undefined as number | undefined,
  title: '',
});
const deptTree = ref<DepartmentVO[]>([]);
const positions = ref<PositionVO[]>([]);
const deptOptions = computed(() => flattenDepartmentOptions(deptTree.value));
const positionOptions = computed(() =>
  positions.value.map((pos) => ({
    label: pos.positionName,
    value: pos.id,
  })),
);

const detailOpen = ref(false);
const detailTitle = ref('');
const detailLoading = ref(false);
const detailReport = ref<InterviewReportVO | null>(null);
const detailProctors = ref<any[]>([]);
const detailRecordings = ref<any[]>([]);

const candidateLoading = ref(false);
const candidates = ref<CandidateAccountVO[]>([]);
const candidateKeyword = ref('');
const candidatePag = reactive({ current: 1, pageSize: 10, total: 0 });
const candidateModalOpen = ref(false);
const candidateForm = reactive({ password: '', username: '' });
const pwdModalOpen = ref(false);
const pwdTarget = ref<CandidateAccountVO | null>(null);
const pwdForm = reactive({ password: '' });

const candidateColumns = [
  { dataIndex: 'username', title: '用户名', width: 160 },
  { dataIndex: 'status', key: 'status', title: '状态', width: 100 },
  { dataIndex: 'createdAt', title: '创建时间', width: 180 },
  { dataIndex: 'lastLogin', title: '最近登录', width: 180 },
  { key: 'action', title: '操作', width: 260 },
];

async function loadCandidates() {
  if (!canManage.value) return;
  candidateLoading.value = true;
  try {
    const res = await listCandidateAccounts(
      candidateKeyword.value.trim() || undefined,
    );
    candidates.value = Array.isArray(res) ? res : [];
    candidatePag.total = candidates.value.length;
    candidatePag.current = 1;
  } finally {
    candidateLoading.value = false;
  }
}

function openCreateCandidate() {
  candidateForm.username = '';
  candidateForm.password = '';
  candidateModalOpen.value = true;
}

async function saveCandidate() {
  if (
    !candidateForm.username.trim() ||
    candidateForm.username.trim().length < 3
  ) {
    message.warning('用户名至少 3 位');
    return;
  }
  if (!candidateForm.password || candidateForm.password.length < 6) {
    message.warning('密码至少 6 位');
    return;
  }
  await createCandidateAccount({
    password: candidateForm.password,
    username: candidateForm.username.trim(),
  });
  message.success('已创建求职者账户');
  candidateModalOpen.value = false;
  await loadCandidates();
}

async function toggleCandidateStatus(row: CandidateAccountVO) {
  const next = row.status === 1 ? 0 : 1;
  await updateCandidateStatus(row.id, next as 0 | 1);
  message.success(next === 1 ? '已启用' : '已禁用');
  await loadCandidates();
}

function openResetPwd(row: CandidateAccountVO) {
  pwdTarget.value = row;
  pwdForm.password = '';
  pwdModalOpen.value = true;
}

async function saveResetPwd() {
  if (!pwdTarget.value) return;
  if (!pwdForm.password || pwdForm.password.length < 6) {
    message.warning('密码至少 6 位');
    return;
  }
  await resetCandidatePassword(pwdTarget.value.id, pwdForm.password);
  message.success('密码已重置');
  pwdModalOpen.value = false;
}
const PROCTOR_LABEL: Record<string, string> = {
  TAB_HIDDEN: '切换标签页',
  WINDOW_BLUR: '窗口失焦',
  CAMERA_OFF: '摄像头关闭',
};

const PROCTOR_DETAIL_LABEL: Record<string, string> = {
  'window blur': '浏览器窗口失去焦点',
  'page hidden': '页面被切换到后台',
  'video muted': '摄像头画面被关闭',
  'video ended': '摄像头画面中断',
};

const DIMENSION_LABEL: Record<string, string> = {
  clarity: '表达清晰度',
  depth: '技术深度',
  structure: '回答结构',
  fit: '岗位匹配度',
};

const statusFilterOptions = Object.entries(APP_STATUS_LABEL).map(
  ([value, label]) => ({
    label,
    value,
  }),
);

const jobColumns = [
  { dataIndex: 'title', title: '招聘标题', width: 200, ellipsis: true },
  { dataIndex: 'deptName', title: '部门', width: 120, ellipsis: true },
  { dataIndex: 'positionName', title: '岗位', width: 160, ellipsis: true },
  { dataIndex: 'status', title: '状态', width: 100 },
  { dataIndex: 'createdAt', title: '创建时间', width: 170 },
  { key: 'action', title: '操作', width: 280 },
];

const appColumns = [
  { dataIndex: 'jobTitle', title: '岗位', ellipsis: true },
  { dataIndex: 'candidateUsername', title: '候选人', width: 120 },
  { dataIndex: 'status', title: '状态', width: 120 },
  { dataIndex: 'totalScore', title: 'AI评分', width: 90 },
  { dataIndex: 'interviewSessionId', title: '会话ID', width: 90 },
  { key: 'action', title: '操作', width: 420 },
];

const proctorColumns = [
  { key: 'eventType', title: '类型', width: 140 },
  { key: 'occurredAt', title: '时间', width: 180 },
  { key: 'detail', title: '详情' },
];

function formatTime(v?: string) {
  if (!v) return '-';
  const s = String(v).trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return d
        .toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
        .slice(0, 19);
    }
  }
  return s.replace('T', ' ').slice(0, 19);
}

function proctorLabel(type?: string) {
  if (!type) return '-';
  return PROCTOR_LABEL[type] ?? type;
}

function proctorDetail(detail?: string) {
  if (!detail) return '—';
  return PROCTOR_DETAIL_LABEL[detail] ?? detail;
}

function formatReportList(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) {
    return value.map(String).filter(Boolean).join('；') || '—';
  }
  if (typeof value === 'string') return value || '—';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function dimensionLabel(key: string) {
  return DIMENSION_LABEL[key] ?? key;
}

function parseMaybeJson(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const s = raw.trim();
  if (!s.startsWith('{') && !s.startsWith('[')) return raw;
  try {
    return JSON.parse(s);
  } catch {
    return raw;
  }
}

/** 合并 structured 字段与 rawJson，便于展示 */
const reportView = computed(() => {
  const r = detailReport.value;
  if (!r) return null;
  const fromRaw = parseMaybeJson(r.rawJson) as null | Record<string, unknown>;
  const base =
    fromRaw && typeof fromRaw === 'object' && !Array.isArray(fromRaw)
      ? fromRaw
      : {};
  return {
    totalScore: r.totalScore ?? (base.totalScore as number | undefined),
    dimensions: (r.dimensions ?? base.dimensions) as
      | Record<string, unknown>
      | undefined,
    strengths: r.strengths ?? base.strengths,
    weaknesses: r.weaknesses ?? base.weaknesses,
    suggestions: r.suggestions ?? base.suggestions,
    highlights: r.highlights ?? base.highlights,
  };
});

const reportDimensions = computed(() => {
  const dims = reportView.value?.dimensions;
  if (!dims || typeof dims !== 'object') return [];
  return Object.entries(dims).map(([key, value]) => ({
    key,
    label: dimensionLabel(key),
    value: String(value ?? '—'),
  }));
});

const reportHighlights = computed(() => {
  const h = reportView.value?.highlights;
  if (!Array.isArray(h)) return [];
  return h
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const o = item as Record<string, unknown>;
      return {
        question: String(o.question ?? '—'),
        answerSummary: String(o.answerSummary ?? o.answer ?? '—'),
        comment: String(o.comment ?? '—'),
      };
    })
    .filter(Boolean) as Array<{
    answerSummary: string;
    comment: string;
    question: string;
  }>;
});

async function loadJobs() {
  jobLoading.value = true;
  try {
    const res = await listJobs();
    jobs.value = Array.isArray(res) ? res : [];
    jobTotal.value = jobs.value.length;
  } finally {
    jobLoading.value = false;
  }
}

async function loadApplications() {
  appLoading.value = true;
  try {
    const res = await listApplications({
      jobPostId: appQuery.jobPostId,
      minScore: appQuery.minScore,
      status: appQuery.status,
    });
    applications.value = Array.isArray(res) ? res : [];
    appTotal.value = applications.value.length;
  } finally {
    appLoading.value = false;
  }
}

async function loadDepts() {
  deptTree.value = await getDepartmentTree();
}

async function loadPositions(deptId?: number) {
  if (!deptId) {
    positions.value = [];
    return;
  }
  positions.value = await getPositionsByDept(deptId);
}

async function onJobDeptChange(value: unknown) {
  const deptId = typeof value === 'number' ? value : undefined;
  jobForm.deptId = deptId;
  jobForm.positionId = undefined;
  await loadPositions(deptId);
}

function openCreateJob() {
  jobEditingId.value = null;
  jobForm.title = '';
  jobForm.jdText = '';
  jobForm.deptId = undefined;
  jobForm.positionId = undefined;
  positions.value = [];
  jobModalOpen.value = true;
}

function openJobDetail(row: JobPostVO) {
  jobDetail.value = row;
  jobDetailOpen.value = true;
}

async function openEditJob(row: JobPostVO) {
  jobEditingId.value = row.id;
  jobForm.title = row.title;
  jobForm.jdText = row.jdText || '';
  jobForm.deptId = row.deptId;
  jobForm.positionId = row.positionId;
  await loadPositions(row.deptId);
  jobModalOpen.value = true;
}

async function saveJob() {
  if (!jobForm.title.trim()) {
    message.warning('请填写岗位标题');
    return;
  }
  if (!jobForm.positionId) {
    message.warning('请选择岗位（录用时自动入职用）');
    return;
  }
  if (jobEditingId.value) {
    await updateJob(jobEditingId.value, {
      jdText: jobForm.jdText,
      positionId: jobForm.positionId,
      title: jobForm.title.trim(),
    });
    message.success('已更新岗位');
  } else {
    await createJob({
      jdText: jobForm.jdText,
      positionId: jobForm.positionId,
      title: jobForm.title.trim(),
    });
    message.success('已创建岗位');
  }
  jobModalOpen.value = false;
  await loadJobs();
}

async function closeJob(row: JobPostVO) {
  await updateJob(row.id, { status: 'CLOSED' });
  message.success('已关闭岗位');
  await loadJobs();
}

function buildRecruitInviteUrl(token: string) {
  const resolved = router.resolve({
    path: '/hr/recruit-mine',
    query: { invite: token },
  });
  if (/^https?:\/\//i.test(resolved.href)) {
    return resolved.href;
  }
  const href = resolved.href.startsWith('/')
    ? resolved.href
    : `/${resolved.href}`;
  return `${location.origin}${href}`;
}

async function genInvite(row: JobPostVO) {
  const invite = await createInvite(row.id);
  const token = String(
    (invite as any)?.token ?? (invite as any)?.data?.token ?? '',
  );
  if (!token) {
    message.error('邀请链接生成失败');
    return;
  }
  const url = buildRecruitInviteUrl(token);
  try {
    await navigator.clipboard.writeText(url);
    message.success('邀请链接已复制');
  } catch {
    Modal.info({ content: url, title: '邀请链接' });
  }
}

async function startInterview(row: ApplicationVO) {
  // 仅进行中的会话复用；仅「已投递」可新建（后端同门禁）
  const reuse =
    !!row.interviewSessionId &&
    ['IN_INTERVIEW', 'PENDING_INTERVIEW'].includes(row.status || '');
  if (reuse) {
    router.push({
      path: '/hr/interview-room',
      query: { id: String(row.interviewSessionId) },
    });
    return;
  }
  if (row.status !== 'APPLIED') {
    message.info(
      row.status === 'REOPEN'
        ? '请先让候选人再次投递后再开启面试'
        : '当前状态不可开启新面试；已结束请先「允许再次面试」',
    );
    return;
  }
  const session = await createInterview({ applicationId: row.id });
  message.success('已开启模拟面试');
  await loadApplications();
  router.push({
    path: '/hr/interview-room',
    query: { id: String(session.id) },
  });
}

async function decide(row: ApplicationVO, decision: 'PASS' | 'REJECT') {
  if (!canDecide(row)) {
    message.info('请先完成面试评分后再做录用决策');
    return;
  }
  const res = await decideApplication(row.id, decision);
  if (decision === 'PASS') {
    const hire = (res as any)?.data ?? res;
    if (hire?.empNo) {
      message.success(
        `已通过并自动入职：工号 ${hire.empNo}，账号 ${hire.username || row.candidateUsername || '-'}，${hire.deptName || ''} / ${hire.positionName || ''}，试用期至 ${hire.probationEnd || '-'}`,
      );
    } else {
      message.success('已通过');
    }
  } else {
    message.success('已淘汰');
  }
  await loadApplications();
}

function canReopen(row: ApplicationVO) {
  return ['PASSED', 'REJECTED', 'SCORED'].includes(row.status || '');
}

function canStartInterview(row: ApplicationVO) {
  return (
    row.status === 'APPLIED' ||
    ['IN_INTERVIEW', 'PENDING_INTERVIEW'].includes(row.status || '')
  );
}

/** 仅「已评分」可录用/淘汰，避免重复入职与跳过面试 */
function canDecide(row: ApplicationVO) {
  return row.status === 'SCORED';
}

async function allowReinterview(row: ApplicationVO) {
  await reopenApplication(row.id);
  message.success('已允许该候选人再次投递 / 再次面试');
  await loadApplications();
}

const detailPlaybackUrls = ref<Record<number, string>>({});

function revokeDetailPlayback() {
  Object.values(detailPlaybackUrls.value).forEach((u) => {
    try {
      URL.revokeObjectURL(u);
    } catch {
      /* ignore */
    }
  });
  detailPlaybackUrls.value = {};
}

function recordingMime(contentType?: null | string, filePath?: null | string) {
  const ct = (contentType || '').toLowerCase();
  if (ct.startsWith('video/')) return ct.split(';')[0]?.trim() || 'video/webm';
  if ((filePath || '').toLowerCase().endsWith('.webm') || ct.includes('webm')) {
    return 'video/webm';
  }
  if ((filePath || '').toLowerCase().endsWith('.mp4') || ct.includes('mp4')) {
    return 'video/mp4';
  }
  return 'video/webm';
}

async function loadDetailPlaybackBlobs(
  sessionId: number,
  list: Array<{ contentType?: string; filePath?: string; id?: number }>,
) {
  revokeDetailPlayback();
  const token = accessStore.accessToken;
  if (!token || !sessionId) return;
  const raw = import.meta.env.VITE_GLOB_API_URL || '/api';
  let base = String(raw).replace(/\/$/, '');
  if (!/^https?:\/\//i.test(base)) {
    base = `${window.location.origin}${base.startsWith('/') ? base : `/${base}`}`;
  }
  const next: Record<number, string> = {};
  let fail = 0;
  let lastErr = '';
  for (const r of list) {
    if (!r?.id) continue;
    const url = `${base}/interviews/${sessionId}/recording/${r.id}/file`;
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        fail += 1;
        lastErr = `HTTP ${res.status}`;
        continue;
      }
      const blob = await res.blob();
      const start = await blob.slice(0, 32).text();
      const head = start.trimStart();
      if (head.startsWith('{') || head.startsWith('[')) {
        fail += 1;
        lastErr = '接口返回了错误信息而非录像';
        continue;
      }
      const mime =
        recordingMime(res.headers.get('content-type'), r.filePath) ||
        recordingMime(r.contentType, r.filePath);
      next[r.id] = URL.createObjectURL(blob.slice(0, blob.size, mime));
    } catch (error: any) {
      fail += 1;
      lastErr = error?.message || '网络异常';
    }
  }
  detailPlaybackUrls.value = next;
  if (fail && Object.keys(next).length === 0) {
    message.warning(
      lastErr
        ? `录像加载失败（${lastErr}）`
        : '录像加载失败，请确认已登录且有权限',
    );
  }
}

async function openDetail(row: ApplicationVO) {
  if (!row.interviewSessionId) {
    message.info('暂无面试会话');
    return;
  }
  detailTitle.value = `${row.candidateUsername || '候选人'} · ${row.jobTitle || ''}`;
  detailOpen.value = true;
  detailLoading.value = true;
  detailReport.value = null;
  detailProctors.value = [];
  detailRecordings.value = [];
  try {
    const [report, proctors, recordings] = await Promise.all([
      getReport(row.interviewSessionId).catch(() => null),
      listProctorEvents(row.interviewSessionId).catch(() => []),
      listRecordings(row.interviewSessionId).catch(() => []),
    ]);
    detailReport.value = (report as InterviewReportVO) || null;
    const p = proctors as any;
    detailProctors.value = Array.isArray(p) ? p : p?.records || [];
    detailRecordings.value = Array.isArray(recordings) ? recordings : [];
    await loadDetailPlaybackBlobs(
      row.interviewSessionId,
      detailRecordings.value,
    );
  } finally {
    detailLoading.value = false;
  }
}

function enterRoom(row: ApplicationVO) {
  if (!row.interviewSessionId) return;
  router.push({
    path: '/hr/interview-room',
    query: { id: String(row.interviewSessionId) },
  });
}

onMounted(async () => {
  await loadDepts();
  await Promise.all([loadJobs(), loadApplications()]);
  if (canManage.value) {
    await loadCandidates();
  }
});

onBeforeUnmount(() => {
  revokeDetailPlayback();
});
</script>

<template>
  <Page description="岗位发布、申请筛选与 AI 模拟面试" title="招聘工作台">
    <Tabs v-model:active-key="activeTab">
      <Tabs.TabPane key="jobs" tab="岗位列表">
        <div class="hr-toolbar">
          <Button v-if="canManage" type="primary" @click="openCreateJob">
            新建岗位
          </Button>
          <Button @click="loadJobs">刷新</Button>
        </div>
        <Table
          :columns="jobColumns"
          :data-source="jobs"
          :loading="jobLoading"
          :pagination="
            hrTablePagination(
              {
                current: jobQuery.pageNum,
                pageSize: jobQuery.pageSize,
                total: jobTotal,
              },
              {
                onChange: (p: number, ps: number) => {
                  jobQuery.pageNum = p;
                  jobQuery.pageSize = ps;
                  loadJobs();
                },
              },
            )
          "
          :scroll="{ x: 1030 }"
          row-key="id"
          table-layout="fixed"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'status'">
              <Tag :color="JOB_STATUS_COLOR[record.status] || 'default'">
                {{ jobStatusLabel(record.status) }}
              </Tag>
            </template>
            <template v-else-if="column.dataIndex === 'createdAt'">
              {{ formatTime(record.createdAt) }}
            </template>
            <template v-else-if="column.key === 'action'">
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  size="small"
                  type="link"
                  @click="openJobDetail(record as JobPostVO)"
                >
                  详情
                </Button>
                <Button
                  v-if="canManage"
                  size="small"
                  type="link"
                  @click="openEditJob(record as JobPostVO)"
                >
                  编辑
                </Button>
                <Button
                  v-if="canManage && record.status !== 'CLOSED'"
                  size="small"
                  type="link"
                  @click="closeJob(record as JobPostVO)"
                >
                  关闭
                </Button>
                <Button
                  v-if="canManage"
                  size="small"
                  type="link"
                  @click="genInvite(record as JobPostVO)"
                >
                  生成邀请链接
                </Button>
              </div>
            </template>
          </template>
        </Table>
      </Tabs.TabPane>

      <Tabs.TabPane key="apps" tab="申请列表">
        <div class="hr-toolbar">
          <InputNumber
            v-model:value="appQuery.minScore"
            :max="100"
            :min="0"
            class="hr-w-sm"
            placeholder="最低AI分"
          />
          <Select
            v-model:value="appQuery.status"
            allow-clear
            :options="statusFilterOptions"
            class="w-32"
            placeholder="申请状态"
          />
          <Button
            type="primary"
            @click="
              () => {
                appQuery.pageNum = 1;
                loadApplications();
              }
            "
          >
            查询
          </Button>
        </div>
        <Table
          :columns="appColumns"
          :data-source="applications"
          :loading="appLoading"
          :pagination="
            hrTablePagination(
              {
                current: appQuery.pageNum,
                pageSize: appQuery.pageSize,
                total: appTotal,
              },
              {
                onChange: (p: number, ps: number) => {
                  appQuery.pageNum = p;
                  appQuery.pageSize = ps;
                  loadApplications();
                },
              },
            )
          "
          row-key="id"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.dataIndex === 'status'">
              <Tag :color="APP_STATUS_COLOR[record.status] || 'default'">
                {{ appStatusLabel(record.status) }}
              </Tag>
            </template>
            <template v-else-if="column.dataIndex === 'totalScore'">
              {{ record.totalScore ?? '-' }}
            </template>
            <template v-else-if="column.key === 'action'">
              <div class="flex flex-wrap items-center gap-1">
                <Button
                  v-if="canStartInterview(record as ApplicationVO)"
                  size="small"
                  type="link"
                  @click="startInterview(record as ApplicationVO)"
                >
                  {{
                    ['PENDING_INTERVIEW', 'IN_INTERVIEW'].includes(
                      record.status || '',
                    )
                      ? '进入面试间'
                      : '开启模拟面试'
                  }}
                </Button>
                <Button
                  v-if="
                    record.interviewSessionId &&
                    !canStartInterview(record as ApplicationVO)
                  "
                  size="small"
                  type="link"
                  @click="enterRoom(record as ApplicationVO)"
                >
                  查看面试间
                </Button>
                <Button
                  v-if="canDecide(record as ApplicationVO)"
                  size="small"
                  type="link"
                  @click="decide(record as ApplicationVO, 'PASS')"
                >
                  通过
                </Button>
                <Button
                  v-if="canDecide(record as ApplicationVO)"
                  danger
                  size="small"
                  type="link"
                  @click="decide(record as ApplicationVO, 'REJECT')"
                >
                  淘汰
                </Button>
                <Button
                  v-if="canReopen(record as ApplicationVO)"
                  size="small"
                  type="link"
                  @click="allowReinterview(record as ApplicationVO)"
                >
                  允许再次面试
                </Button>
                <Button
                  size="small"
                  type="link"
                  @click="openDetail(record as ApplicationVO)"
                >
                  报告/录像/反作弊
                </Button>
              </div>
            </template>
          </template>
        </Table>
      </Tabs.TabPane>

      <Tabs.TabPane v-if="canManage" key="candidates" tab="求职者账户">
        <div class="hr-toolbar">
          <Input
            v-model:value="candidateKeyword"
            allow-clear
            class="hr-w-sm"
            placeholder="搜索用户名"
            @press-enter="loadCandidates"
          />
          <Button type="primary" @click="loadCandidates">查询</Button>
          <Button type="primary" @click="openCreateCandidate">
            新建求职者
          </Button>
        </div>
        <Table
          :columns="candidateColumns"
          :data-source="candidates"
          :loading="candidateLoading"
          :pagination="
            hrTablePagination(candidatePag, {
              onChange: (page: number, pageSize: number) => {
                candidatePag.current = page;
                candidatePag.pageSize = pageSize;
              },
            })
          "
          row-key="id"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'status'">
              <Tag :color="record.status === 1 ? 'success' : 'default'">
                {{ record.status === 1 ? '启用' : '禁用' }}
              </Tag>
            </template>
            <template v-else-if="column.dataIndex === 'createdAt'">
              {{ formatTime(record.createdAt) }}
            </template>
            <template v-else-if="column.dataIndex === 'lastLogin'">
              {{ formatTime(record.lastLogin) }}
            </template>
            <template v-else-if="column.key === 'action'">
              <Button
                size="small"
                type="link"
                @click="openResetPwd(record as CandidateAccountVO)"
              >
                重置密码
              </Button>
              <Button
                size="small"
                type="link"
                @click="toggleCandidateStatus(record as CandidateAccountVO)"
              >
                {{ record.status === 1 ? '禁用' : '启用' }}
              </Button>
            </template>
          </template>
        </Table>
      </Tabs.TabPane>
    </Tabs>

    <Modal
      v-model:open="candidateModalOpen"
      ok-text="创建"
      title="新建求职者账户"
      @ok="saveCandidate"
    >
      <Form layout="vertical">
        <Form.Item label="用户名" required>
          <Input
            v-model:value="candidateForm.username"
            placeholder="至少 3 位"
          />
        </Form.Item>
        <Form.Item label="初始密码" required>
          <Input.Password
            v-model:value="candidateForm.password"
            placeholder="至少 6 位"
          />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="pwdModalOpen"
      ok-text="重置"
      :title="`重置密码 · ${pwdTarget?.username || ''}`"
      @ok="saveResetPwd"
    >
      <Form layout="vertical">
        <Form.Item label="新密码" required>
          <Input.Password
            v-model:value="pwdForm.password"
            placeholder="至少 6 位"
          />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="jobDetailOpen"
      :footer="null"
      title="岗位详情"
      width="640px"
    >
      <template v-if="jobDetail">
        <p class="mb-2">
          <span class="text-gray-500">招聘标题：</span>{{ jobDetail.title }}
        </p>
        <p class="mb-2">
          <span class="text-gray-500">部门：</span>{{ jobDetail.deptName || '-' }}
        </p>
        <p class="mb-2">
          <span class="text-gray-500">岗位：</span>{{ jobDetail.positionName || '-' }}
        </p>
        <p class="mb-2">
          <span class="text-gray-500">状态：</span>
          <Tag :color="JOB_STATUS_COLOR[jobDetail.status ?? ''] || 'default'">
            {{ jobStatusLabel(jobDetail.status) }}
          </Tag>
        </p>
        <p class="mb-2">
          <span class="text-gray-500">创建时间：</span>{{ formatTime(jobDetail.createdAt) }}
        </p>
        <div class="mt-4">
          <div class="mb-2 text-gray-500">岗位描述 JD</div>
          <div
            class="max-h-80 overflow-auto whitespace-pre-wrap rounded border border-gray-100 bg-gray-50 p-3 text-sm"
          >
            {{ jobDetail.jdText || '暂无描述' }}
          </div>
        </div>
      </template>
    </Modal>

    <Modal
      v-model:open="jobModalOpen"
      :title="jobEditingId ? '编辑岗位' : '新建岗位'"
      ok-text="保存"
      @ok="saveJob"
    >
      <Form layout="vertical">
        <Form.Item label="岗位标题" required>
          <Input v-model:value="jobForm.title" placeholder="例如：前端工程师" />
        </Form.Item>
        <Form.Item label="所属部门" required>
          <Select
            v-model:value="jobForm.deptId"
            :options="deptOptions"
            allow-clear
            class="w-full"
            option-filter-prop="label"
            placeholder="选择部门"
            show-search
            @change="onJobDeptChange"
          />
        </Form.Item>
        <Form.Item label="岗位" required>
          <Select
            v-model:value="jobForm.positionId"
            :options="positionOptions"
            allow-clear
            class="w-full"
            option-filter-prop="label"
            placeholder="组织编制岗位，录用后员工归属该岗位/部门"
            show-search
          />
        </Form.Item>
        <Form.Item label="岗位描述 JD">
          <Textarea
            v-model:value="jobForm.jdText"
            :rows="8"
            placeholder="职责、要求、加分项..."
          />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="detailOpen"
      :footer="null"
      :title="detailTitle"
      width="780px"
    >
      <div v-if="detailLoading">加载中...</div>
      <template v-else>
        <section class="mb-5">
          <h4 class="mb-3 text-base font-semibold">面试报告</h4>
          <div v-if="!reportView" class="text-slate-500">暂无报告</div>
          <div v-else class="space-y-4">
            <div
              class="flex flex-wrap items-end gap-6 rounded-lg bg-slate-50 px-4 py-3"
            >
              <div>
                <div class="text-3xl font-semibold text-slate-900">
                  {{ reportView.totalScore ?? '—' }}
                </div>
                <div class="text-xs text-slate-500">综合评分</div>
              </div>
              <div class="flex flex-wrap gap-4">
                <div
                  v-for="d in reportDimensions"
                  :key="d.key"
                  class="min-w-[88px]"
                >
                  <div class="text-xs text-slate-500">{{ d.label }}</div>
                  <div class="text-lg font-medium text-slate-800">
                    {{ d.value }}
                  </div>
                </div>
                <div
                  v-if="!reportDimensions.length"
                  class="text-sm text-slate-400"
                >
                  暂无维度分
                </div>
              </div>
            </div>

            <div>
              <div class="mb-1 text-sm font-medium text-slate-700">优势</div>
              <p class="text-sm leading-6 text-slate-600">
                {{ formatReportList(reportView.strengths) }}
              </p>
            </div>
            <div>
              <div class="mb-1 text-sm font-medium text-slate-700">不足</div>
              <p class="text-sm leading-6 text-slate-600">
                {{ formatReportList(reportView.weaknesses) }}
              </p>
            </div>
            <div>
              <div class="mb-1 text-sm font-medium text-slate-700">建议</div>
              <p class="text-sm leading-6 text-slate-600">
                {{ formatReportList(reportView.suggestions) }}
              </p>
            </div>

            <div v-if="reportHighlights.length">
              <div class="mb-2 text-sm font-medium text-slate-700">
                问答要点
              </div>
              <div class="space-y-3">
                <div
                  v-for="(h, idx) in reportHighlights"
                  :key="idx"
                  class="rounded-lg border border-slate-100 px-3 py-2"
                >
                  <div class="text-sm font-medium text-slate-800">
                    Q{{ idx + 1 }}. {{ h.question }}
                  </div>
                  <div class="mt-1 text-sm text-slate-600">
                    作答：{{ h.answerSummary }}
                  </div>
                  <div class="mt-1 text-sm text-slate-500">
                    点评：{{ h.comment }}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="mb-5">
          <h4 class="mb-3 text-base font-semibold">反作弊事件</h4>
          <Table
            :columns="proctorColumns"
            :data-source="detailProctors"
            :pagination="false"
            :locale="{ emptyText: '暂无反作弊事件' }"
            row-key="id"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'eventType'">
                {{ proctorLabel(record.eventType) }}
              </template>
              <template v-else-if="column.key === 'occurredAt'">
                {{ formatTime(record.occurredAt || record.createdAt) }}
              </template>
              <template v-else-if="column.key === 'detail'">
                {{ proctorDetail(record.detail) }}
              </template>
            </template>
          </Table>
        </section>

        <section>
          <h4 class="mb-3 text-base font-semibold">录像回放</h4>
          <div v-if="!detailRecordings.length" class="text-slate-500">
            暂无录像
          </div>
          <div v-else class="flex w-full flex-col gap-2">
            <video
              v-for="item in detailRecordings"
              :key="item.id"
              :src="detailPlaybackUrls[item.id] || ''"
              class="max-h-60 w-full bg-slate-900"
              controls
              preload="metadata"
              @loadedmetadata="ensureVideoDuration"
            ></video>
          </div>
        </section>
      </template>
    </Modal>
  </Page>
</template>
