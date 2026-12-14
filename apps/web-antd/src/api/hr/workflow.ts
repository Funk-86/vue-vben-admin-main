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
  createdAt?: string;
  summary?: string;
  reason?: string;
  currentNodeSeq?: number | null;
  actionableByMe?: boolean;
  nodes: WfFlowNodeVO[];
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
  return requestClient.get<WfFlowDetailVO>(`/workflow/${bizType}/${bizId}/flow`);
}

export function workflowAction(
  bizType: string,
  bizId: number,
  data: { approved: boolean; remark?: string },
) {
  return requestClient.post(`/workflow/${bizType}/${bizId}/action`, data);
}
