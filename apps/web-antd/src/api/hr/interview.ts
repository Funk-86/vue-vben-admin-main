import { useAccessStore } from '@vben/stores';

import { requestClient } from '#/api/request';

import { HR_TIMEOUTS } from './timeouts';

export interface InterviewSessionVO {
  amICandidate?: boolean;
  applicationId: number;
  candidateUserId?: number;
  currentRound?: number;
  difficulty?: string;
  endedAt?: string;
  id: number;
  jobTitle?: string;
  maxRounds?: number;
  roomName?: string;
  startedAt?: string;
  status?: string;
  totalScore?: number;
}

export interface InterviewTokenVO {
  amICandidate?: boolean;
  configured?: boolean;
  identity?: string;
  roomName?: string;
  token: string;
  url?: string;
}

export interface InterviewMessageVO {
  content: string;
  createdAt?: string;
  id?: number;
  role: 'assistant' | 'system' | 'user' | string;
  roundNo?: number;
  sessionId?: number;
}

export interface InterviewReportVO {
  dimensions?: Record<string, number> | unknown;
  highlights?: unknown;
  rawJson?: string;
  sessionId?: number;
  strengths?: unknown;
  suggestions?: unknown;
  totalScore?: number;
  weaknesses?: unknown;
}

export interface ProctorEventVO {
  createdAt?: string;
  detail?: string;
  eventType: string;
  id?: number;
  occurredAt?: string;
  sessionId?: number;
}

export interface InterviewRecordingVO {
  contentType?: string;
  createdAt?: string;
  durationSec?: number;
  filePath?: string;
  fileUrl?: string;
  id: number;
  sessionId?: number;
  source?: string;
}

export interface InterviewAlertVO {
  content: string;
  createdAt?: string;
  createdBy?: number;
  id: number;
  sessionId?: number;
}

function apiBaseUrl() {
  const raw = import.meta.env.VITE_GLOB_API_URL || '/api';
  if (typeof raw === 'string' && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${String(raw).startsWith('/') ? raw : `/${raw}`}`.replace(
      /\/$/,
      '',
    );
  }
  return String(raw).replace(/\/$/, '');
}

async function readSseStream(
  response: Response,
  onChunk: (text: string) => void,
) {
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(errText || `SSE 请求失败(${response.status})`);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('浏览器不支持流式读取');
  }
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let gotChunk = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop() || '';
      for (const line of parts) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        if (trimmed.startsWith('data:')) {
          const data = trimmed.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          // Spring SseEmitter 可能对字符串做 JSON 编码（带引号）
          if (data.startsWith('"') && data.endsWith('"')) {
            try {
              onChunk(JSON.parse(data) as string);
              gotChunk = true;
              continue;
            } catch {
              // 继续落到下一分支
            }
          }
          onChunk(data);
          gotChunk = true;
        }
      }
    }
  } catch (error: any) {
    // 后端 SSE 结束时偶发连接被掐断（HTTP2 PROTOCOL_ERROR）；已收到正文则视为成功
    if (gotChunk) {
      return;
    }
    throw error;
  }
}

async function fetchSse(
  path: string,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | undefined,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
) {
  const accessStore = useAccessStore();
  const token = accessStore.accessToken;
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    headers: {
      Accept: 'text/event-stream',
      Authorization: token ? `Bearer ${token}` : '',
      ...(method !== 'GET' && body
        ? { 'Content-Type': 'application/json' }
        : {}),
    },
    method,
    signal,
    ...(method !== 'GET' && body ? { body: JSON.stringify(body) } : {}),
  });
  await readSseStream(response, onChunk);
}

export async function createInterview(data: {
  applicationId: number;
  difficulty?: string;
  maxRounds?: number;
}) {
  return requestClient.post<InterviewSessionVO>('/interviews', data);
}

export async function getInterview(id: number) {
  return requestClient.get<InterviewSessionVO>(`/interviews/${id}`);
}

export async function getToken(id: number) {
  return requestClient.get<InterviewTokenVO>(`/interviews/${id}/token`);
}

export async function listMessages(id: number) {
  return requestClient.get<InterviewMessageVO[]>(`/interviews/${id}/messages`);
}

export async function completeInterview(id: number) {
  return requestClient.post<InterviewReportVO>(
    `/interviews/${id}/complete`,
    undefined,
    { timeout: HR_TIMEOUTS.ai },
  );
}

export async function getReport(id: number) {
  return requestClient.get<InterviewReportVO>(`/interviews/${id}/report`);
}

export async function reportProctorEvents(
  id: number,
  events: Array<{ detail?: string; eventType: string; occurredAt?: string }>,
) {
  return requestClient.post(`/interviews/${id}/proctor/events`, { events });
}

export async function listProctorEvents(id: number) {
  return requestClient.get<ProctorEventVO[]>(
    `/interviews/${id}/proctor/events`,
  );
}

export function uploadRecordingPart(
  sessionId: number,
  uploadId: string,
  offset: number,
  data: Blob,
) {
  const body = new FormData();
  body.append('file', data, 'part');
  return requestClient.post<number>(
    `/interviews/${sessionId}/recording/${uploadId}/parts`,
    body,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: { offset },
      timeout: HR_TIMEOUTS.recording,
    },
  );
}

export function finishRecordingUpload(
  sessionId: number,
  uploadId: string,
  totalBytes: number,
  durationSec: number,
) {
  return requestClient.post<InterviewRecordingVO>(
    `/interviews/${sessionId}/recording/${uploadId}/finish`,
    undefined,
    { params: { durationSec, totalBytes }, timeout: HR_TIMEOUTS.recording },
  );
}

export async function listRecordings(id: number) {
  return requestClient.get<InterviewRecordingVO[]>(
    `/interviews/${id}/recording`,
  );
}

export async function sendInterviewAlert(id: number, content: string) {
  return requestClient.post<InterviewAlertVO>(`/interviews/${id}/alerts`, {
    content,
  });
}

export async function listInterviewAlerts(id: number, afterId?: number) {
  return requestClient.get<InterviewAlertVO[]>(`/interviews/${id}/alerts`, {
    params: afterId ? { afterId } : undefined,
  });
}

export async function openInterviewOpening(
  id: number,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
) {
  return fetchSse(
    `/interviews/${id}/opening`,
    'GET',
    undefined,
    onChunk,
    signal,
  );
}

export async function sendInterviewMessage(
  id: number,
  content: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
) {
  return fetchSse(
    `/interviews/${id}/messages`,
    'POST',
    { content },
    onChunk,
    signal,
  );
}
