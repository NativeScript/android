const counts = (globalThis.__queryIdentityEvaluations ??= {});
counts[import.meta.url] = (counts[import.meta.url] || 0) + 1;

export const url = import.meta.url;
