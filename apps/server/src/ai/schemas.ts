import {
  aiDietOutputSchema,
  aiWorkoutOutputSchema,
  type AiDietOutput,
  type AiWorkoutOutput,
} from '@fitapp/contracts';

/**
 * The LLM is only allowed to choose descriptive items. Numeric nutrition
 * fields returned by a provider are intentionally discarded: the authoritative
 * calorie and macro values live in the deterministic target columns.
 */
export function parseDietOutput(value: unknown): AiDietOutput {
  return aiDietOutputSchema.parse(value);
}

export function sanitizeDietOutput(output: AiDietOutput) {
  return {
    meals: output.meals.map((meal) => ({
      name: meal.name,
      ...(meal.time ? { time: meal.time } : {}),
      items: meal.items.map((item) => ({ food: item.food, qty: item.qty, unit: item.unit })),
      ...(meal.notes ? { notes: meal.notes } : {}),
    })),
    ...(output.notes ? { notes: output.notes } : {}),
  };
}

export function parseWorkoutOutput(value: unknown): AiWorkoutOutput {
  return aiWorkoutOutputSchema.parse(value);
}

export function sanitizeWorkoutOutput(output: AiWorkoutOutput) {
  return {
    sessions: output.sessions.map((session) => ({
      day: session.day,
      focus: session.focus,
      exercises: session.exercises.map((exercise) => ({
        name: exercise.name,
        sets: exercise.sets,
        reps: exercise.reps,
        ...(exercise.rest_s === undefined ? {} : { rest_s: exercise.rest_s }),
        ...(exercise.notes ? { notes: exercise.notes } : {}),
      })),
    })),
    ...(output.notes ? { notes: output.notes } : {}),
  };
}

