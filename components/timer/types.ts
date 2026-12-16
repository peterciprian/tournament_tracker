export type Fencer = "A" | "B";
export type CardColor = "Yellow" | "Red" | "Black";

export type CardEntry = {
  id: string | number;
  fencer: Fencer;
  color: CardColor;
};

export type Match = {
  id: string;
  tournamentId: string;
  tournamentName: string;
  name: string;
  durationSeconds: number;
  remainingMs: number;
  running: boolean;
  startedAt: string | null;
  scoreA: number;
  scoreB: number;
  version: number;
  cards: CardEntry[];
};

export function formatTime(milliseconds: number) {
  const negative = milliseconds < 0;
  const seconds = negative
    ? Math.ceil(Math.abs(milliseconds) / 1000)
    : Math.ceil(milliseconds / 1000);
  return `${negative ? "−" : ""}${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
