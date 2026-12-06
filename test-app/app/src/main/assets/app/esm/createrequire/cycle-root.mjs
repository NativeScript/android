// Statically imports a module that require()s this one while it is still
// evaluating.
import { attempt } from "./cycle-requirer.mjs";

export const outcome = attempt;
