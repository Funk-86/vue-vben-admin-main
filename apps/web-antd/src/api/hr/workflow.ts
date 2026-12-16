import type { PageResult } from '#/api/hr/types';

import { requestClient } from '#/api/request';

export interface WfTodoVO {
  taskId: number;
  bizType: string;
  bizId: number;
  nodeSeq: number;
  nodeCode: string;
  status: number;
  title: string;
  link: string;
  actionableByMe: boolean;
  activatedAt?: string;
  assigneeHint?: string;
  subjectName?: string;
  effectState?: string;
  effectNote?: string;
  applicantName?: string;
  createdAt?: string;
  actedAt?: string;
  remark?: string;
}

export interface WfFlowNodeVO {
  taskId: number;
  nodeSeq: number;
  nodeCode: string;
  nodeLabel: string;
  status: number;
  statusLabel: string;
  assigneeHint?: string;
  actionEmpName?: string;
  activatedAt?: string;
  remark?: string;
  actedAt?: string;
  createdAt?: string;
  /** 完成 / 处理中 / 等待 / 异常 */
  stepStatus: string;
}

export interface WfFlowDetailVO {
  bizType: string;
  bizId: number;
  title: string;
  applicantName?: string;
  applicantEmpId?: number;
  subjectName?: string;
  departmentName?: string;
  positionName?: string;
  handovers?: string[];
  effectState?: string;
  effectNote?: string;
  effectAt?: string;
  createdAt?: string;
  summary?: string;
  reason?: string;
  currentNodeSeq?: null | number;
  actionableByMe?: boolean;
  nodes: WfFlowNodeVO[];
}

export function getPendingCount() {
  return requestClient.get<number>('/workflow/pending-count');
}

export function getWorkflowTodos(params: {
  bizType?: string;
  pageNum?: number;
  pageSize?: number;
  scope?: string;
}) {
  return requestClient.get<PageResult<WfTodoVO>>('/workflow/todos', { params });
}

export function getWorkflowFlow(bizType: string, bizId: number) {
  return requestClient.get<WfFlowDetailVO>(
    `/workflow/${bizType}/${bizId}/flow`,
  );
}

export function workflowAction(
  bizType: string,
  bizId: number,
  data: { approved: boolean; remark?: string; taskId: number },
) {
  return requestClient.post(`/workflow/${bizType}/${bizId}/action`, data);
}

export function reconcileWorkflow() {
  return requestClient.post<number>('/workflow/reconcile');
}
