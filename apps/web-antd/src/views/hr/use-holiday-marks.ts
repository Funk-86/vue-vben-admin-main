import type { Dayjs } from 'dayjs';

import { ref } from 'vue';

import dayjs from 'dayjs';

import { getHolidays } from '#/api/hr/holiday';

export type DayMark = 'rest' | 'work' | null;

/**
 * Load holiday calendar marks: 休 / 班.
 * WORKDAY = makeup workday (班); other holiday types = 休.
 * Weekends without WORKDAY override also count as 休.
 */
export function useHolidayMarks() {
  const loading = ref(false);
  /** YYYY-MM-DD -> holidayType */
  const holidayMap = ref<Record<string, string>>({});
  const loadedYears = ref<Set<number>>(new Set());

  async function ensureYears(years: number[]) {
    const need = years.filter((y) => !loadedYears.value.has(y));
    if (need.length === 0) return;
    loading.value = true;
    try {
      for (const year of need) {
        const list = await getHolidays(year);
        const next = { ...holidayMap.value };
        for (const h of list || []) {
          if (h?.holidayDate) {
            next[h.holidayDate.slice(0, 10)] = (h.holidayType || 'PUBLIC').toUpperCase();
          }
        }
        holidayMap.value = next;
        loadedYears.value = new Set([...loadedYears.value, year]);
      }
    } finally {
      loading.value = false;
    }
  }

  async function ensureForDate(d: Dayjs | string | Date) {
    const date = dayjs(d);
    await ensureYears([date.year(), date.year() - 1, date.year() + 1]);
  }

  async function ensureForMonth(ym: Dayjs | string) {
    const m = dayjs(ym);
    await ensureYears([m.year(), m.year() - 1, m.year() + 1]);
  }

  function markOf(d: Dayjs | string | Date | null | undefined): DayMark {
    if (!d) return null;
    const date = dayjs(d);
    const key = date.format('YYYY-MM-DD');
    const type = holidayMap.value[key];
    if (type === 'WORKDAY') return 'work';
    if (type) return 'rest';
    const wd = date.day(); // 0=周日 .. 6=周六
    if (wd === 0 || wd === 6) return 'rest';
    return null;
  }

  function isRestDay(d: Dayjs | string | Date | null | undefined) {
    return markOf(d) === 'rest';
  }

  function holidayNameHint(d: Dayjs | string | Date | null | undefined) {
    // 预留给悬停提示；名称暂未存入 map
    return markOf(d) === 'rest' ? '休' : markOf(d) === 'work' ? '班' : '';
  }

  return {
    ensureForDate,
    ensureForMonth,
    ensureYears,
    holidayMap,
    holidayNameHint,
    isRestDay,
    loading,
    markOf,
  };
}
