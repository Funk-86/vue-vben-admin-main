<script lang="ts" setup>
import type { AiChatMessage, AiTaskCard } from '#/api/hr/ai';

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { Button, Drawer, Input, Progress, Spin, Tag } from 'ant-design-vue';

import { aiChat } from '#/api/hr/ai';

interface UiMessage {
  content: string;
  role: 'assistant' | 'user';
  tasks?: AiTaskCard[];
}

const BTN_SIZE = 56;
const EDGE_PAD = 8;
const DRAG_THRESHOLD = 6;
const STORAGE_KEY = 'hr-ai-fab-pos';

const router = useRouter();
const open = ref(false);
const loading = ref(false);
const input = ref('');
const listRef = ref<HTMLElement | null>(null);
const ready = ref(false);
const messages = ref<UiMessage[]>([
  {
    content:
      '你好，我是人和云枢人事助手。可以问请假、考勤、任务流程，或让我帮你写任务说明。',
    role: 'assistant',
  },
]);

const left = ref(0);
const top = ref(0);
const dragging = ref(false);

let dragMoved = false;
let startX = 0;
let startY = 0;
let originLeft = 0;
let originTop = 0;
let activePointerId: null | number = null;

const fabStyle = computed(() => ({
  position: 'fixed' as const,
  left: `${left.value}px`,
  top: `${top.value}px`,
  width: `${BTN_SIZE}px`,
  height: `${BTN_SIZE}px`,
  // 保持在弹窗和审批抽屉下方，避免挡住表单控件。
  zIndex: 990,
  cursor: dragging.value ? 'grabbing' : 'grab',
  touchAction: 'none' as const,
  userSelect: 'none' as const,
}));

function clampPos(x: number, y: number) {
  const maxX = Math.max(EDGE_PAD, window.innerWidth - BTN_SIZE - EDGE_PAD);
  const maxY = Math.max(EDGE_PAD, window.innerHeight - BTN_SIZE - EDGE_PAD);
  return {
    x: Math.min(Math.max(EDGE_PAD, x), maxX),
    y: Math.min(Math.max(EDGE_PAD, y), maxY),
  };
}

function defaultPos() {
  return clampPos(
    window.innerWidth - BTN_SIZE - 24,
    window.innerHeight - BTN_SIZE - 48,
  );
}

function loadPos() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { left?: number; top?: number };
      if (typeof parsed.left === 'number' && typeof parsed.top === 'number') {
        const p = clampPos(parsed.left, parsed.top);
        left.value = p.x;
        top.value = p.y;
        return;
      }
    }
  } catch {
    // 忽略
  }
  const p = defaultPos();
  left.value = p.x;
  top.value = p.y;
}

function savePos() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ left: left.value, top: top.value }),
  );
}

function onResize() {
  const p = clampPos(left.value, top.value);
  left.value = p.x;
  top.value = p.y;
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  dragging.value = true;
  dragMoved = false;
  activePointerId = e.pointerId;
  startX = e.clientX;
  startY = e.clientY;
  originLeft = left.value;
  originTop = top.value;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value || activePointerId !== e.pointerId) return;
  const dx = e.clientX - startX;
  const dy = e.clientY - startY;
  if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
    dragMoved = true;
  }
  const p = clampPos(originLeft + dx, originTop + dy);
  left.value = p.x;
  top.value = p.y;
}

function onPointerUp(e: PointerEvent) {
  if (activePointerId !== e.pointerId) return;
  dragging.value = false;
  activePointerId = null;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  if (dragMoved) {
    savePos();
  }
}

function onFabClick() {
  if (dragMoved) {
    dragMoved = false;
    return;
  }
  open.value = true;
}

async function scrollBottom() {
  await nextTick();
  if (listRef.value) {
    listRef.value.scrollTop = listRef.value.scrollHeight;
  }
}

