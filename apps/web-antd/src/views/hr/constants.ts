/** 通用启用/禁用 */
export const COMMON_STATUS: Record<number, string> = {
  0: '禁用',
  1: '启用',
};

/** 员工性别 */
export const GENDER_MAP: Record<number, string> = {
  1: '男',
  2: '女',
};

/** 用工类型 */
export const EMPLOYMENT_TYPE_MAP: Record<number, string> = {
  1: '全职',
  2: '兼职',
  3: '实习',
};

/** 员工状态 */
export const EMPLOYEE_STATUS_MAP: Record<number, string> = {
  1: '在职',
  2: '试用期',
  3: '离职',
  4: '退休',
};

/** 岗位职级 */
export const POSITION_LEVEL_MAP: Record<number, string> = {
  1: '普通',
  2: '主管',
  3: '经理',
  4: '总监',
};

/** 考勤状态 */
export const ATTENDANCE_STATUS_MAP: Record<number, string> = {
  1: '正常',
  2: '迟到',
  3: '早退',
  4: '缺勤',
  5: '请假',
  6: '外勤',
};

/** 请假申请状态 */
export const LEAVE_REQUEST_STATUS_MAP: Record<number, string> = {
  0: '待审批',
  1: '已通过',
  2: '已拒绝',
  3: '已撤销',
};

/** 薪资状态 */
export const SALARY_STATUS_MAP: Record<number, string> = {
  0: '待发放',
  1: '已发放',
};

/** 任务整体状态 */
export const TASK_STATUS_MAP: Record<number, string> = {
  0: '待接收',
  1: '进行中',
  2: '已完成',
  3: '已关闭',
};

/** 任务执行人状态 */
export const TASK_ASSIGNEE_STATUS_MAP: Record<number, string> = {
  0: '待接收',
  1: '进行中',
  2: '已完成',
  3: '已驳回',
  4: '已关闭',
};

/** 任务优先级 */
export const TASK_PRIORITY_MAP: Record<number, string> = {
  1: '低',
  2: '中',
  3: '高',
};

export const TASK_PRIORITY_COLOR: Record<number, string> = {
  1: 'default',
  2: 'processing',
  3: 'error',
};

/** 入离职清单事项状态 */
export const CHECKLIST_ITEM_STATUS_MAP: Record<number, string> = {
  0: '待处理',
  1: '已完成',
};


/** 节假日类型 */
export const HOLIDAY_TYPE_MAP: Record<string, string> = {
  PUBLIC: '法定假',
  COMPANY: '公司假',
  WORKDAY: '调休上班',
};

export const HOLIDAY_TYPE_COLOR: Record<string, string> = {
  PUBLIC: 'red',
  COMPANY: 'blue',
  WORKDAY: 'orange',
};

/** 排班日类型 */
export const SCHEDULE_DAY_TYPE_MAP: Record<string, string> = {
  WORK: '工作日',
  OFF: '休息日',
};


/** 通用启用/禁用色 */
export const COMMON_STATUS_COLOR: Record<number, string> = {
  0: 'error',
  1: 'success',
};

/** 员工状态色 */
export const EMPLOYEE_STATUS_COLOR: Record<number, string> = {
  1: 'blue',
  2: 'orange',
  3: 'default',
  4: 'purple',
};

/** 考勤状态色 */
export const ATTENDANCE_STATUS_COLOR: Record<number, string> = {
  1: 'success',
  2: 'warning',
  3: 'orange',
  4: 'error',
  5: 'processing',
  6: 'cyan',
};

/** 请假/加班等审批申请状态色 */
export const LEAVE_REQUEST_STATUS_COLOR: Record<number, string> = {
  0: 'processing',
  1: 'success',
  2: 'error',
  3: 'default',
};

/** 薪资状态色 */
export const SALARY_STATUS_COLOR: Record<number, string> = {
  0: 'orange',
  1: 'success',
};

/** 任务整体状态色 */
export const TASK_STATUS_COLOR: Record<number, string> = {
  0: 'default',
  1: 'processing',
  2: 'success',
  3: 'default',
};

/** 任务执行人状态色 */
export const TASK_ASSIGNEE_STATUS_COLOR: Record<number, string> = {
  0: 'default',
  1: 'processing',
  2: 'success',
  3: 'error',
  4: 'default',
};

/** 入离职清单事项状态色 */
export const CHECKLIST_ITEM_STATUS_COLOR: Record<number, string> = {
  0: 'processing',
  1: 'success',
};

/** 项目状态 */
export const PROJECT_STATUS_MAP: Record<number, string> = {
  0: '规划中',
  1: '进行中',
  2: '已完成',
  3: '已关闭',
};

export const PROJECT_STATUS_COLOR: Record<number, string> = {
  0: 'default',
  1: 'processing',
  2: 'success',
  3: 'default',
};

/** 合同状态 */
export const CONTRACT_STATUS_MAP: Record<string, string> = {
  ACTIVE: '生效中',
  EXPIRED: '已到期',
  TERMINATED: '已终止',
  DRAFT: '草稿',
};

export const CONTRACT_STATUS_COLOR: Record<string, string> = {
  ACTIVE: 'success',
  EXPIRED: 'warning',
  TERMINATED: 'error',
  DRAFT: 'default',
};

/** 退休单状态（0待审 1已通过待生效 2已驳回 4已生效） */
export const RETIRE_STATUS_MAP: Record<number, string> = {
  0: '待审批',
  1: '待生效',
  2: '已驳回',
  4: '已生效',
};

export const RETIRE_STATUS_COLOR: Record<number, string> = {
  0: 'processing',
  1: 'orange',
  2: 'error',
  4: 'success',
};

/** 发放类状态（0待发 1已发）同薪资 */
export const PAYMENT_STATUS_MAP = SALARY_STATUS_MAP;
export const PAYMENT_STATUS_COLOR = SALARY_STATUS_COLOR;

export function mapLabel(
  map: Record<string | number, string>,
  value: null | number | string | undefined,
  fallback = '-',
): string {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  return map[value as keyof typeof map] ?? String(value);
}


export function statusTagColor(
  map: Record<string | number, string>,
  value: null | number | string | undefined,
  fallback = 'default',
): string {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }
  return map[value as keyof typeof map] ?? fallback;
}

export function flattenDepartments<
  T extends { children?: T[]; deptName: string; id: number; parentId?: number },
>(tree: T[]): T[] {
  const result: T[] = [];
  const walk = (nodes: T[]) => {
    nodes.forEach((node) => {
      result.push(node);
      if (node.children?.length) {
        walk(node.children);
      }
    });
  };
  walk(tree);
  return result;
}

/** 扁平化部门树并生成带层级缩进的下拉标签 */
export function flattenDepartmentOptions(
  tree: {
    children?: typeof tree;
    deptName: string;
    id: number;
    parentId?: number;
  }[],
  prefix = '',
): { label: string; value: number }[] {
  const result: { label: string; value: number }[] = [];
  for (const node of tree) {
    const isRoot =
      node.parentId === undefined ||
      node.parentId === null ||
      node.parentId === 0;
    const label = isRoot
      ? `${node.deptName}（公司）`
      : `${prefix}${node.deptName}`;
    result.push({ label, value: node.id });
    if (node.children?.length) {
      result.push(...flattenDepartmentOptions(node.children, `${prefix}　`));
    }
  }
  return result;
}
