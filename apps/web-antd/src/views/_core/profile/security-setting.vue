<script setup lang="ts">
import type { MfaSetupVO, UserSettingVO } from '#/api/core/user-setting';

import { computed, onMounted, ref } from 'vue';

import { ProfileSecuritySetting } from '@vben/common-ui';

import { Form, Input, message, Modal } from 'ant-design-vue';

import {
  confirmMfa,
  getUserSettings,
  setSecurityQuestion,
  setupMfa,
  toggleSecuritySetting,
} from '#/api/core/user-setting';

const loading = ref(false);
const settings = ref<null | UserSettingVO>(null);

const questionOpen = ref(false);
const questionForm = ref({ question: '您的出生城市是？', answer: '' });

const mfaOpen = ref(false);
const mfaSetup = ref<MfaSetupVO | null>(null);
const mfaCode = ref('');

const stepUpOpen = ref(false);
const stepUpField = ref('');
const stepUpPassword = ref('');
const stepUpMfa = ref('');

const formSchema = computed(() => {
  const s = settings.value;
  return [
    {
      fieldName: 'accountPassword',
      label: '账户密码',
      description: s?.passwordStrength || '已设置登录密码（至少 6 位）',
      value: true,
    },
    {
      fieldName: 'emailSecured',
      label: '密保邮箱',
      description: s?.hasEmail
        ? `已绑定邮箱：${s.maskedEmail}（可用于忘记密码验证）`
        : '未绑定邮箱，请先在「基本设置」中填写，用于忘记密码验证',
      value: !!s?.emailSecured,
    },
    {
      fieldName: 'securityQuestion',
      label: '密保问题',
      description: s?.hasSecurityQuestion
        ? `已设置：${s.securityQuestion}（忘记密码时需答对）`
        : '未设置密保问题；设置后，忘记密码除邮箱验证码外还需答对密保',
      value: !!s?.securityQuestionEnabled,
    },
    {
      fieldName: 'mfa',
      label: 'MFA 设备',
      description: s?.mfaEnabled
        ? '已绑定 MFA，登录时需填写动态验证码'
        : '未绑定 MFA 设备，绑定后登录可进行二次确认',
      value: !!s?.mfaEnabled,
    },
  ];
});

async function load() {
  loading.value = true;
  try {
    settings.value = await getUserSettings();
  } finally {
    loading.value = false;
  }
}

async function onChange(payload: { fieldName: string; value: boolean }) {
  const { fieldName, value } = payload;

  if (fieldName === 'accountPassword') {
    message.info('请在「修改密码」中更新登录密码');
    await load();
    return;
  }

  if (fieldName === 'securityQuestion' && value) {
    questionForm.value = {
      question: settings.value?.securityQuestion || '您的出生城市是？',
      answer: '',
    };
    questionOpen.value = true;
    await load();
    return;
  }

  if (fieldName === 'mfa' && value) {
    try {
      mfaSetup.value = await setupMfa();
      mfaCode.value = '';
      mfaOpen.value = true;
    } catch {
      // 拦截器统一处理
    }
    await load();
    return;
  }

  if (
    !value &&
    (fieldName === 'mfa' || fieldName === 'securityQuestion')
  ) {
    stepUpField.value = fieldName;
    stepUpPassword.value = '';
    stepUpMfa.value = '';
    stepUpOpen.value = true;
    await load();
    return;
  }

  try {
    await toggleSecuritySetting({ field: fieldName, enabled: value });
    message.success('已更新');
    await load();
  } catch {
    await load();
  }
}

async function submitStepUp() {
  if (!stepUpPassword.value.trim() && !stepUpMfa.value.trim()) {
    message.warning('请填写当前密码或 MFA 验证码');
    return;
  }
  try {
    await toggleSecuritySetting({
      field: stepUpField.value,
      enabled: false,
      password: stepUpPassword.value.trim() || undefined,
      mfaCode: stepUpMfa.value.trim() || undefined,
    });
    message.success('已关闭');
    stepUpOpen.value = false;
  } catch {
    // 拦截器统一处理
  }
  await load();
}

async function submitQuestion() {
  if (
    !questionForm.value.question.trim() ||
    !questionForm.value.answer.trim()
  ) {
    message.warning('请填写密保问题与答案');
    return;
  }
  await setSecurityQuestion({
    question: questionForm.value.question.trim(),
    answer: questionForm.value.answer.trim(),
  });
  message.success('密保问题已设置');
  questionOpen.value = false;
  await load();
}

async function submitMfa() {
  if (!mfaCode.value.trim()) {
    message.warning('请输入验证码');
    return;
  }
  await confirmMfa(mfaCode.value.trim());
  message.success('MFA 已启用');
  mfaOpen.value = false;
  await load();
}

onMounted(load);
</script>
<template>
  <div>
    <ProfileSecuritySetting
      v-if="!loading || settings"
      :form-schema="formSchema"
      @change="(payload: any) => onChange(payload)"
    />

    <Modal
      v-model:open="questionOpen"
      title="设置密保问题"
      @ok="submitQuestion"
    >
      <Form layout="vertical" class="mt-2">
        <Form.Item label="密保问题" required>
          <Input v-model:value="questionForm.question" />
        </Form.Item>
        <Form.Item label="答案" required>
          <Input.Password v-model:value="questionForm.answer" />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="stepUpOpen"
      title="关闭前请验证身份"
      ok-text="确认关闭"
      @ok="submitStepUp"
    >
      <p class="mb-3 text-sm text-gray-600">
        关闭密保或 MFA 前，请验证当前密码，或填写仍有效的 MFA 验证码。
      </p>
      <Form layout="vertical">
        <Form.Item label="当前密码">
          <Input.Password v-model:value="stepUpPassword" autocomplete="current-password" />
        </Form.Item>
        <Form.Item label="MFA 验证码">
          <Input v-model:value="stepUpMfa" :maxlength="6" placeholder="未开启 MFA 可留空" />
        </Form.Item>
      </Form>
    </Modal>

    <Modal
      v-model:open="mfaOpen"
      title="绑定 MFA 设备"
      ok-text="确认启用"
      @ok="submitMfa"
    >
      <p class="mb-2 text-sm text-gray-600">
        请使用 Google Authenticator / 微软验证器等 App，手动添加密钥：
      </p>
      <p class="mb-3 break-all rounded bg-gray-50 p-2 font-mono text-sm">
        {{ mfaSetup?.secret }}
      </p>
      <p class="mb-3 text-xs text-gray-400 break-all">
        {{ mfaSetup?.otpauthUrl }}
      </p>
      <Form layout="vertical">
        <Form.Item label="6 位动态验证码" required>
          <Input
            v-model:value="mfaCode"
            :maxlength="6"
            placeholder="输入 App 中的验证码"
          />
        </Form.Item>
      </Form>
    </Modal>
  </div>
</template>