async function send() {
  const text = input.value.trim();
  if (!text || loading.value) {
    return;
  }
  messages.value.push({ content: text, role: 'user' });
  input.value = '';
  await scrollBottom();

  loading.value = true;
  try {
    const history: AiChatMessage[] = messages.value
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-12)
      .map((m) => ({ content: m.content, role: m.role }));
    const result = await aiChat(history);
    messages.value.push({
      content: result?.content || '暂时没有得到有效回复，请稍后再试。',
      role: 'assistant',
      tasks: result?.tasks?.length ? result.tasks : undefined,
    });
  } catch (error: any) {
    const tip =
      error?.response?.data?.message ||
      error?.message ||
      'AI 调用失败，请查看后端日志';
    messages.value.push({
      content: tip,
      role: 'assistant',
    });
  } finally {
    loading.value = false;
    await scrollBottom();
  }
}

function clearChat() {
  messages.value = [
    {
      content: '对话已清空。有什么可以帮你的？',
      role: 'assistant',
    },
  ];
}

function escapeHtml(source: string) {
  return source
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function renderInline(source: string) {
  return source
    .replaceAll(/`([^`]+)`/g, '<code>$1</code>')
    .replaceAll(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replaceAll(/__(.+?)__/g, '<strong>$1</strong>');
}

/** 只渲染标题、列表、加粗和行内代码，先转义 HTML。 */
function renderMarkdown(source: string) {
  const lines = escapeHtml(source).split(/\r?\n/);
  const html: string[] = [];
  let list: 'ol' | 'ul' | null = null;
  const closeList = () => {
    if (list) {
      html.push(list === 'ul' ? '</ul>' : '</ol>');
      list = null;
    }
  };
  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading?.[1] && heading[2]) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    const unordered = /^[-*]\s+(.+)$/.exec(line);
    if (unordered?.[1]) {
      if (list !== 'ul') {
        closeList();
        html.push('<ul>');
        list = 'ul';
      }
      html.push(`<li>${renderInline(unordered[1])}</li>`);
      continue;
    }
    const ordered = /^\d+\.\s+(.+)$/.exec(line);
    if (ordered?.[1]) {
      if (list !== 'ol') {
        closeList();
        html.push('<ol>');
        list = 'ol';
      }
      html.push(`<li>${renderInline(ordered[1])}</li>`);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    closeList();
    html.push(`<p>${renderInline(line)}</p>`);
  }
  closeList();
  return html.join('');
}

function openTaskDetail(taskId: number) {
  open.value = false;
  router.push({ path: '/hr/task', query: { taskId: String(taskId) } });
}

onMounted(() => {
  // 清掉可能把按钮拖出可视区的旧坐标后，再按视口落位
  loadPos();
  ready.value = true;
  window.addEventListener('resize', onResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
});
</script>

<template>
  <Teleport to="body">
    <button
      v-if="ready"
      type="button"
      class="hr-ai-fab"
      title="AI 助手（可拖动）"
      :style="fabStyle"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click="onFabClick"
    >
      AI
    </button>
  </Teleport>

  <Drawer
    v-model:open="open"
    title="人和云枢 · AI 助手"
    placement="right"
    :width="400"
    :destroy-on-close="false"
  >
    <div class="flex h-full flex-col gap-3">
      <div
        ref="listRef"
        class="min-h-0 flex-1 space-y-3 overflow-y-auto rounded border border-gray-100 bg-gray-50 p-3"
      >
        <div
          v-for="(item, index) in messages"
          :key="index"
          class="flex"
          :class="item.role === 'user' ? 'justify-end' : 'justify-start'"
        >
          <div
            class="max-w-[90%] space-y-2"
            :class="item.role === 'user' ? 'w-auto' : 'w-full'"
          >
            <div
              class="rounded-lg px-3 py-2 text-sm leading-6"
              :class="
                item.role === 'user'
                  ? 'bg-blue-500 text-white'
                  : 'ai-md bg-white text-gray-800 shadow-sm'
              "
            >
              <span v-if="item.role === 'user'">{{ item.content }}</span>
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div v-else v-html="renderMarkdown(item.content)"></div>
            </div>

            <div v-if="item.tasks?.length" class="space-y-2">
              <button
                v-for="task in item.tasks"
                :key="task.id"
                type="button"
                class="w-full rounded-lg border border-gray-200 bg-white p-3 text-left shadow-sm transition hover:border-blue-400 hover:shadow"
                @click="openTaskDetail(task.id)"
              >
                <div class="mb-1 flex items-start justify-between gap-2">
                  <span class="font-medium text-gray-900">{{
                    task.title
                  }}</span>
                  <Tag v-if="task.overdue" color="error" class="m-0 shrink-0">
                    逾期
                  </Tag>
                </div>
                <div class="mb-2 flex flex-wrap gap-1 text-xs">
                  <Tag class="m-0" color="processing">
                    {{ task.myStatusLabel || '未知' }}
                  </Tag>
                  <Tag class="m-0">
                    优先级：{{ task.priorityLabel || '中' }}
                  </Tag>
                </div>
                <Progress
                  :percent="task.myProgress ?? 0"
                  size="small"
                  :stroke-color="
                    (task.myProgress ?? 0) >= 100
                      ? '#52c41a'
                      : (task.myProgress ?? 0) >= 70
                        ? '#1677ff'
                        : (task.myProgress ?? 0) >= 30
                          ? '#faad14'
                          : '#ff4d4f'
                  "
                />
                <div class="mt-1 text-xs text-gray-500">
                  截止：{{ task.dueTime || '未设置' }}
                  <span v-if="task.creatorName">
                    · 创建人：{{ task.creatorName }}</span>
                </div>
                <div class="mt-1 text-xs text-blue-500">点击查看详情 →</div>
              </button>
            </div>
          </div>
        </div>
        <div v-if="loading" class="py-2 text-center">
          <Spin size="small" />
          <span class="ml-2 text-xs text-gray-500">思考中…</span>
        </div>
      </div>

      <div class="flex gap-2">
        <Button size="small" @click="clearChat">清空</Button>
      </div>

      <div class="flex gap-2">
        <Input.TextArea
          v-model:value="input"
          :rows="3"
          :disabled="loading"
          placeholder="例如：给我展示未完成的任务"
          @press-enter.exact.prevent="send"
        />
      </div>
      <Button type="primary" block :loading="loading" @click="send">
        发送
      </Button>
      <p class="text-xs text-gray-400">
        经后端转发至 DeepSeek，浏览器不直连模型。
      </p>
    </div>
  </Drawer>
</template>

<style scoped>
.hr-ai-fab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  line-height: 1;
  color: #fff;
  outline: none;
  background: #1677ff;
  border: none;
  border-radius: 50%;
  box-shadow: 0 6px 16px rgb(0 0 0 / 18%);
}

.hr-ai-fab:hover {
  background: #4096ff;
}

.hr-ai-fab:active {
  background: #0958d9;
}

.ai-md :deep(h1),
.ai-md :deep(h2),
.ai-md :deep(h3) {
  margin: 8px 0 4px;
  font-weight: 650;
  line-height: 1.4;
}

.ai-md :deep(h1) {
  font-size: 16px;
}

.ai-md :deep(h2) {
  font-size: 15px;
}

.ai-md :deep(h3) {
  font-size: 14px;
}

.ai-md :deep(p) {
  margin: 4px 0;
}

.ai-md :deep(ul),
.ai-md :deep(ol) {
  padding-left: 1.2em;
  margin: 4px 0;
}

.ai-md :deep(li) {
  margin: 2px 0;
}

.ai-md :deep(strong) {
  font-weight: 650;
}

.ai-md :deep(code) {
  padding: 0 4px;
  font-size: 12px;
  background: #f3f4f6;
  border-radius: 4px;
}
</style>
