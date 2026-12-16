import type { PageResult } from '#/api/hr/types';

import { requestClient } from '#/api/request';

export interface HrContractVO {
  id: number;
  contractNo: string;
  employeeId: number;
  contractType: number;
  startDate: string;
  endDate?: string;
  signDate?: string;
  status: string;
  remark?: string;
}

export function pageContracts(params: any) {
  return requestClient.get<PageResult<HrContractVO>>('/contracts', { params });
}
export function createContract(data: any) {
  return requestClient.post<number>('/contracts', data);
}
export function renewContract(id: number, data: any) {
  return requestClient.post(`/contracts/${id}/renew`, data);
}

export interface ContractRenewVO {
  id: number;
  contractId: number;
  employeeId: number;
  newEndDate: string;
  effectiveDate: string;
  createdAt: string;
  status: number;
  workflow: {
    cancellableByMe: boolean;
    effectiveByMe: boolean;
    effectNote?: string;
  };
}

export function listContractRenews(contractId: number) {
  return requestClient.get<ContractRenewVO[]>('/contracts/renews', {
    params: { contractId },
  });
}

export function cancelContractRenew(id: number) {
  return requestClient.post(`/contracts/renews/${id}/cancel`);
}

export function effectContractRenew(id: number) {
  return requestClient.post(`/contracts/renews/${id}/effect`);
}
