<script lang="ts" setup>
import type { WfFlowDetailVO } from '#/api/hr/workflow';

import { computed, ref } from 'vue';

import {
  Alert,
  Button,
  Drawer,
  Input,
  message,
  Space,
  Spin,
  Tag,
  Timeline,
} from 'ant-design-vue';

import { getWorkflowFlow, workflowAction } from '#/api/hr/workflow';

import { effectLabels, formatTime, workflowChanged } from './workflow-state';

const emit = defineEmits<{ changed: []; close: [] }>();
const detail = ref<null | WfFlowDetailVO>(null);
const current = computed(() =>
  detail.value?.nodes.find((n) => n.stepStatus === 'process'),
);
const visible = ref(false);
const loading = ref(false);
const saving = ref(false);
const remark = ref('');
const error = ref('');
let requestId = 0;

async function open(type: string, id: number) {
  const request = ++requestId;
  visible.value = true;
  loading.value = true;
  detail.value = null;
  remark.value = '';
  error.value = '';
  try {
    const data = await getWorkflowFlow(type, id);
    if (request === requestId) detail.value = data;
  } catch {
    if (request === requestId)
      error.value = '暂时无法查看该流程，请刷新列表或联系经办人。';
  } finally {
    if (request === requestId) loading.value = false;
  }
}

function close() {
  requestId++;
  visible.value = false;
  detail.value = null;
  emit('close');
}

async function submit(approved: boolean) {
  const row = detail.value;
  const taskId = current.value?.taskId;
  if (saving.value || !row?.actionableByMe || !taskId) return;
  const note = remark.value.trim();
  if (!approved && !note) {
    message.warning('请填写驳回原因，便于申请人补充材料');
    return;
  }
  saving.value = true;
  try {
    await workflowAction(row.bizType, row.bizId, {
      approved,
      remark: note || undefined,
      taskId,
    });
    message.success(approved ? '审批已通过' : '申请已驳回');
    workflowChanged();
    emit('changed');
    if (detail.value === row) close();
  } finally {
    saving.value = false;
  }
}

defineExpose({ open, close });
</script>

<template>
  <Drawer
    :open="visible"
    title="审批详情"
    width="min(540px, 100vw)"
    :mask-closable="!saving"
    :closable="!saving"
    :keyboard="!saving"
    destroy-on-close
    @close="close"
  >
    <Spin v-if="loading" class="my-8 w-full" />
    <Alert v-else-if="error" :message="error" show-icon type="warning" />
    <template v-else-if="detail">
      <div class="mb-5 flex flex-wrap items-center gap-3">
        <h2 class="m-0 text-xl font-semibold">{{ detail.title }}</h2>
        <Tag v-if="detail.actionableByMe" color="processing">待我审批</Tag>
        <Tag v-else-if="current" color="gold">
          待{{ current.assigneeHint }}审批
        </Tag>
      </div>
      <dl
        class="grid grid-cols-[70px_1fr] gap-x-3 gap-y-3 rounded-lg bg-muted/60 p-4 text-sm"
      >
        <dt>涉及员工</dt>
        <dd>{{ detail.subjectName || detail.applicantName || '—' }}</dd>
        <dt>部门岗位</dt>
        <dd>
          {{
            [detail.departmentName, detail.positionName]
              .filter(Boolean)
              .join(' / ') || '—'
          }}
        </dd>
        <dt>申请内容</dt>
        <dd class="break-words font-medium">{{ detail.summary || '—' }}</dd>
        <dt>申请原因</dt>
        <dd class="whitespace-pre-wrap break-words">
          {{ detail.reason || '未填写' }}
        </dd>
      </dl>

      <h3 class="mb-5 mt-6 text-base font-semibold">审批进度</h3>
      <Timeline>
        <Timeline.Item color="green">
          <strong>{{ detail.applicantName }} 提交申请</strong>
          <div class="mt-1 text-xs text-muted-foreground">
            {{ formatTime(detail.createdAt) }}
          </div>
        </Timeline.Item>
        <Timeline.Item
          v-for="node in detail.nodes"
          :key="node.taskId"
          :color="
            node.status === 1
              ? 'green'
              : node.status === 2
                ? 'red'
                : node.stepStatus === 'process'
                  ? 'blue'
                  : 'gray'
          "
        >
          <div class="flex flex-wrap items-center gap-2">
            <strong>{{ node.nodeLabel }}</strong>
            <span>{{ node.actionEmpName || node.assigneeHint }}</span>
            <Tag
              :color="
                node.stepStatus === 'process'
                  ? 'processing'
                  : node.status === 1
                    ? 'success'
                    : node.status === 2
                      ? 'error'
                      : 'default'
              "
            >
              {{ node.statusLabel }}
            </Tag>
          </div>
          <template v-if="node.nodeSeq === 1">
            <p
              v-for="item in detail.handovers"
              :key="item"
              class="mt-2 text-xs text-muted-foreground"
            >
              交接记录 · {{ item }}
            </p>
          </template>
          <div
            v-if="node.remark"
            class="mt-2 whitespace-pre-wrap break-words text-sm"
          >
            {{ node.remark }}
          </div>
          <div
            v-if="node.actedAt || node.activatedAt"
            class="mt-1 text-xs text-muted-foreground"
          >
            {{
              node.actedAt
                ? formatTime(node.actedAt)
                : `进入本环节于 ${formatTime(node.activatedAt)}`
            }}
          </div>
        </Timeline.Item>
        <Timeline.Item
          v-if="detail.effectState"
          :color="
            detail.effectState === 'APPLIED'
              ? 'green'
              : detail.effectState === 'FAILED'
                ? 'red'
                : 'gray'
          "
        >
          <strong>{{ effectLabels[detail.effectState] }}</strong>
          <div v-if="detail.effectNote" class="mt-1 text-sm text-red-500">
            {{ detail.effectNote }}
          </div>
          <div
            v-if="detail.effectAt"
            class="mt-1 text-xs text-muted-foreground"
          >
            {{ formatTime(detail.effectAt) }}
          </div>
        </Timeline.Item>
      </Timeline>
    </template>
    <template v-if="detail?.actionableByMe && current" #footer>
      <div class="py-2">
        <Input.TextArea
          v-model:value="remark"
          :rows="3"
          :maxlength="255"
          show-count
          placeholder="填写审批意见，驳回时请说明原因"
        />
        <Space class="mt-4">
          <Button type="primary" :loading="saving" @click="submit(true)">
            通过
          </Button>
          <Button danger :disabled="saving" @click="submit(false)">驳回</Button>
        </Space>
      </div>
    </template>
  </Drawer>
</template>

<style scoped>
dt {
  color: hsl(var(--muted-foreground));
}

dd {
  min-width: 0;
  margin: 0;
}
</style>
