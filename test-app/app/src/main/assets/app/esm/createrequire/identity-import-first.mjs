// Reached by import() first, then by require(): both must see this one
// evaluation.
const counts = globalThis.__nsIdentityEvaluations || (globalThis.__nsIdentityEvaluations = {});
counts.importFirst = (counts.importFirst || 0) + 1;

export const token = {};
