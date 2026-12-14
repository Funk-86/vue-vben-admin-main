<script lang="ts" setup>
import type {
  InterviewAlertVO,
  InterviewMessageVO,
  InterviewRecordingVO,
  InterviewReportVO,
  ProctorEventVO,
} from '#/api/hr/interview';
import type { RecordingTransport } from '#/utils/hr/recording-upload';

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from 'vue-router';

import { Page } from '@vben/common-ui';
import { useAccessStore, useUserStore } from '@vben/stores';

import { Button, message, Modal, Textarea } from 'ant-design-vue';
import { Room, RoomEvent, Track } from 'livekit-client';

import {
  completeInterview,
  finishRecordingUpload,
  getInterview,
  getReport,
  getToken,
  listInterviewAlerts,
  listMessages,
  listProctorEvents,
  listRecordings,
  openInterviewOpening,
  reportProctorEvents,
  sendInterviewAlert,
  sendInterviewMessage,
  uploadRecordingPart,
} from '#/api/hr/interview';
import { ensureVideoDuration } from '#/utils/hr/fix-webm-duration';
import { recordingStore } from '#/utils/hr/recording-cache';
import { RecordingUpload } from '#/utils/hr/recording-upload';
import { hasAnyRole, HR_ROLE } from '#/views/hr/roles';

defineOptions({ name: 'HrInterviewRoom' });

const route = useRoute();
const router = useRouter();
const userStore = useUserStore();
const accessStore = useAccessStore();

const sessionId = computed(() => Number(route.query.id || 0));
const canRecruitManage = computed(() =>
  hasAnyRole(userStore.userInfo?.roles, [
    HR_ROLE.INTERVIEWER,
    HR_ROLE.SUPER_ADMIN,
    HR_ROLE.HR_ADMIN,
    HR_ROLE.HR_SSC,
    HR_ROLE.HR_ER,
  ]),
);
/** 本场是否以候选人身份进房（以后端会话为准，避免双角色误判） */
const amICandidate = ref(true);
const roleResolved = ref(false);
/** 观察模式：非本场候选人（面试官/管理员旁听） */
const observeOnly = computed(
  () => roleResolved.value && !amICandidate.value && canRecruitManage.value,
);

const SESSION_STATUS_LABEL: Record<string, string> = {
  CREATED: '待开始',
  READY: '就绪',
  OPENING: '开场中',
  IN_PROGRESS: '进行中',
  COMPLETED: '已结束',
  DONE: '已结束',
};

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

const statusCode = ref('CREATED');
const statusText = ref('准备中');
const mediaError = ref('');
const mediaReady = ref(false);
const speaking = ref(false);
const ttsPaused = ref(false);
const streaming = ref(false);
const voiceListening = ref(false);
const voiceSupported = ref(false);
const completing = ref(false);
const inputText = ref('');
const messages = ref<InterviewMessageVO[]>([]);
const report = ref<InterviewReportVO | null>(null);
const proctorEvents = ref<ProctorEventVO[]>([]);
const recordings = ref<InterviewRecordingVO[]>([]);
const playbackUrls = ref<Record<number, string>>({});
const interviewAlerts = ref<InterviewAlertVO[]>([]);
const alertDraft = ref('');
const alertSending = ref(false);
const alertVisible = ref(false);
const activeAlert = ref<InterviewAlertVO | null>(null);
const lastAlertId = ref(0);
const jobTitle = ref('');
const chatBoxRef = ref<HTMLElement | null>(null);
const localVideoRef = ref<HTMLVideoElement | null>(null);
const remoteVideoRef = ref<HTMLVideoElement | null>(null);
const remoteConnected = ref(false);

let localStream: MediaStream | null = null;
let livekitRoom: null | Room = null;
let mediaRecorder: MediaRecorder | null = null;
const uploadNotice = ref('');
const recovering = ref(false);
const recoveryFailed = ref(false);
const finishingStarted = ref(false);
const recordingSaved = ref(false);
const emptyRecording = ref(false);
const finishLabel = computed(() => {
  if (completing.value)
    return recordingSaved.value ? '正在生成报告' : '正在保存录像';
  if (emptyRecording.value) return '重新录制';
  if (recordingSaved.value) return '重试生成报告';
  return finishingStarted.value ? '重试上传' : '结束面试并生成报告';
});
let candidateId: number | undefined;
let transfer: RecordingUpload | undefined;
let disposed = false;
let abortCtrl: AbortController | null = null;
const proctorQueue: Array<{
  detail?: string;
  eventType: string;
  occurredAt: string;
}> = [];
let proctorTimer: null | ReturnType<typeof setInterval> = null;
let observerTimer: null | ReturnType<typeof setInterval> = null;
let alertPollTimer: null | ReturnType<typeof setInterval> = null;
let blurTimer: null | ReturnType<typeof setTimeout> = null;
/** Chrome / Edge 语音识别（Web Speech API） */
type BrowserSpeechRec = EventTarget & {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
};
let speechRec: BrowserSpeechRec | null = null;
/** 语音识别累积的最终结果（中间结果另写入 inputText 预览） */
let voiceFinalBuf = '';

const canStartInterview = computed(
  () =>
    !observeOnly.value &&
    !finishingStarted.value &&
    ['CREATED', 'READY'].includes(statusCode.value) &&
    !streaming.value,
);

const canAnswer = computed(
  () =>
    !observeOnly.value &&
    mediaReady.value &&
    !finishingStarted.value &&
    !streaming.value &&
    ['IN_PROGRESS', 'OPENING'].includes(statusCode.value),
);

function setStatus(code: string, fallback?: string) {
  statusCode.value = code;
  statusText.value = SESSION_STATUS_LABEL[code] || fallback || code || '准备中';
}

function proctorLabel(type?: string) {
  if (!type) return '-';
  return PROCTOR_LABEL[type] ?? type;
}

function proctorDetailText(detail?: string) {
  if (!detail) return '—';
  return PROCTOR_DETAIL_LABEL[detail] ?? detail;
}

function dimensionLabel(key: string) {
  return DIMENSION_LABEL[key] ?? key;
}

