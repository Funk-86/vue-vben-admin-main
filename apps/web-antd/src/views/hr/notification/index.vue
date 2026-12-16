<script lang="ts" setup>
import type { NotificationVO } from '#/api/hr/notification';

import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { Page } from '@vben/common-ui';

import { Button, Modal, Select, Table, Tag } from 'ant-design-vue';

import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '#/api/hr/notification';
import { hrTablePagination } from '#/views/hr/table-utils';
import { useRefreshOnReturn } from '#/views/hr/todo/workflow-state';

import '#/views/hr/hr-common.css';

const router = useRouter();
const loading = ref(false);
const list = ref<NotificationVO[]>([]);
const pagination = reactive({ current: 1, pageSize: 10, total: 0 });
const onlyUnread = ref<'unread' | undefined>();

const detailOpen = ref(false);
const detail = ref<NotificationVO | null>(null);

const columns = [
  { dataIndex: 'createdAt', key: 'createdAt', title: '时间', width: 180 },
  { dataIndex: 'title', key: 'title', title: '标题', width: 220 },
  { dataIndex: 'content', key: 'content', title: '内容', ellipsis: true },
  { dataIndex: 'isRead', key: 'isRead', title: '状态', width: 90 },
  { key: 'action', title: '操作', width: 160, fixed: 'right' as const },
];

function formatTime(value?: string) {
  if (!value) {
    return '-';
  }
  return value.replace('T', ' ').slice(0, 19);
}

async function loadData(page?: { current: number; pageSize: number }) {
  if (page) {
    pagination.current = page.current;
    pagination.pageSize = page.pageSize;
  }
  loading.value = true;
  try {
    const result = await getNotifications({
      onlyUnread: onlyUnread.value === 'unread' || undefined,
      pageNum: pagination.current,
      pageSize: pagination.pageSize,
    });
    list.value = result.records ?? [];
    pagination.total = result.total ?? 0;
    pagination.current = result.pageNum ?? pagination.current;
  } finally {
    loading.value = false;
  }
}

function onFilterChange() {
  pagination.current = 1;
  void loadData();
}

function handleTableChange(pag: { current?: number; pageSize?: number }) {
  void loadData({
    current: pag.current ?? 1,
    pageSize: pag.pageSize ?? pagination.pageSize,
  });
}

async function openDetail(record: NotificationVO) {
  if (record.link?.startsWith('/hr/todo')) {
    await markRead(record);
    await router.push(record.link);
    return;
  }
  detail.value = record;
  detailOpen.value = true;
  if (record.isRead !== 1) {
    await markNotificationRead(record.id);
    record.isRead = 1;
  }
}

async function markRead(record: NotificationVO) {
  if (record.isRead === 1) {
    return;
  }
  await markNotificationRead(record.id);
  record.isRead = 1;
}

async function markAllRead() {
  await markAllNotificationsRead();
  list.value.forEach((item) => {
    item.isRead = 1;
  });
  if (onlyUnread.value) {
    pagination.current = 1;
    await loadData();
  }
}

function goLink() {
  const link = detail.value?.link;
  detailOpen.value = false;
  if (!link) {
    return;
  }
  if (link.startsWith('http://') || link.startsWith('https://')) {
    window.open(link, '_blank');
    return;
  }
  void router.push(link);
}

useRefreshOnReturn(loadData);
onMounted(() => {
  void loadData();
});
</script>

<template>
  <Page description="查看本人收到的站内消息" title="全部消息">
    <div class="hr-toolbar">
      <Select
        v-model:value="onlyUnread"
        allow-clear
        class="w-32"
        placeholder="全部消息"
        :options="[{ label: '仅未读', value: 'unread' }]"
        @change="onFilterChange"
      />
      <Button @click="markAllRead">全部标为已读</Button>
    </div>
    <Table
      :columns="columns"
      :data-source="list"
      :loading="loading"
      :pagination="hrTablePagination(pagination)"
      :scroll="{ x: 900 }"
      row-key="id"
      @change="handleTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.key === 'createdAt'">
          {{ formatTime(record.createdAt) }}
        </template>
        <template v-else-if="column.key === 'isRead'">
          <Tag :color="record.isRead === 1 ? 'default' : 'blue'">
            {{ record.isRead === 1 ? '已读' : '未读' }}
          </Tag>
        </template>
        <template v-else-if="column.key === 'action'">
          <Button
            type="link"
            size="small"
            @click="openDetail(record as NotificationVO)"
          >
            查看
          </Button>
          <Button
            v-if="record.isRead !== 1"
            type="link"
            size="small"
            @click="markRead(record as NotificationVO)"
          >
            标为已读
          </Button>
        </template>
      </template>
    </Table>

    <Modal
      v-model:open="detailOpen"
      :title="detail?.title || '消息详情'"
      :footer="null"
      destroy-on-close
    >
      <p class="mb-2 text-gray-400">{{ formatTime(detail?.createdAt) }}</p>
      <p class="whitespace-pre-wrap">{{ detail?.content || '无内容' }}</p>
      <div v-if="detail?.link" class="mt-4">
        <Button type="primary" @click="goLink">前往处理</Button>
      </div>
    </Modal>
  </Page>
</template>
