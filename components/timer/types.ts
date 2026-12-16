export type Fencer = "A" | "B";
export type CardColor = "Yellow" | "Red" | "Black";

export type CardEntry = {
  id: number;
  fencer: Fencer;
  color: CardColor;
};