function formatTime(v?: string) {
  if (!v) return '-';
  const s = String(v).trim();
  // 带 Z / 偏移的 ISO：按北京时间展示（兼容旧 UTC 上报）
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

/** 上报北京时间（带 +08:00），避免 toISOString() 的 UTC 被后端当本地存 */
function nowIso() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+08:00`;
}

function pushProctor(eventType: string, detail?: string) {
  if (observeOnly.value) return;
  proctorQueue.push({ detail, eventType, occurredAt: nowIso() });
}

async function flushProctor() {
  if (!sessionId.value || proctorQueue.length === 0) return;
  const batch = proctorQueue.splice(0);
  try {
    await reportProctorEvents(sessionId.value, batch);
  } catch {
    proctorQueue.unshift(...batch);
  }
}

function stopSpeaking() {
  ttsPaused.value = false;
  speaking.value = false;
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}

function pauseSpeaking() {
  if (!speaking.value || ttsPaused.value) return;
  try {
    window.speechSynthesis?.pause();
    ttsPaused.value = true;
  } catch {
    stopSpeaking();
  }
}

function resumeSpeaking() {
  if (!ttsPaused.value) return;
  try {
    window.speechSynthesis?.resume();
    ttsPaused.value = false;
  } catch {
    stopSpeaking();
  }
}

function togglePauseSpeech() {
  if (ttsPaused.value) {
    resumeSpeaking();
  } else {
    pauseSpeaking();
  }
}

/** 打断播报并进入作答（语音/发送前调用） */
function interruptSpeechForAnswer() {
  if (speaking.value || ttsPaused.value) {
    stopSpeaking();
  }
}

function speakText(text: string) {
  if (
    !text?.trim() ||
    typeof window === 'undefined' ||
    !window.speechSynthesis
  ) {
    return;
  }
  stopVoiceListen(false);
  stopSpeaking();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'zh-CN';
  utter.addEventListener('start', () => {
    speaking.value = true;
    ttsPaused.value = false;
  });
  utter.addEventListener('end', () => {
    speaking.value = false;
    ttsPaused.value = false;
    // AI 问完后自动开始听候选人回答（视频面试主路径）
    if (canAnswer.value && voiceSupported.value) {
      startVoiceListen(true);
    }
  });
  utter.addEventListener('error', () => {
    speaking.value = false;
    ttsPaused.value = false;
  });
  speaking.value = true;
  ttsPaused.value = false;
  window.speechSynthesis.speak(utter);
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRec) | null {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function ensureSpeechRec() {
  if (speechRec) return speechRec;
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = 'zh-CN';
  rec.continuous = true;
  rec.interimResults = true;
  rec.addEventListener('result', (ev: any) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
      const piece = ev.results[i]?.[0]?.transcript || '';
      if (ev.results[i]?.isFinal) {
        voiceFinalBuf = `${voiceFinalBuf}${piece}`.trim();
      } else {
        interim += piece;
      }
    }
    inputText.value = `${voiceFinalBuf}${interim ? ` ${interim}` : ''}`.trim();
  });
  rec.addEventListener('error', (ev: any) => {
    if (ev.error === 'aborted' || ev.error === 'no-speech') return;
    voiceListening.value = false;
    if (ev.error === 'not-allowed') {
      message.error('请允许麦克风权限以使用语音作答');
    }
  });
  rec.addEventListener('end', () => {
    if (voiceListening.value && !streaming.value && !speaking.value) {
      try {
        rec.start();
      } catch {
        voiceListening.value = false;
      }
    } else {
      voiceListening.value = false;
    }
  });
  speechRec = rec;
  return rec;
}

/** @param auto 是否由 AI 播报结束后自动开启 */
function startVoiceListen(auto = false) {
  if (observeOnly.value || streaming.value) return;
  if (!auto) {
    interruptSpeechForAnswer();
  } else if (speaking.value || ttsPaused.value) {
    return;
  }
  if (!['IN_PROGRESS', 'OPENING'].includes(statusCode.value)) return;
  const rec = ensureSpeechRec();
  if (!rec) {
    if (!auto)
      message.warning('当前浏览器不支持语音识别，请改用 Chrome 或手动输入');
    return;
  }
  try {
    if (!voiceListening.value) {
      voiceFinalBuf = inputText.value.trim()
        ? `${inputText.value.trim()} `
        : '';
    }
    rec.start();
    voiceListening.value = true;
    if (!auto) message.success('正在听你回答，说完后点「发送回答」');
  } catch {
    // 已开始
    voiceListening.value = true;
  }
}

function stopVoiceListen(clearPreview = false) {
  voiceListening.value = false;
  try {
    speechRec?.stop();
  } catch {
    /* ignore */
  }
  if (clearPreview) {
    voiceFinalBuf = '';
  }
}

function toggleVoiceListen() {
  if (voiceListening.value) {
    stopVoiceListen(false);
    message.info('已停止语音识别，可继续编辑后发送');
  } else {
    startVoiceListen(false);
  }
}

async function scrollChat() {
  await nextTick();
  if (chatBoxRef.value) {
    chatBoxRef.value.scrollTop = chatBoxRef.value.scrollHeight;
  }
}

async function ensureMedia() {
  mediaError.value = '';
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    });
    if (disposed) {
      localStream.getTracks().forEach((track) => track.stop());
      return;
    }
    mediaReady.value = true;
    await nextTick();
    if (localVideoRef.value) {
      localVideoRef.value.srcObject = localStream;
      await localVideoRef.value.play().catch(() => undefined);
    }
    if (['IN_PROGRESS', 'OPENING'].includes(statusCode.value)) startRecorder();
    watchLocalTracks();
  } catch (error: any) {
    mediaReady.value = false;
    localStream?.getTracks().forEach((track) => track.stop());
    localStream = null;
    const msg = String(error?.message || '');
    mediaError.value =
      /Could not start video source|NotReadableError|NotAllowedError/i.test(msg)
        ? '无法启动摄像头，请检查权限或是否被其他应用占用'
        : msg || '无法访问摄像头/麦克风，请允许权限后刷新';
    setStatus(statusCode.value, '媒体未就绪');
  }
}

function watchLocalTracks() {
  if (!localStream) return;
  localStream.getVideoTracks().forEach((track) => {
    track.addEventListener('mute', () =>
      pushProctor('CAMERA_OFF', '摄像头画面被关闭'),
    );
    track.addEventListener('ended', () =>
      pushProctor('CAMERA_OFF', '摄像头画面中断'),
    );
  });
}

function recordingTransport(id: number): RecordingTransport {
  return {
    finish: (upload, size, duration) =>
      finishRecordingUpload(id, upload, size, duration),
    part: (upload, offset, data) =>
      uploadRecordingPart(id, upload, offset, data),
  };
}

function showUploadNotice(text: string) {
  uploadNotice.value = text;
}

async function retryRecordingParts() {
  if (!transfer || finishingStarted.value) return;
  try {
    await transfer.retryParts();
    uploadNotice.value = '';
  } catch {
    // The upload queue reports the latest failure and keeps pending parts.
  }
}

function startRecorder() {
  if (mediaRecorder?.state === 'recording') return;
  if (!localStream || typeof MediaRecorder === 'undefined') {
    throw new Error('此浏览器无法录制面试，请使用支持摄像头录制的浏览器。');
  }
  const id = sessionId.value;
  const upload = new RecordingUpload(
    recordingStore,
    recordingTransport(id),
    `${candidateId}:${id}`,
    showUploadNotice,
  );
  const mimeType = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find(
    (type) => MediaRecorder.isTypeSupported(type),
  );
  const recorder = new MediaRecorder(localStream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 1_200_000,
  });
  const startedAt = Date.now();
  recorder.addEventListener('dataavailable', (ev) => {
    if (ev.data.size > 0) upload.add(ev.data, Date.now() - startedAt);
  });
  recorder.addEventListener('error', () => {
    showUploadNotice('录制意外停止，请先保存已经录制的部分。');
  });
  recorder.start(2500);
  mediaRecorder = recorder;
  transfer = upload;
}

function releaseMedia() {
  stopVoiceListen(false);
  stopSpeaking();
  livekitRoom?.disconnect();
  livekitRoom = null;
  localStream?.getTracks().forEach((track) => track.stop());
  localStream = null;
  mediaReady.value = false;
}

async function stopAndUploadRecording() {
  if (observeOnly.value || recordingSaved.value || transfer?.saved) return;
  const recorder = mediaRecorder;
  if (!recorder || !transfer) throw new Error('请先开始面试并录制录像。');
  finishingStarted.value = true;
  if (recorder.state !== 'inactive') {
    // Chrome can emit an empty first Blob or only one byte during encoder warm-up.
    if (transfer.size < 8) {
      uploadNotice.value = '正在等待首段录像。';
      await new Promise<void>((resolve) => {
        const ready = () => {
          clearTimeout(timeout);
          recorder.removeEventListener('dataavailable', check);
          recorder.removeEventListener('stop', ready);
          resolve();
        };
        const check = () => {
          if (transfer && transfer.size >= 8) ready();
        };
        const timeout = setTimeout(ready, 5500);
        recorder.addEventListener('dataavailable', check);
        recorder.addEventListener('stop', ready);
      });
    }
    await new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') {
        resolve();
        return;
      }
      recorder.addEventListener('stop', () => resolve(), { once: true });
      recorder.stop();
    });
  }
  releaseMedia();
  uploadNotice.value = '正在保存面试录像，请勿关闭页面。';
  try {
    await transfer.finish();
  } catch (error) {
    if (transfer.size < 8) {
      uploadNotice.value =
        '录像时间过短，未收到数据。请点击「重新录制」后再结束。';
      emptyRecording.value = true;
    } else {
      uploadNotice.value =
        '录像尚未保存，面试未结束。请恢复网络并点击「重试上传」。';
    }
    throw error;
  }
  recordingSaved.value = true;
  uploadNotice.value = '录像已保存，正在生成报告。';
}

async function prepareCandidate() {
  if (recovering.value || !candidateId) return;
  recovering.value = true;
  recoveryFailed.value = false;
  uploadNotice.value = '';
  try {
    const id = sessionId.value;
    const recovered = await RecordingUpload.recover(
      recordingStore,
      recordingTransport(id),
      `${candidateId}:${id}`,
      showUploadNotice,
    );
    if (recovered?.count) {
      message.success('上次录制的片段已保存');
      if (recovered.stopped) {
        recordingSaved.value = true;
        finishingStarted.value = true;
        uploadNotice.value = '上次的录像已经保存。';
        return;
      }
    }
  } catch {
    recoveryFailed.value = true;
    uploadNotice.value = '上次录制的片段尚未保存，请点击「恢复上传」后再继续。';
    return;
  } finally {
    recovering.value = false;
  }
  if (disposed || ['CANCELLED', 'COMPLETED', 'DONE'].includes(statusCode.value))
    return;
  await ensureMedia();
  if (mediaReady.value) await connectLiveKit(true);
  if (disposed) return;
  await refreshAlerts(false);
  alertPollTimer = setInterval(() => {
    if (!['CANCELLED', 'COMPLETED', 'DONE'].includes(statusCode.value)) {
      void refreshAlerts(true);
    }
  }, 2500);
}

function attachRemoteTrack(track: Track) {
  if (track.kind === Track.Kind.Video && remoteVideoRef.value) {
    track.attach(remoteVideoRef.value);
    remoteConnected.value = true;
  } else if (track.kind === Track.Kind.Audio) {
    const el = track.attach();
    el.style.display = 'none';
    document.body.append(el);
  }
}

function attachExistingRemotes(room: Room) {
  room.remoteParticipants.forEach((participant) => {
    participant.trackPublications.forEach((pub) => {
      if (pub.track) attachRemoteTrack(pub.track);
    });
  });
}

async function connectLiveKit(asCandidate: boolean) {
  if (!sessionId.value) return;
  if (asCandidate && !localStream) return;
  try {
    const tokenVo = await getToken(sessionId.value);
    if (typeof tokenVo.amICandidate === 'boolean') {
      amICandidate.value = tokenVo.amICandidate;
      roleResolved.value = true;
    }
    if (!tokenVo?.url || !tokenVo?.token) {
      setStatus(
        statusCode.value,
        asCandidate ? '本地预览' : '观察中（未配置 LiveKit）',
      );
      return;
    }
    livekitRoom = new Room({
      // Chrome 已限制 unload；离开页用 pagehide / Vue 卸载自行断开
      disconnectOnPageLeave: false,
    });
    livekitRoom.on(RoomEvent.TrackSubscribed, (track) => {
      attachRemoteTrack(track);
    });
    livekitRoom.on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach();
      if (track.kind === Track.Kind.Video) {
        remoteConnected.value = false;
      }
    });
    livekitRoom.on(RoomEvent.Disconnected, () => {
      remoteConnected.value = false;
      setStatus(statusCode.value, '连接已断开');
    });
    await livekitRoom.connect(tokenVo.url, tokenVo.token);
    attachExistingRemotes(livekitRoom);

    if (asCandidate && localStream) {
      const videoTrack = localStream.getVideoTracks()[0];
      const audioTrack = localStream.getAudioTracks()[0];
      if (videoTrack) {
        await livekitRoom.localParticipant.publishTrack(videoTrack, {
          source: Track.Source.Camera,
        });
      }
      if (audioTrack) {
        await livekitRoom.localParticipant.publishTrack(audioTrack, {
          source: Track.Source.Microphone,
        });
      }
    }
  } catch (error: any) {
    console.warn(error);
    setStatus(statusCode.value, asCandidate ? '本地预览' : '观察连接失败');
  }
}

async function loadHistory() {
  if (!sessionId.value) return;
  const [session, msgs] = await Promise.all([
    getInterview(sessionId.value),
    listMessages(sessionId.value).catch(() => []),
  ]);
  jobTitle.value = session.jobTitle || '';
  candidateId = session.candidateUserId;
  if (typeof session.amICandidate === 'boolean') {
    amICandidate.value = session.amICandidate;
    roleResolved.value = true;
  }
  setStatus(session.status || 'CREATED');
  messages.value = msgs || [];
  await scrollChat();
  if (session.status === 'COMPLETED' || session.status === 'DONE') {
    report.value = await getReport(sessionId.value).catch(() => null);
  }
  if (observeOnly.value) {
    await loadObserverData();
  }
}

async function loadObserverData() {
  if (!sessionId.value) return;
  const [session, msgs, events, recs] = await Promise.all([
    getInterview(sessionId.value).catch(() => null),
    listMessages(sessionId.value).catch(() => []),
    listProctorEvents(sessionId.value).catch(() => []),
    listRecordings(sessionId.value).catch(() => []),
  ]);
  if (session) {
    if (typeof session.amICandidate === 'boolean') {
      amICandidate.value = session.amICandidate;
      roleResolved.value = true;
    }
    setStatus(session.status || statusCode.value);
    jobTitle.value = session.jobTitle || jobTitle.value;
    if (session.status === 'COMPLETED' || session.status === 'DONE') {
      report.value = await getReport(sessionId.value).catch(() => null);
    }
  }
  // 观察端同步候选人侧已落库的对话（流式过程中也会逐步出现）
  if (Array.isArray(msgs)) {
    messages.value = msgs;
    await scrollChat();
  }
  const e = events as any;
  proctorEvents.value = Array.isArray(e) ? e : [];
  recordings.value = Array.isArray(recs) ? recs : [];
  await loadPlaybackBlobs(recordings.value);
  await refreshAlerts(false);
}

const ALERT_PRESETS = [
  '请勿切换窗口或离开当前页面',
  '请正视摄像头，保持面部在画面中',
  '请勿查阅资料或与他人交谈',
];

async function refreshAlerts(incremental: boolean) {
  if (!sessionId.value) return;
  const afterId = incremental ? lastAlertId.value : undefined;
  const list = await listInterviewAlerts(sessionId.value, afterId).catch(
    () => [],
  );
  const rows = Array.isArray(list) ? list : [];
  if (!incremental) {
    interviewAlerts.value = rows;
    lastAlertId.value = 0;
    for (const alert of rows) {
      lastAlertId.value = Math.max(lastAlertId.value, alert.id || 0);
    }
    return;
  }
  if (rows.length === 0) return;
  for (const a of rows) {
    if (!a?.id) continue;
    if (!interviewAlerts.value.some((x) => x.id === a.id)) {
      interviewAlerts.value.push(a);
    }
    lastAlertId.value = Math.max(lastAlertId.value, a.id);
    if (!observeOnly.value) {
      showCandidateAlert(a);
    }
  }
}

function showCandidateAlert(a: InterviewAlertVO) {
  activeAlert.value = a;
  alertVisible.value = true;
}

async function sendAlert() {
  const text = alertDraft.value.trim();
  if (!text) {
    message.warning('请输入提醒内容');
    return;
  }
  if (!sessionId.value) return;
  alertSending.value = true;
  try {
    const created = await sendInterviewAlert(sessionId.value, text);
    alertDraft.value = '';
    if (created?.id) {
      if (!interviewAlerts.value.some((x) => x.id === created.id)) {
        interviewAlerts.value.push(created);
      }
      lastAlertId.value = Math.max(lastAlertId.value, created.id);
    }
    message.success('提醒已发送，求职者将立即看到');
  } catch (error: any) {
    message.error(error?.message || '发送失败');
  } finally {
    alertSending.value = false;
  }
}

function useAlertPreset(text: string) {
  alertDraft.value = text;
}

function dismissAlert() {
  alertVisible.value = false;
  activeAlert.value = null;
}

function appendAssistantStreaming(chunk: string) {
  const last = messages.value[messages.value.length - 1];
  if (last && last.role === 'assistant' && (last as any)._streaming) {
    last.content += chunk;
  } else {
    messages.value.push({
      content: chunk,
      role: 'assistant',
      ...({ _streaming: true } as any),
    });
  }
  scrollChat();
}

function finalizeAssistant() {
  const last = messages.value[messages.value.length - 1];
  if (last && last.role === 'assistant') {
    delete (last as any)._streaming;
    speakText(last.content);
  }
}

async function startInterview() {
  if (!canStartInterview.value) {
    if (['IN_PROGRESS', 'OPENING'].includes(statusCode.value)) {
      message.info('面试已开始，请直接作答');
    } else if (['CANCELLED', 'COMPLETED', 'DONE'].includes(statusCode.value)) {
      message.info('本场面试已结束');
    }
    return;
  }
  if (!mediaReady.value) {
    message.error('请先允许摄像头与麦克风权限');
    return;
  }
  if (!sessionId.value) {
    message.error('缺少面试会话 id');
    return;
  }
  try {
    startRecorder();
  } catch (error) {
    message.error(error instanceof Error ? error.message : '无法启动录像');
    return;
  }
  streaming.value = true;
  setStatus('OPENING');
  abortCtrl?.abort();
  abortCtrl = new AbortController();
  try {
    await openInterviewOpening(
      sessionId.value,
      (chunk) => {
        appendAssistantStreaming(chunk);
      },
      abortCtrl.signal,
    );
    finalizeAssistant();
    setStatus('IN_PROGRESS');
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      message.error(error?.message || '开场失败');
      setStatus(statusCode.value, '开场失败');
    }
  } finally {
    streaming.value = false;
  }
}

async function sendAnswer() {
  interruptSpeechForAnswer();
  stopVoiceListen(false);
  const content = inputText.value.trim();
  if (!content) {
    message.info('请先口述或输入回答');
    return;
  }
  if (!mediaReady.value) {
    message.error('媒体权限未就绪，无法作答');
    return;
  }
  if (streaming.value) return;
  messages.value.push({ content, role: 'user' });
  inputText.value = '';
  voiceFinalBuf = '';
  await scrollChat();
  streaming.value = true;
  setStatus('IN_PROGRESS', '思考中');
  abortCtrl?.abort();
  abortCtrl = new AbortController();
  try {
    await sendInterviewMessage(
      sessionId.value,
      content,
      (chunk) => appendAssistantStreaming(chunk),
      abortCtrl.signal,
    );
    finalizeAssistant();
    setStatus('IN_PROGRESS');
  } catch (error: any) {
    if (error?.name !== 'AbortError') {
      message.error(error?.message || '发送失败');
    }
  } finally {
    streaming.value = false;
  }
}

async function finishInterview() {
  if (
    !sessionId.value ||
    completing.value ||
    streaming.value ||
    recoveryFailed.value
  )
    return;
  if (emptyRecording.value) {
    recovering.value = true;
    try {
      await ensureMedia();
      if (mediaReady.value) {
        emptyRecording.value = false;
        finishingStarted.value = false;
        uploadNotice.value = '';
        await connectLiveKit(true);
      }
    } finally {
      recovering.value = false;
    }
    return;
  }
  completing.value = true;
  try {
    await flushProctor();
    await stopAndUploadRecording();
    report.value = await completeInterview(sessionId.value);
    uploadNotice.value = '';
    setStatus('COMPLETED');
    if (observeOnly.value) {
      message.success('报告已生成');
      await loadObserverData();
      return;
    }
    releaseMedia();
    message.success('面试已结束，报告已生成');
    await router.replace('/hr/recruit-mine');
  } catch (error: any) {
    if (recordingSaved.value) {
      uploadNotice.value = '录像已保存，报告生成失败。请点击「重试生成报告」。';
    }
    message.error(error?.message || uploadNotice.value || '结束失败');
  } finally {
    completing.value = false;
  }
}

function onVisibility() {
  if (document.visibilityState === 'hidden') {
    pushProctor('TAB_HIDDEN', '页面被切换到后台');
  }
}

function onBlur() {
  if (blurTimer) clearTimeout(blurTimer);
  blurTimer = setTimeout(() => {
    if (document.visibilityState === 'visible') {
      pushProctor('WINDOW_BLUR', '浏览器窗口失去焦点');
    }
  }, 800);
}

function onFocus() {
  if (blurTimer) {
    clearTimeout(blurTimer);
    blurTimer = null;
  }
}

function onPageHide() {
  try {
    livekitRoom?.disconnect();
  } catch {
    /* ignore */
  }
}

onMounted(async () => {
  if (!sessionId.value) {
    mediaError.value = '缺少查询参数 id（面试会话）';
    return;
  }
  if (!accessStore.accessToken) {
    mediaError.value = '未登录';
    return;
  }
  voiceSupported.value = !!getSpeechRecognitionCtor();
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('blur', onBlur);
  window.addEventListener('focus', onFocus);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', warnBeforeClose);
  window.addEventListener('online', retryRecordingParts);
  proctorTimer = setInterval(() => {
    flushProctor();
  }, 5000);

  // 先拉会话，按本场身份决定是否强开摄像头 / 进 LiveKit
  try {
    await loadHistory();
  } catch (error: any) {
    mediaError.value = error?.message || '加载面试会话失败';
    return;
  }

  if (disposed) return;
  if (observeOnly.value) {
    mediaReady.value = true;
    setStatus(statusCode.value, '观察中');
    await connectLiveKit(false);
    // 旁听端定时拉取对话/状态，否则候选人开场后这边一直空白
    observerTimer = setInterval(() => {
      if (!['CANCELLED', 'COMPLETED', 'DONE'].includes(statusCode.value)) {
        loadObserverData();
      }
    }, 2500);
  } else if (
    amICandidate.value &&
    candidateId &&
    statusCode.value !== 'CANCELLED'
  ) {
    await prepareCandidate();
  }
});

function warnBeforeClose(event: BeforeUnloadEvent) {
  if (!transfer || transfer.saved || emptyRecording.value) return;
  event.preventDefault();
  event.returnValue = true;
}

onBeforeRouteLeave(() => {
  if (!accessStore.accessToken) return true;
  if ((completing.value && !recordingSaved.value) || recovering.value)
    return false;
  if (transfer && !transfer.saved && !emptyRecording.value) {
    return new Promise<boolean>((resolve) => {
      Modal.confirm({
        title: '要离开面试间吗？',
        content: '录像仍在保存，离开可能丢失最后一段。',
        okText: '离开',
        cancelText: '继续面试',
        onCancel: () => resolve(false),
        onOk: () => resolve(true),
      });
    });
  }
  return true;
});

onBeforeRouteUpdate((to, from) => {
  if (to.query.id !== from.query.id) {
    message.warning('请先退出当前面试间，再进入另一场面试。');
    return false;
  }
  return true;
});

onBeforeUnmount(() => {
  disposed = true;
  window.removeEventListener('beforeunload', warnBeforeClose);
  window.removeEventListener('online', retryRecordingParts);
  revokePlaybackUrls();
  abortCtrl?.abort();
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('focus', onFocus);
  window.removeEventListener('pagehide', onPageHide);
  if (proctorTimer) clearInterval(proctorTimer);
  if (observerTimer) clearInterval(observerTimer);
  if (alertPollTimer) clearInterval(alertPollTimer);
  if (blurTimer) clearTimeout(blurTimer);
  stopVoiceListen(false);
  speechRec = null;
  flushProctor();
  stopSpeaking();
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try {
      mediaRecorder.stop();
    } catch {
      /* ignore */
    }
  }
  livekitRoom?.disconnect();
  livekitRoom = null;
  localStream?.getTracks().forEach((t) => t.stop());
});

function formatReportList(value: unknown): string {
  if (value === null || value === undefined) return '-';
  if (Array.isArray(value)) {
    return value.map(String).filter(Boolean).join('；') || '-';
  }
  if (typeof value === 'string') return value || '-';
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function revokePlaybackUrls() {
  Object.values(playbackUrls.value).forEach((u) => {
    try {
      URL.revokeObjectURL(u);
    } catch {
      /* ignore */
    }
  });
  playbackUrls.value = {};
}

function recordingPlayUrl(r: InterviewRecordingVO): string {
  if (r.id && playbackUrls.value[r.id]) {
    return playbackUrls.value[r.id] ?? '';
  }
  return '';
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

async function loadPlaybackBlobs(list: InterviewRecordingVO[]) {
  if (
    list.length === Object.keys(playbackUrls.value).length &&
    list.every((item) => item.id && playbackUrls.value[item.id])
  )
    return;
  revokePlaybackUrls();
  const token = accessStore.accessToken;
  if (!token || !sessionId.value) return;
  const raw = import.meta.env.VITE_GLOB_API_URL || '/api';
  let base = String(raw).replace(/\/$/, '');
  if (!/^https?:\/\//i.test(base)) {
    base = `${window.location.origin}${base.startsWith('/') ? base : `/${base}`}`;
  }
  const next: Record<number, string> = {};
  for (const r of list) {
    if (!r?.id) continue;
    const url = `${base}/interviews/${sessionId.value}/recording/${r.id}/file`;
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) continue;
      const blob = await res.blob();
      const start = await blob.slice(0, 32).text();
      const head = start.trimStart();
      if (head.startsWith('{') || head.startsWith('[')) continue;
      const mime =
        recordingMime(res.headers.get('content-type'), r.filePath) ||
        recordingMime(r.contentType, r.filePath);
      next[r.id] = URL.createObjectURL(blob.slice(0, blob.size, mime));
    } catch {
      /* ignore single file */
    }
  }
  playbackUrls.value = next;
}

function dimensionEntries(
  dims: unknown,
): Array<{ key: string; label: string; value: string }> {
  if (!dims || typeof dims !== 'object') return [];
  return Object.entries(dims as Record<string, unknown>).map(
    ([key, value]) => ({
      key,
      label: dimensionLabel(key),
      value: String(value ?? '-'),
    }),
  );
}

const reportDimensions = computed(() =>
  dimensionEntries(report.value?.dimensions),
);
</script>

<template>
  <Page content-class="ir-page" title="AI 面试间">
    <div class="ir-studio">
      <header class="ir-top">
        <div class="ir-top-main">
          <p class="ir-kicker">模拟面试</p>
          <h2 class="ir-title">{{ jobTitle || '未命名岗位' }}</h2>
        </div>
        <div class="ir-top-meta">
          <span class="ir-chip" :data-tone="statusCode">{{ statusText }}</span>
          <span class="ir-meta-text">会话 {{ sessionId || '—' }}</span>
          <span v-if="observeOnly" class="ir-chip ir-chip-soft">观察模式</span>
        </div>
      </header>

      <div class="ir-body">
        <aside class="ir-stage">
          <div class="ir-ai" :class="{ speaking }">
            <div class="ir-ai-ring"></div>
            <div class="ir-ai-core">
              <span class="ir-ai-mark">面</span>
            </div>
            <p class="ir-ai-caption">
              {{
                speaking && ttsPaused
                  ? '播报已暂停，可直接作答'
                  : speaking
                    ? 'AI 正在提问…可暂停后作答'
                    : observeOnly
                      ? '数字面试官待命'
                      : '数字面试官'
              }}
            </p>
            <button
              v-if="!observeOnly && (speaking || ttsPaused)"
              class="ir-tts-toggle"
              type="button"
              @click="togglePauseSpeech"
            >
              {{ ttsPaused ? '继续播报' : '暂停播报' }}
            </button>
          </div>

          <div v-if="!observeOnly" class="ir-camera">
            <video
              ref="localVideoRef"
              autoplay
              class="ir-video"
              muted
              playsinline
            ></video>
            <div class="ir-camera-label">
              {{ finishingStarted ? '录制已停止' : '我的画面' }}
            </div>
            <div v-if="mediaError" class="ir-camera-tip is-error">
              {{ mediaError }}
            </div>
            <div v-else-if="mediaReady" class="ir-camera-tip is-ok">
              摄像头与麦克风已就绪
            </div>
          </div>
          <div v-else class="ir-camera ir-remote">
            <video
              ref="remoteVideoRef"
              autoplay
              class="ir-video"
              playsinline
            ></video>
            <div class="ir-camera-label">候选人画面</div>
            <div v-if="remoteConnected" class="ir-camera-tip is-ok">
              实时画面已接入
            </div>
            <div v-else class="ir-camera-tip">等待候选人进入房间…</div>
          </div>
        </aside>

        <section class="ir-main">
          <div class="ir-chat-head">
            <h3>对话</h3>
            <span v-if="streaming" class="ir-typing">生成中</span>
          </div>

          <div ref="chatBoxRef" class="ir-chat">
            <div v-if="!messages.length" class="ir-empty">
              <p>
                {{
                  observeOnly
                    ? '等待候选人开始面试'
                    : '点击「开始面试」；之后可口述回答，无需打字'
                }}
              </p>
            </div>
            <div
              v-for="(m, idx) in messages"
              :key="idx"
              class="ir-msg"
              :class="m.role"
            >
              <div class="ir-msg-role">
                {{ m.role === 'user' ? '候选人' : '面试官' }}
              </div>
              <div class="ir-bubble">{{ m.content }}</div>
            </div>
          </div>

          <div v-if="!observeOnly" class="ir-composer">
            <div v-if="uploadNotice || recovering" class="mb-2" role="status">
              {{ recovering ? '正在检查未上传的录像…' : uploadNotice }}
              <Button
                v-if="recoveryFailed"
                size="small"
                @click="prepareCandidate"
              >
                恢复上传
              </Button>
              <Button
                v-else-if="!recovering && !finishingStarted && mediaReady"
                size="small"
                @click="retryRecordingParts"
              >
                继续上传
              </Button>
            </div>
            <Textarea
              v-model:value="inputText"
              :disabled="!mediaReady || streaming || finishingStarted"
              :rows="3"
              class="ir-input"
              :placeholder="
                speaking || ttsPaused
                  ? '可点「暂停播报」或直接发送回答（会自动打断语音）'
                  : voiceListening
                    ? '正在听你说…说完后点「发送回答」'
                    : '可直接口述回答（AI 问完会自动听），也可打字后发送'
              "
              @press-enter.exact.prevent="sendAnswer"
            />
            <p v-if="speaking && !ttsPaused" class="ir-voice-hint">
              🔊 AI 播报中 — 可暂停后作答，或直接发送回答
            </p>
            <p v-else-if="ttsPaused" class="ir-voice-hint">
              ⏸ 播报已暂停，可语音或打字作答
            </p>
            <p v-else-if="voiceListening" class="ir-voice-hint">
              🎤 语音识别中…
            </p>
            <div class="ir-actions">
              <Button
                v-if="canStartInterview"
                :disabled="!mediaReady || streaming || finishingStarted"
                type="primary"
                @click="startInterview"
              >
                开始面试
              </Button>
              <Button
                v-else-if="
                  !observeOnly &&
                  ['OPENING', 'IN_PROGRESS'].includes(statusCode)
                "
                disabled
              >
                面试进行中
              </Button>
              <Button
                v-if="!observeOnly && (speaking || ttsPaused)"
                @click="togglePauseSpeech"
              >
                {{ ttsPaused ? '继续播报' : '暂停播报' }}
              </Button>
              <Button
                v-if="voiceSupported && !canStartInterview"
                :disabled="!canAnswer"
                :type="voiceListening ? 'primary' : 'default'"
                @click="toggleVoiceListen"
              >
                {{ voiceListening ? '停止听取' : '语音作答' }}
              </Button>
              <Button
                :disabled="!canAnswer || !inputText.trim()"
                type="primary"
                @click="sendAnswer"
              >
                发送回答
              </Button>
              <Button
                :disabled="
                  streaming ||
                  recovering ||
                  recoveryFailed ||
                  canStartInterview ||
                  (!mediaReady && !finishingStarted) ||
                  ['COMPLETED', 'DONE', 'CANCELLED'].includes(statusCode)
                "
                :loading="completing"
                danger
                @click="finishInterview"
              >
                {{ finishLabel }}
              </Button>
            </div>
          </div>
          <div v-else class="ir-composer ir-composer-obs">
            <div class="ir-actions">
              <Button :loading="completing" danger @click="finishInterview">
                结束并生成报告
              </Button>
              <Button @click="loadObserverData">刷新监控数据</Button>
            </div>
            <div class="ir-alert-box">
              <div class="ir-section-title">监考提醒</div>
              <p class="ir-muted ir-alert-hint">
                发现作弊嫌疑时可自定义内容，求职者会立即弹窗看到
              </p>
              <div class="ir-alert-presets">
                <button
                  v-for="p in ALERT_PRESETS"
                  :key="p"
                  class="ir-preset"
                  type="button"
                  @click="useAlertPreset(p)"
                >
                  {{ p }}
                </button>
              </div>
              <Textarea
                v-model:value="alertDraft"
                :auto-size="{ minRows: 2, maxRows: 4 }"
                :maxlength="500"
                placeholder="输入提醒内容，例如：请勿离开面试页面"
                show-count
              />
              <div class="ir-alert-send">
                <Button
                  :disabled="!alertDraft.trim()"
                  :loading="alertSending"
                  type="primary"
                  danger
                  @click="sendAlert"
                >
                  发送提醒给求职者
                </Button>
              </div>
              <ul v-if="interviewAlerts.length" class="ir-alert-sent">
                <li v-for="a in interviewAlerts" :key="a.id">
                  <span class="ir-tl-time">{{ formatTime(a.createdAt) }}</span>
                  <span>{{ a.content }}</span>
                </li>
              </ul>
            </div>
          </div>

          <div v-if="report" class="ir-report">
            <div class="ir-section-title">面试报告</div>
            <div class="ir-score-row">
              <div class="ir-score">
                <span class="ir-score-num">{{ report.totalScore ?? '—' }}</span>
                <span class="ir-score-label">综合评分</span>
              </div>
              <div class="ir-dims">
                <div v-for="d in reportDimensions" :key="d.key" class="ir-dim">
                  <span>{{ d.label }}</span>
                  <strong>{{ d.value }}</strong>
                </div>
                <div v-if="!reportDimensions.length" class="ir-muted">
                  暂无维度分
                </div>
              </div>
            </div>
            <div class="ir-report-block">
              <h4>优势</h4>
              <p>{{ formatReportList(report.strengths) }}</p>
            </div>
            <div class="ir-report-block">
              <h4>不足</h4>
              <p>{{ formatReportList(report.weaknesses) }}</p>
            </div>
            <div class="ir-report-block">
              <h4>建议</h4>
              <p>{{ formatReportList(report.suggestions) }}</p>
            </div>
          </div>

          <div v-if="observeOnly" class="ir-monitor">
            <div class="ir-section-title">反作弊时间线</div>
            <div v-if="!proctorEvents.length" class="ir-muted">暂无事件</div>
            <ul v-else class="ir-timeline">
              <li
                v-for="ev in proctorEvents"
                :key="ev.id"
                class="ir-timeline-item"
              >
                <span class="ir-tl-type">{{ proctorLabel(ev.eventType) }}</span>
                <span class="ir-tl-time">{{ formatTime(ev.occurredAt) }}</span>
                <span class="ir-tl-detail">{{
                  proctorDetailText(ev.detail)
                }}</span>
              </li>
            </ul>

            <div class="ir-section-title ir-section-gap">录像回放</div>
            <div v-if="!recordings.length" class="ir-muted">暂无录像</div>
            <div v-else class="ir-playback-list">
              <video
                v-for="r in recordings"
                :key="r.id"
                :src="recordingPlayUrl(r)"
                class="ir-playback"
                controls
                preload="metadata"
                @loadedmetadata="ensureVideoDuration"
              ></video>
            </div>
          </div>
        </section>
      </div>
    </div>

    <Modal
      v-model:open="alertVisible"
      :closable="false"
      :keyboard="false"
      :mask-closable="false"
      title="监考提醒"
    >
      <template #footer>
        <Button type="primary" @click="dismissAlert">我已知晓</Button>
      </template>
      <p class="ir-alert-modal-body">
        {{ activeAlert?.content || '请遵守面试纪律，保持专注。' }}
      </p>
    </Modal>
  </Page>
</template>

<style scoped>
.ir-page :deep(.vben-page-content),
.ir-studio {
  --ink: #1a2332;
  --muted: #5c6b7a;
  --line: #d7e0e6;
  --paper: #f3f6f8;
  --panel: #fff;
  --accent: #0b7a6e;
  --accent-deep: #065f56;
  --warn: #b45309;
  --danger: #b91c1c;

  font-family:
    'DM Sans', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  color: var(--ink);
}

.ir-studio {
  position: relative;
  min-height: 72vh;
  padding: 20px 22px 24px;
  overflow: hidden;
  background:
    radial-gradient(
      900px 420px at 8% -10%,
      rgb(11 122 110 / 12%),
      transparent 55%
    ),
    radial-gradient(
      700px 380px at 100% 0%,
      rgb(26 35 50 / 6%),
      transparent 50%
    ),
    linear-gradient(165deg, #f7fafb 0%, #eef3f5 48%, #e8eef1 100%);
  border: 1px solid var(--line);
  animation: ir-fade-in 0.45s ease both;
}

.ir-top {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 20px;
  align-items: flex-end;
  justify-content: space-between;
  padding-bottom: 16px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--line);
}

.ir-kicker {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  text-transform: uppercase;
  letter-spacing: 0.14em;
}

.ir-title {
  margin: 4px 0 0;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.02em;
}

.ir-top-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.ir-chip {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent-deep);
  background: rgb(255 255 255 / 85%);
  border: 1px solid var(--line);
}

.ir-chip[data-tone='IN_PROGRESS'],
.ir-chip[data-tone='OPENING'] {
  color: var(--accent);
  border-color: rgb(11 122 110 / 35%);
}

.ir-chip[data-tone='COMPLETED'],
.ir-chip[data-tone='DONE'] {
  color: var(--muted);
}

.ir-chip-soft {
  font-weight: 500;
  color: var(--muted);
}

.ir-meta-text {
  font-size: 12px;
  color: var(--muted);
}

.ir-body {
  display: grid;
  grid-template-columns: minmax(240px, 300px) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

.ir-stage {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ir-ai {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 28px 16px 18px;
  overflow: hidden;
  color: #edf3f5;
  background: linear-gradient(160deg, #1a2332 0%, #243447 55%, #0b4f48 100%);
}

.ir-ai::before {
  position: absolute;
  inset: 0;
  pointer-events: none;
  content: '';
  background: linear-gradient(
    120deg,
    transparent 40%,
    rgb(255 255 255 / 4%) 50%,
    transparent 60%
  );
  background-size: 200% 100%;
  animation: ir-sheen 6s ease-in-out infinite;
}

.ir-ai-ring {
  position: absolute;
  width: 118px;
  height: 118px;
  border: 1px solid rgb(148 214 204 / 35%);
  opacity: 0;
  transform: scale(0.85);
}

.ir-ai.speaking .ir-ai-ring {
  animation: ir-ring 1.1s ease-out infinite;
}

.ir-ai-core {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 88px;
  height: 88px;
  background: linear-gradient(145deg, #2dd4bf 0%, #0b7a6e 70%);
  clip-path: polygon(50% 0%, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%);
  transition: transform 0.25s ease;
}

.ir-ai.speaking .ir-ai-core {
  animation: ir-breathe 0.9s ease-in-out infinite;
}

.ir-ai-mark {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

.ir-ai-caption {
  position: relative;
  z-index: 1;
  margin: 14px 0 0;
  font-size: 13px;
  color: rgb(237 243 245 / 82%);
}

.ir-tts-toggle {
  position: relative;
  z-index: 1;
  padding: 6px 14px;
  margin-top: 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  cursor: pointer;
  background: rgb(255 255 255 / 12%);
  border: 1px solid rgb(255 255 255 / 35%);
  border-radius: 999px;
}

.ir-tts-toggle:hover {
  background: rgb(255 255 255 / 22%);
}

.ir-camera {
  position: relative;
  background: #0f1720;
  border: 1px solid var(--line);
}

.ir-video {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  background: #0a1018;
}

.ir-camera-label {
  position: absolute;
  top: 8px;
  left: 8px;
  padding: 2px 8px;
  font-size: 11px;
  color: #e8eef1;
  letter-spacing: 0.04em;
  background: rgb(15 23 32 / 72%);
}

.ir-camera-tip {
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  background: var(--panel);
  border-top: 1px solid var(--line);
}

.ir-camera-tip.is-error {
  color: var(--danger);
}

.ir-camera-tip.is-ok {
  color: var(--accent-deep);
}

.ir-remote .ir-video {
  background: #0f1720;
}

.ir-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 14px 14px 16px;
  background: rgb(255 255 255 / 78%);
  border: 1px solid var(--line);
}

.ir-chat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.ir-chat-head h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 650;
}

.ir-typing {
  font-size: 12px;
  color: var(--accent);
  animation: ir-blink 1.2s ease-in-out infinite;
}

.ir-chat {
  height: min(46vh, 440px);
  padding: 12px;
  overflow: auto;
  background: linear-gradient(
    180deg,
    rgb(243 246 248 / 90%),
    rgb(238 243 245 / 95%)
  );
  border: 1px solid var(--line);
}

.ir-empty {
  display: grid;
  place-items: center;
  height: 100%;
  font-size: 13px;
  color: var(--muted);
  text-align: center;
}

.ir-msg {
  max-width: 88%;
  margin-bottom: 14px;
  animation: ir-msg-in 0.28s ease both;
}

.ir-msg.user {
  margin-left: auto;
  text-align: right;
}

.ir-msg-role {
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--muted);
  letter-spacing: 0.06em;
}

.ir-bubble {
  display: inline-block;
  padding: 10px 12px;
  font-size: 14px;
  line-height: 1.55;
  text-align: left;
  word-break: normal;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.ir-msg.assistant .ir-bubble,
.ir-msg.system .ir-bubble {
  background: #fff;
  border: 1px solid var(--line);
  border-left: 3px solid var(--accent);
}

.ir-msg.user .ir-bubble {
  color: #fff;
  background: var(--accent);
}

.ir-composer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 12px;
}

.ir-composer-obs {
  padding-top: 4px;
}

.ir-alert-box {
  padding-top: 14px;
  margin-top: 16px;
  border-top: 1px solid var(--line);
}

.ir-alert-hint {
  margin: 0 0 10px;
  font-size: 0.85rem;
}

.ir-alert-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}

.ir-preset {
  padding: 4px 10px;
  font: inherit;
  font-size: 0.78rem;
  color: var(--muted);
  cursor: pointer;
  background: #fff;
  border: 1px solid var(--line);
  border-radius: 999px;
}

.ir-preset:hover {
  color: var(--warn);
  border-color: var(--warn);
}

.ir-alert-send {
  margin-top: 10px;
}

.ir-alert-sent {
  padding: 0;
  margin: 12px 0 0;
  list-style: none;
}

.ir-alert-sent li {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 0;
  font-size: 0.88rem;
  border-bottom: 1px dashed var(--line);
}

.ir-alert-modal-body {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
  line-height: 1.7;
  color: #7c2d12;
}

.ir-input :deep(textarea) {
  font-family: inherit;
  border-color: var(--line) !important;
  border-radius: 0 !important;
}

.ir-voice-hint {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 600;
  color: #0f766e;
}

.ir-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.ir-section-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 650;
}

.ir-section-gap {
  margin-top: 18px;
}

.ir-report,
.ir-monitor {
  padding-top: 14px;
  margin-top: 16px;
  border-top: 1px solid var(--line);
}

.ir-score-row {
  display: grid;
  grid-template-columns: 110px 1fr;
  gap: 12px;
  margin-bottom: 12px;
}

.ir-score {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px 8px;
  color: #edf3f5;
  background: linear-gradient(160deg, #1a2332, #0b4f48);
}

.ir-score-num {
  font-size: 32px;
  font-weight: 700;
  line-height: 1;
}

.ir-score-label {
  margin-top: 6px;
  font-size: 11px;
  opacity: 0.85;
}

.ir-dims {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
  gap: 8px;
}

.ir-dim {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--muted);
  background: var(--paper);
  border: 1px solid var(--line);
}

.ir-dim strong {
  font-size: 14px;
  color: var(--ink);
}

.ir-report-block {
  margin-top: 10px;
}

.ir-report-block h4 {
  margin: 0 0 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}

.ir-report-block p {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.ir-muted {
  font-size: 13px;
  color: var(--muted);
}

.ir-timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.ir-timeline-item {
  display: grid;
  grid-template-columns: 100px 160px 1fr;
  gap: 8px;
  padding: 8px 10px;
  font-size: 12px;
  background: var(--paper);
  border: 1px solid var(--line);
}

.ir-tl-type {
  font-weight: 600;
  color: var(--accent-deep);
}

.ir-tl-time {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.ir-tl-detail {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ink);
  white-space: nowrap;
}

.ir-playback-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ir-playback {
  width: 100%;
  max-height: 240px;
  background: #0f1720;
}

@keyframes ir-fade-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes ir-msg-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes ir-breathe {
  0%,
  100% {
    transform: scale(1);
  }

  50% {
    transform: scale(1.05);
  }
}

@keyframes ir-ring {
  0% {
    opacity: 0.55;
    transform: scale(0.9);
  }

  100% {
    opacity: 0;
    transform: scale(1.35);
  }
}

@keyframes ir-sheen {
  0%,
  100% {
    background-position: 120% 0;
  }

  50% {
    background-position: -20% 0;
  }
}

@keyframes ir-blink {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.35;
  }
}

@media (max-width: 960px) {
  .ir-body {
    grid-template-columns: 1fr;
  }

  .ir-score-row {
    grid-template-columns: 1fr;
  }

  .ir-timeline-item {
    grid-template-columns: 1fr;
    gap: 4px;
  }

  .ir-chat {
    height: 360px;
  }
}
</style>
