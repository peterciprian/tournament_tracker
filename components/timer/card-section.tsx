import styles from "./timer-screen.module.css";
import type { CardColor, CardEntry, Fencer } from "./types";

export default function CardSection({ cards, selectedFencer, disabled, onFencerChange, onAddCard, nameA = "Fencer A", nameB = "Fencer B" }: {
  cards: CardEntry[];
  selectedFencer: Fencer;
  disabled: boolean;
  nameA?: string;
  nameB?: string;
  onFencerChange: (fencer: Fencer) => void;
  onAddCard: (color: CardColor) => void;
}) {
  const swatches: Record<CardColor, string> = { Yellow: styles.yellowSwatch, Red: styles.redSwatch, Black: styles.blackSwatch };
  return (
    <section className={styles.cardPanel} aria-labelledby="cards-heading">
      <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>NO AUTOMATIC EFFECTS</p><h2 id="cards-heading">Cards</h2></div></div>
      <label className={styles.selectLabel} htmlFor="card-fencer">Add a card to</label>
      <select id="card-fencer" className={styles.fencerSelect} value={selectedFencer} onChange={(event) => onFencerChange(event.target.value as Fencer)}>
        <option value="A">{nameA}{nameA !== "Fencer A" && " (A)"}</option><option value="B">{nameB}{nameB !== "Fencer B" && " (B)"}</option>
      </select>
      <div className={styles.cardButtons}>
        {(["Yellow", "Red", "Black"] as const).map((color) => <button key={color} className={styles.cardButton} type="button" disabled={disabled} onClick={() => onAddCard(color)}><span className={`${styles.cardSwatch} ${swatches[color]}`} aria-hidden="true" />{color}</button>)}
      </div>
      <div className={styles.cardLog}>
        <h3>Entries ({cards.length})</h3>
        {cards.length === 0 ? <p className={styles.emptyState}>No cards recorded.</p> : <ul className={styles.cardList}>{cards.map((card) => <li key={card.id}><span className={`${styles.cardSwatch} ${swatches[card.color]}`} aria-hidden="true" />{card.color} card <span className={styles.cardFor}>{card.fencer === "A" ? nameA : nameB}{(card.fencer === "A" ? nameA : nameB) !== `Fencer ${card.fencer}` && ` (${card.fencer})`}</span></li>)}</ul>}
        <p className={styles.cardFootnote}>Cards are recorded only; no penalty or result is applied automatically.</p>
      </div>
    </section>
  );
}
