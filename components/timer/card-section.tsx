import styles from "./timer-screen.module.css";
import type { CardColor, CardEntry, Fencer } from "./types";

type CardSectionProps = {
  cards: CardEntry[];
  selectedFencer: Fencer;
  onFencerChange: (fencer: Fencer) => void;
  onAddCard: (color: CardColor) => void;
};

const cardSwatchClasses: Record<CardColor, string> = {
  Yellow: styles.yellowSwatch,
  Red: styles.redSwatch,
  Black: styles.blackSwatch,
};

export default function CardSection({
  cards,
  selectedFencer,
  onFencerChange,
  onAddCard,
}: CardSectionProps) {
  return (
    <section className={styles.cardPanel} aria-labelledby="cards-heading">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>NO AUTOMATIC EFFECTS</p>
          <h2 id="cards-heading">Card entry</h2>
        </div>
        <span className={styles.localBadge}>Local only</span>
      </div>

      <label className={styles.selectLabel} htmlFor="card-fencer">
        Add a demo card to
      </label>
      <select
        id="card-fencer"
        className={styles.fencerSelect}
        value={selectedFencer}
        onChange={(event) => onFencerChange(event.target.value as Fencer)}
      >
        <option value="A">Fencer A</option>
        <option value="B">Fencer B</option>
      </select>

      <div className={styles.cardButtons} aria-label="Choose demo card type">
        <button
          className={`${styles.cardButton} ${styles.yellowButton}`}
          type="button"
          onClick={() => onAddCard("Yellow")}
          aria-label="Add yellow card to local demo list"
        >
          <span className={`${styles.cardSwatch} ${styles.yellowSwatch}`} aria-hidden="true" />
          Yellow
        </button>
        <button
          className={`${styles.cardButton} ${styles.redButton}`}
          type="button"
          onClick={() => onAddCard("Red")}
          aria-label="Add red card to local demo list"
        >
          <span className={`${styles.cardSwatch} ${styles.redSwatch}`} aria-hidden="true" />
          Red
        </button>
        <button
          className={`${styles.cardButton} ${styles.blackButton}`}
          type="button"
          onClick={() => onAddCard("Black")}
          aria-label="Add black card to local demo list"
        >
          <span className={`${styles.cardSwatch} ${styles.blackSwatch}`} aria-hidden="true" />
          Black
        </button>
      </div>

      <div className={styles.cardLog}>
        <h3>
          Preview entries <span>({cards.length})</span>
        </h3>
        {cards.length === 0 ? (
          <p className={styles.emptyState}>No demo cards added.</p>
        ) : (
          <ul className={styles.cardList} aria-label="Local demo card entries">
            {cards.map((card) => (
              <li key={card.id}>
                <span
                  className={`${styles.cardSwatch} ${cardSwatchClasses[card.color]}`}
                  aria-hidden="true"
                />
                <span>{card.color} card</span>
                <span className={styles.cardFor}>Fencer {card.fencer}</span>
              </li>
            ))}
          </ul>
        )}
        <p className={styles.cardFootnote}>
          Entries are not saved. No penalty or result is inferred.
        </p>
      </div>
    </section>
  );
}
