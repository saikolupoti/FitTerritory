export const GOAL_MIN = 1, GOAL_MAX = 100; // km a week

export function readGoal(userId) {
  try {
    const value = Number(localStorage.getItem(`ft-goal-${userId}`));
    return Number.isInteger(value) && value >= GOAL_MIN && value <= GOAL_MAX ? value : 10;
  } catch { return 10; }
}
