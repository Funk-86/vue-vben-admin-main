<script lang="ts" setup>
import { ref } from 'vue';

import { Input, message, Modal } from 'ant-design-vue';

import { workflowAction } from '#/api/hr/workflow';

import { workflowChanged } from './workflow-state';

type Decision = {
  bizId: number;
  bizType: string;
  taskId: number;
  title: string;
};
const emit = defineEmits<{ changed: [] }>();
const visible = ref(false);
const saving = ref(false);
const remark = ref('');
const rows = ref<Decision[]>([]);
const approved = ref(true);

function open(items: Decision[], pass: boolean) {
  if (items.length === 0 || saving.value) return;
  rows.value = items;
  approved.value = pass;
  remark.value = '';
  visible.value = true;
}

async function submit() {
  if (saving.value) return;
  const note = remark.value.trim();
  if (!approved.value && !note) {
    message.warning('请填写驳回原因');
    return;
  }
  saving.value = true;
  let success = 0;
  try {
    for (const item of rows.value) {
      try {
        await workflowAction(item.bizType, item.bizId, {
          approved: approved.value,
          remark: note || undefined,
          taskId: item.taskId,
        });
        success++;
      } catch {
        // 请求拦截器展示该单错误，其他单据各自独立。
      }
    }
    if (success === rows.value.length) {
      message.success(
        `已${approved.value ? '通过' : '驳回'} ${success} 条申请`,
      );
    } else if (rows.value.length > 1) {
      message.warning(
        `成功 ${success} 条，失败 ${rows.value.length - success} 条，请核对列表`,
      );
    }
    visible.value = false;
    workflowChanged();
    emit('changed');
  } finally {
    saving.value = false;
  }
}

defineExpose({ open });
</script>
<template>
  <Modal
    v-model:open="visible"
    :title="approved ? '确认通过' : '确认驳回'"
    :ok-text="approved ? '通过' : '驳回'"
    :ok-button-props="{ danger: !approved }"
    :confirm-loading="saving"
    :cancel-button-props="{ disabled: saving }"
    :closable="!saving"
    :keyboard="!saving"
    :mask-closable="!saving"
    @ok="submit"
  >
    <div
      class="mb-4 mt-4 max-h-44 overflow-y-auto rounded-lg bg-muted/60 px-4 py-3"
    >
      <p v-for="item in rows" :key="item.taskId" class="m-0 py-1">
        {{ item.title }}
      </p>
    </div>
    <Input.TextArea
      v-model:value="remark"
      :rows="3"
      :maxlength="255"
      :placeholder="approved ? '审批意见（选填）' : '请说明驳回原因（必填）'"
    />
  </Modal>
</template>
