// The days of this week so far, Monday first, as [from, to] in this device's time zone.
export function weekDays(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sinceMonday = (today.getDay() + 6) % 7;
  return Array.from({ length: sinceMonday + 1 }, (_, i) => {
    const day = (offset) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday + offset);
    return [day(i), day(i + 1)];
  });
}

export const GOAL_MIN = 1, GOAL_MAX = 100; // km a week

export function readGoal(userId) {
  try {
    const value = Number(localStorage.getItem(`ft-goal-${userId}`));
    return Number.isInteger(value) && value >= GOAL_MIN && value <= GOAL_MAX ? value : 10;
  } catch { return 10; }
}
