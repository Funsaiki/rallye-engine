/**
 * Types du domaine.
 *
 * Etape 1 du plan de livraison : seuls les types necessaires a la composition du paquet
 * sont definis ici. Les types d'etat de manche (PlayerState, RoundState, Action...)
 * arrivent a l'etape 2 avec le reducteur.
 */

export type DistanceValue = 25 | 50 | 75 | 100 | 200;

/** Attaques. `speedLimit` vit sur une pile distincte des quatre autres (cf. rules). */
export type Hazard = 'stop' | 'speedLimit' | 'outOfGas' | 'flatTire' | 'accident';

/** Parades. `roll` (feu vert) sert aussi de demarrage sur une pile vide. */
export type Remedy = 'roll' | 'endOfLimit' | 'gas' | 'spareTire' | 'repairs';

/** Bottes : immunite definitive pour la manche. */
export type Safety = 'rightOfWay' | 'extraTank' | 'punctureProof' | 'drivingAce';

export type Card =
  | { kind: 'distance'; value: DistanceValue }
  | { kind: 'hazard'; hazard: Hazard }
  | { kind: 'remedy'; remedy: Remedy }
  | { kind: 'safety'; safety: Safety };

export type CardKind = Card['kind'];

/**
 * Carte en jeu, identifiee de facon stable.
 *
 * L'identite est portee par l'instance et non par la carte : deux feux verts sont
 * interchangeables pour les regles, mais l'UI a besoin de les distinguer pour animer
 * un deplacement main -> pile sans faire clignoter tout le tableau.
 */
export interface CardInstance {
  readonly id: string;
  readonly card: Card;
}
