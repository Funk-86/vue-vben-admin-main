import type { PageQuery, PageResult, SalaryVO } from './types';

import { requestClient } from '#/api/request';

import { HR_TIMEOUTS } from './timeouts';

export interface SalaryPreviewVO {
  actualSalary: number;
  baseSalary: number;
  bonus: number;
  companySeniorityYears?: number;
  deductDetail?: string;
  deduction: number;
  empNo?: string;
  employeeId: number;
  employeeName?: string;
  positionId?: number;
  positionName?: string;
  salaryCoeff?: number;
  salaryMonth: string;
  seniorityPay?: number;
  seniorityYears?: number;
  socialInsurance?: number;
  housingFund?: number;
  incomeTax?: number;
  taskBonus: number;
  tip?: string;
  traceDetail?: string;
}

export interface AttendanceDeductRuleVO {
  enabled: number;
  id: number;
  remark?: string;
  ruleCode: string;
  unitAmount: number;
}

export interface SalaryBaseDictVO {
  baseSalary: number;
  id: number;
  positionId: number;
  positionName?: string;
  remark?: string;
  status: number;
}

export interface TaskScoreBonusDictVO {
  bonusAmount: number;
  grade: number;
  gradeLabel: string;
  id: number;
  status: number;
}

export async function getSalaryList(params?: PageQuery) {
  return requestClient.get<PageResult<SalaryVO>>('/salary', { params });
}

export async function getMySalaryList(
  params?: PageQuery & { salaryMonth?: string },
) {
  return requestClient.get<PageResult<SalaryVO>>('/salary/mine', { params });
}

export async function getMySalaryById(id: number) {
  return requestClient.get<SalaryVO>(`/salary/mine/${id}`);
}

export async function exportMySalaryExcel(params?: { salaryMonth?: string }) {
  return requestClient.download<Blob>('/salary/mine/export', {
    params,
    timeout: HR_TIMEOUTS.export,
  });
}

export async function getDeductRules() {
  return requestClient.get<AttendanceDeductRuleVO[]>('/salary/deduct-rules');
}

export async function updateDeductRule(
  id: number,
  data: {
    enabled: number;
    remark?: string;
    ruleCode: string;
    unitAmount: number;
  },
) {
  return requestClient.put(`/salary/deduct-rules/${id}`, data);
}

export async function getSalaryById(id: number) {
  return requestClient.get<SalaryVO>(`/salary/${id}`);
}

export async function previewSalary(data: {
  employeeId: number;
  salaryMonth: string;
}) {
  return requestClient.post<SalaryPreviewVO>('/salary/preview', data);
}

export async function generateSalaryBatch(data: {
  employeeIds?: number[];
  salaryMonth: string;
}) {
  return requestClient.post<{
    errors: string[];
    failed: number;
    success: number;
  }>('/salary/generate-batch', data, { timeout: HR_TIMEOUTS.batch });
}

export async function createSalary(data: {
  baseSalary: number;
  bonus?: number;
  deduction?: number;
  employeeId: number;
  housingFund?: number;
  incomeTax?: number;
  positionId?: number;
  remark?: string;
  salaryMonth: string;
  seniorityPay?: number;
  seniorityYears?: number;
  socialInsurance?: number;
  taskBonus?: number;
}) {
  return requestClient.post('/salary', data);
}

export async function updateSalary(
  id: number,
  data: {
    baseSalary: number;
    bonus?: number;
    deduction?: number;
    employeeId: number;
    remark?: string;
    salaryMonth: string;
  },
) {
  return requestClient.put(`/salary/${id}`, data);
}

export async function paySalary(id: number, payDate?: string) {
  return requestClient.put(
    `/salary/${id}/pay`,
    {},
    {
      params: payDate ? { payDate } : undefined,
    },
  );
}

export async function deleteSalary(id: number) {
  return requestClient.delete(`/salary/${id}`);
}

export async function requestSalaryRecalculate(id: number, reason: string) {
  return requestClient.post(`/salary/${id}/adjust`, { reason });
}

export async function approveSalaryRecalculate(id: number) {
  return requestClient.post(`/salary/${id}/adjust/approve`);
}

export async function rejectSalaryRecalculate(id: number, reason: string) {
  return requestClient.post(`/salary/${id}/adjust/reject`, { reason });
}

export async function getRewardSwitch(salaryMonth: string) {
  return requestClient.get<{ enabled: number }>('/salary/reward-switch', {
    params: { salaryMonth },
  });
}

export async function setRewardSwitch(salaryMonth: string, enabled: boolean) {
  return requestClient.put('/salary/reward-switch', { enabled, salaryMonth });
}

export async function getStatutoryRules() {
  return requestClient.get<
    {
      enabled: number;
      id: number;
      rate: number;
      ruleCode: string;
      ruleName: string;
    }[]
  >('/salary/statutory-rules');
}

export async function updateStatutoryRate(code: string, rate: number) {
  return requestClient.put(`/salary/statutory-rules/${code}`, { rate });
}

export async function getSalaryBaseDictList() {
  return requestClient.get<SalaryBaseDictVO[]>('/salary/base-dict');
}

export async function createSalaryBaseDict(data: {
  baseSalary: number;
  positionId: number;
  remark?: string;
  status?: number;
}) {
  return requestClient.post('/salary/base-dict', data);
}

export async function updateSalaryBaseDict(
  id: number,
  data: {
    baseSalary: number;
    positionId: number;
    remark?: string;
    status?: number;
  },
) {
  return requestClient.put(`/salary/base-dict/${id}`, data);
}

export async function deleteSalaryBaseDict(id: number) {
  return requestClient.delete(`/salary/base-dict/${id}`);
}

export async function getScoreBonusDictList() {
  return requestClient.get<TaskScoreBonusDictVO[]>('/salary/score-bonus-dict');
}

export async function createScoreBonusDict(data: {
  bonusAmount: number;
  grade: number;
  gradeLabel: string;
  status?: number;
}) {
  return requestClient.post('/salary/score-bonus-dict', data);
}

export async function updateScoreBonusDict(
  id: number,
  data: {
    bonusAmount: number;
    grade: number;
    gradeLabel: string;
    status?: number;
  },
) {
  return requestClient.put(`/salary/score-bonus-dict/${id}`, data);
}

export async function deleteScoreBonusDict(id: number) {
  return requestClient.delete(`/salary/score-bonus-dict/${id}`);
}

export interface SeniorityGradeVO {
  id: number;
  maxYears: number;
  minYears: number;
  remark?: string;
  salaryCoeff: number;
  seniorityPay: number;
  status: number;
}

export async function getSeniorityGradeList() {
  return requestClient.get<SeniorityGradeVO[]>('/salary/seniority-grades');
}

export async function createSeniorityGrade(data: {
  maxYears: number;
  minYears: number;
  remark?: string;
  salaryCoeff: number;
  seniorityPay: number;
  status?: number;
}) {
  return requestClient.post('/salary/seniority-grades', data);
}

export async function updateSeniorityGrade(
  id: number,
  data: {
    maxYears: number;
    minYears: number;
    remark?: string;
    salaryCoeff: number;
    seniorityPay: number;
    status?: number;
  },
) {
  return requestClient.put(`/salary/seniority-grades/${id}`, data);
}

export async function deleteSeniorityGrade(id: number) {
  return requestClient.delete(`/salary/seniority-grades/${id}`);
}
