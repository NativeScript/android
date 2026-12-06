// Reached by require() first, then by import(): both must see this one
// evaluation.
const counts = globalThis.__nsIdentityEvaluations || (globalThis.__nsIdentityEvaluations = {});
counts.requireFirst = (counts.requireFirst || 0) + 1;

export const token = {};
