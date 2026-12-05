// The planner contract lives in @hilvana/recipes (packages/recipes/src/planner.ts), so the harness
// measures exactly what the product runs. This file only adapts corpus cases to it.
import { PROMPT_CANDIDATE, PROMPT_VERSION, plannerSchema, systemPrompt, userMessage as message } from '@hilvana/recipes';

export { PROMPT_CANDIDATE, PROMPT_VERSION, plannerSchema, systemPrompt };

/** The user message for a corpus case. Only the planner fields of each input are sent (never test passwords). */
export function userMessage(testCase) {
  return message(testCase.instruction, testCase.inputs);
}
