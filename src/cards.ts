/**
 * Definitions des cartes et composition du paquet.
 *
 * Le paquet compte 106 cartes. Les sous-totaux sont verifies par les tests : c'est le
 * genre de table qu'on modifie par inadvertance en refactorant, et une erreur d'une carte
 * ne se voit qu'apres plusieurs parties.
 */

import type {
  Card,
  CardInstance,
  DistanceValue,
  Hazard,
  Remedy,
  Safety,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Enumerations ordonnees                                              */
/* ------------------------------------------------------------------ */

/**
 * Ordre fixe et exhaustif de chaque famille.
 *
 * Ces listes servent de source d'iteration deterministe : la construction du paquet doit
 * produire exactement la meme sequence a chaque appel, sinon le melange seede ne rejoue
 * pas la meme partie (cf. rng + test de partie complete deterministe).
 */
export const DISTANCE_VALUES: readonly DistanceValue[] = [25, 50, 75, 100, 200];

export const HAZARDS: readonly Hazard[] = [
  'stop',
  'speedLimit',
  'outOfGas',
  'flatTire',
  'accident',
];

export const REMEDIES: readonly Remedy[] = [
  'roll',
  'endOfLimit',
  'gas',
  'spareTire',
  'repairs',
];

export const SAFETIES: readonly Safety[] = [
  'rightOfWay',
  'extraTank',
  'punctureProof',
  'drivingAce',
];

/* ------------------------------------------------------------------ */
/* Composition du paquet                                               */
/* ------------------------------------------------------------------ */

/** Bornes : 46 cartes. */
export const DISTANCE_COUNTS: Readonly<Record<DistanceValue, number>> = {
  25: 10,
  50: 10,
  75: 10,
  100: 12,
  200: 4,
};

/** Attaques : 18 cartes. */
export const HAZARD_COUNTS: Readonly<Record<Hazard, number>> = {
  stop: 5,
  speedLimit: 4,
  outOfGas: 3,
  flatTire: 3,
  accident: 3,
};

/** Parades : 38 cartes. */
export const REMEDY_COUNTS: Readonly<Record<Remedy, number>> = {
  roll: 14,
  endOfLimit: 6,
  gas: 6,
  spareTire: 6,
  repairs: 6,
};

/** Bottes : 4 cartes, une seule de chaque. */
export const SAFETY_COUNTS: Readonly<Record<Safety, number>> = {
  rightOfWay: 1,
  extraTank: 1,
  punctureProof: 1,
  drivingAce: 1,
};

export const DECK_SIZE = 106;

/* ------------------------------------------------------------------ */
/* Relations attaque / parade / botte                                  */
/* ------------------------------------------------------------------ */

/** La parade qui leve une attaque donnee. */
export const REMEDY_FOR_HAZARD: Readonly<Record<Hazard, Remedy>> = {
  stop: 'roll',
  speedLimit: 'endOfLimit',
  outOfGas: 'gas',
  flatTire: 'spareTire',
  accident: 'repairs',
};

/**
 * La botte qui immunise contre une attaque donnee.
 *
 * `rightOfWay` (vehicule prioritaire) couvre deux attaques : le feu rouge et la limite de
 * vitesse. C'est la seule relation non bijective de la table, et la source habituelle des
 * bugs sur cette botte.
 */
export const SAFETY_FOR_HAZARD: Readonly<Record<Hazard, Safety>> = {
  stop: 'rightOfWay',
  speedLimit: 'rightOfWay',
  outOfGas: 'extraTank',
  flatTire: 'punctureProof',
  accident: 'drivingAce',
};

/** Relation inverse de `SAFETY_FOR_HAZARD`. */
export const HAZARDS_COVERED_BY_SAFETY: Readonly<
  Record<Safety, readonly Hazard[]>
> = {
  rightOfWay: ['stop', 'speedLimit'],
  extraTank: ['outOfGas'],
  punctureProof: ['flatTire'],
  drivingAce: ['accident'],
};

/* ------------------------------------------------------------------ */
/* Construction                                                        */
/* ------------------------------------------------------------------ */

export function distanceCard(value: DistanceValue): Card {
  return { kind: 'distance', value };
}

export function hazardCard(hazard: Hazard): Card {
  return { kind: 'hazard', hazard };
}

export function remedyCard(remedy: Remedy): Card {
  return { kind: 'remedy', remedy };
}

export function safetyCard(safety: Safety): Card {
  return { kind: 'safety', safety };
}

/**
 * Construit le paquet complet, non melange, dans un ordre deterministe.
 *
 * Les identifiants sont derives de la position dans cet ordre canonique : un meme id
 * designe toujours la meme carte d'une partie a l'autre, ce qui rend les logs et les
 * scenarios de test lisibles sans avoir a inspecter l'etat.
 */
export function buildDeck(): CardInstance[] {
  const deck: CardInstance[] = [];

  for (const value of DISTANCE_VALUES) {
    for (let i = 0; i < DISTANCE_COUNTS[value]; i += 1) {
      deck.push({ id: `dist-${value}-${i}`, card: distanceCard(value) });
    }
  }

  for (const hazard of HAZARDS) {
    for (let i = 0; i < HAZARD_COUNTS[hazard]; i += 1) {
      deck.push({ id: `haz-${hazard}-${i}`, card: hazardCard(hazard) });
    }
  }

  for (const remedy of REMEDIES) {
    for (let i = 0; i < REMEDY_COUNTS[remedy]; i += 1) {
      deck.push({ id: `rem-${remedy}-${i}`, card: remedyCard(remedy) });
    }
  }

  for (const safety of SAFETIES) {
    for (let i = 0; i < SAFETY_COUNTS[safety]; i += 1) {
      deck.push({ id: `saf-${safety}-${i}`, card: safetyCard(safety) });
    }
  }

  return deck;
}

/* ------------------------------------------------------------------ */
/* Predicats de lecture                                                */
/* ------------------------------------------------------------------ */

export function isDistance(
  card: Card,
): card is Extract<Card, { kind: 'distance' }> {
  return card.kind === 'distance';
}

export function isHazard(card: Card): card is Extract<Card, { kind: 'hazard' }> {
  return card.kind === 'hazard';
}

export function isRemedy(card: Card): card is Extract<Card, { kind: 'remedy' }> {
  return card.kind === 'remedy';
}

export function isSafety(card: Card): card is Extract<Card, { kind: 'safety' }> {
  return card.kind === 'safety';
}
