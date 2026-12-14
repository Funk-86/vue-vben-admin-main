// Durations in milliseconds. Keep the normal request timeout for interactive queries.
export const HR_TIMEOUTS = {
  ai: 150_000,
  batch: 300_000,
  export: 120_000,
  recording: 120_000,
} as const;
