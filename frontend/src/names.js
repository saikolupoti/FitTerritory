// The same limits as the server.
export const NAME_MAX = 24;
export const nameLength = (name) => [...name.trim()].length;
export const isUnnamed = (name) => /^Base #\d+( \(part \d+\))?$/.test(name || '');

export function nameIdeas({ username, city, at = new Date() }) {
  const hour = at.getHours();
  const time = hour < 5 ? 'Night' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 21 ? 'Evening' : 'Night';
  return [city && `${city} Fort`, `${time} Loop`, username && `${username} Nagar`].filter((name) => name && nameLength(name) <= NAME_MAX);
}
