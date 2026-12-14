import { requestClient } from '#/api/request';

export function listRetireRecords(employeeId?: number) {
  return requestClient.get('/retire/records', { params: { employeeId } });
}
export function createRetire(data: any) {
  return requestClient.post('/retire/records', data);
}
export function effectRetire(id: number) {
  return requestClient.post(`/retire/records/${id}/effect`);
}
export function cancelRetire(id: number) {
  return requestClient.post(`/retire/records/${id}/cancel`);
}
export function stopRetirePay(id: number) {
  return requestClient.post(`/retire/records/${id}/stop-pay`);
}
export function resumeRetirePay(id: number) {
  return requestClient.post(`/retire/records/${id}/resume-pay`);
}
export function listPensionGrades() {
  return requestClient.get('/retire/pension-grades');
}
export function savePensionGrade(data: any) {
  return requestClient.post('/retire/pension-grades', data);
}
export function deletePensionGrade(id: number) {
  return requestClient.delete(`/retire/pension-grades/${id}`);
}
export function listPensionPayments(employeeId?: number) {
  return requestClient.get('/retire/pension-payments', {
    params: { employeeId },
  });
}
export function generatePensionPayments(payMonth: string) {
  return requestClient.post('/retire/pension-payments/generate', { payMonth });
}
export function markPensionPaymentPaid(id: number) {
  return requestClient.post(`/retire/pension-payments/${id}/pay`);
}
