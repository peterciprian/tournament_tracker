type Entrant = { id: string; name: string; club: string };
type Mode = "maximum" | "count";

// Stable ordering and fixed target sizes make the same roster and choices reproducible.
export function generatePools(entrants: Entrant[], mode: Mode, value: number): string[][] {
  if (entrants.length < 2) throw new Error("At least two registered entrants are needed to create pools.");
  if ((mode !== "maximum" && mode !== "count") || !Number.isInteger(value) || value < 1 || value > 2147483647) {
    throw new Error("Choose a positive whole number for the pool setting.");
  }
  if (new Set(entrants.map((entrant) => entrant.id)).size !== entrants.length) {
    throw new Error("The entrant list contains duplicate IDs.");
  }
  const count = mode === "maximum" ? Math.ceil(entrants.length / value) : value;
  if (count > entrants.length) throw new Error("The number of pools cannot exceed the number of entrants.");

  const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  const groups = new Map<string, Entrant[]>();
  for (const entrant of entrants) {
    const club = entrant.club.trim().toLowerCase();
    const group = groups.get(club) || [];
    group.push(entrant);
    groups.set(club, group);
  }
  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || compare(a[0], b[0]));
  const pools: string[][] = Array.from({ length: count }, () => []);
  const clubCounts = Array.from({ length: count }, () => new Map<string, number>());
  const sizes = pools.map((_, index) => Math.floor(entrants.length / count) + (index < entrants.length % count ? 1 : 0));
  for (const [club, members] of ordered) {
    members.sort((a, b) => compare(a.id, b.id));
    for (const member of members) {
      let best = -1;
      for (let index = 0; index < count; index++) {
        if (pools[index].length >= sizes[index]) continue;
        if (best === -1 ||
          (clubCounts[index].get(club) || 0) < (clubCounts[best].get(club) || 0) ||
          ((clubCounts[index].get(club) || 0) === (clubCounts[best].get(club) || 0) && pools[index].length < pools[best].length)) best = index;
      }
      pools[best].push(member.id);
      clubCounts[best].set(club, (clubCounts[best].get(club) || 0) + 1);
    }
  }
  return pools;
}
