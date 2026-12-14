/** 分页查询参数 */
export interface PageQuery {
  pageNum?: number;
  pageSize?: number;
}

/** 与后端 PageQuery @Max(100) 一致 */
export const MAX_PAGE_SIZE = 100;

/** 分页响应 */
export interface PageResult<T> {
  records: T[];
  total: number;
  pageNum: number;
  pageSize: number;
  pages: number;
}

export interface DepartmentVO {
  children?: DepartmentVO[];
  deptCode: string;
  deptName: string;
  id: number;
  leaderId?: number;
  leaderName?: string;
  parentId: number;
  sortOrder?: number;
  status: number;
}

export interface PositionVO {
  deptId: number;
  deptName?: string;
  id: number;
  level: number;
  positionCode: string;
  positionName: string;
  status: number;
}

export interface EmployeeCreateParams {
  deptId: number;
  email?: string;
  empNo: string;
  employmentType?: number;
  gender?: number;
  hireDate: string;
  managerEmployeeId?: null | number;
  name: string;
  password: string;
  phone?: string;
  positionId: number;
  roleCode?: string;
  status?: number;
  username?: string;
}

export interface EmployeeUpdateParams {
  deptId?: number;
  email?: string;
  employmentType?: number;
  gender?: number;
  /** 直属上级；传 null 表示改为由部门负责人审批 */
  managerEmployeeId?: null | number;
  name?: string;
  /** 仅超级管理员可传，用于重置登录密码 */
  password?: string;
  phone?: string;
  positionId?: number;
  /** 仅 HR/超管可修改系统角色 */
  roleCode?: string;
  status?: number;
  /** 登录用户名。仅人事或超级管理员可修改 */
  username?: string;
}

export interface EmployeeVO {
  avatar?: string;
  companySeniorityYears?: number;
  deptId: number;
  deptName?: string;
  effectiveSeniorityYears?: number;
  email?: string;
  empNo: string;
  employmentType?: number;
  gender?: number;
  hireDate: string;
  id: number;
  idCard?: string;
  managerEmployeeId?: number;
  managerName?: string;
  name: string;
  phone?: string;
  positionId: number;
  positionName?: string;
  probationEnd?: string;
  remark?: string;
  /** 系统角色编码 */
  roleCode?: string;
  seniorityAdjustYears?: number;
  /** 登录用户名，不是工号 */
  username?: string;
  status: number;
}

export interface AttendanceVO {
  attendDate: string;
  checkIn?: string;
  checkOut?: string;
  empNo?: string;
  employeeId: number;
  employeeName?: string;
  id: number;
  remark?: string;
  status: number;
  workHours?: number;
}

export interface LeaveTypeVO {
  id: number;
  maxDays?: null | number;
  status: number;
  typeCode: string;
  typeName: string;
}

export interface LeaveRequestVO {
  actionableByMe?: boolean;
  cancellableByMe?: boolean;
  currentAssigneeHint?: string;
  currentNodeLabel?: string;
  days: number;
  employeeName?: string;
  endTime: string;
  id: number;
  leaveType?: string;
  reason: string;
  startTime: string;
  status: number;
}

export interface LeaveBalanceVO {
  employeeId: number;
  employeeName?: string;
  id: number;
  leaveTypeCode?: string;
  leaveTypeId: number;
  leaveTypeName?: string;
  pendingDays: number;
  quotaDays: number;
  remainingDays: number;
  usedDays: number;
  year: number;
}

export interface SalaryVO {
  actualSalary: number;
  baseSalary: number;
  bonus?: number;
  deduction?: number;
  empNo?: string;
  employeeId: number;
  employeeName?: string;
  id: number;
  payDate?: string;
  positionId?: number;
  positionName?: string;
  remark?: string;
  salaryMonth: string;
  seniorityPay?: number;
  seniorityYears?: number;
  status: number;
  taskBonus?: number;
  socialInsurance?: number;
  housingFund?: number;
  incomeTax?: number;
  versionNo?: number;
  locked?: number;
  traceDetail?: string;
  adjustPending?: number;
}
