/**
 * Types du domaine.
 *
 * Tout est declare `readonly` : le reducteur ne mute jamais l'etat d'entree (cf. rules.ts),
 * et le compilateur est le moyen le moins couteux de le garantir.
 */

export type PlayerId = string;

/**
 * Une equipe par joueur en v1. Le mode equipes (§2) n'est pas implemente, mais la notion
 * existe des le depart pour que les regles de ciblage n'aient pas a etre reecrites : on
 * n'attaque pas un allie, ce qui se reduit a « on ne s'attaque pas soi-meme » en v1.
 */
export type TeamId = string;

export type DistanceValue = 25 | 50 | 75 | 100 | 200;

/** Attaques. `speedLimit` vit sur une pile distincte des quatre autres. */
export type Hazard = 'stop' | 'speedLimit' | 'outOfGas' | 'flatTire' | 'accident';

/** Parades. `roll` (feu vert) sert aussi de demarrage sur une pile vide. */
export type Remedy = 'roll' | 'endOfLimit' | 'gas' | 'spareTire' | 'repairs';

/** Bottes : immunite definitive pour la manche. */
export type Safety = 'rightOfWay' | 'extraTank' | 'punctureProof' | 'drivingAce';

export type Card =
  | { readonly kind: 'distance'; readonly value: DistanceValue }
  | { readonly kind: 'hazard'; readonly hazard: Hazard }
  | { readonly kind: 'remedy'; readonly remedy: Remedy }
  | { readonly kind: 'safety'; readonly safety: Safety };

export type CardKind = Card['kind'];

export type DistanceCard = Extract<Card, { kind: 'distance' }>;
export type HazardCard = Extract<Card, { kind: 'hazard' }>;
export type RemedyCard = Extract<Card, { kind: 'remedy' }>;
export type SafetyCard = Extract<Card, { kind: 'safety' }>;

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

/* ------------------------------------------------------------------ */
/* Etat                                                                */
/* ------------------------------------------------------------------ */

export interface PlayerState {
  readonly id: PlayerId;
  readonly teamId: TeamId;
  /** 6 cartes hors resolution, 7 entre la pioche et la pose. */
  readonly hand: readonly CardInstance[];
  /** Attaques et parades, limite de vitesse exclue. */
  readonly battlePile: readonly CardInstance[];
  /** Limite de vitesse et fin de limite, independante de la pile de bataille. */
  readonly speedPile: readonly CardInstance[];
  /** Bornes posees. Le total est derive : le decompte a besoin du detail. */
  readonly distancePile: readonly CardInstance[];
  /** Bottes posees, visibles de tous. */
  readonly safeties: readonly Safety[];
  /** Sous-ensemble de `safeties` : celles jouees en coup-fourre. */
  readonly coupFourres: readonly Safety[];
  readonly connected: boolean;
}

export type RoundEndReason = 'distance' | 'exhaustion';

export type Phase =
  /** Le joueur courant doit piocher. */
  | { readonly kind: 'draw' }
  /** Le joueur courant doit poser ou defausser. */
  | { readonly kind: 'play' }
  /**
   * Une attaque est en vol : elle a quitte la main de l'attaquant mais n'a pas encore
   * touche sa cible, qui detient la botte correspondante et peut la contrer.
   *
   * La fenetre n'est ouverte que si la cible detient effectivement la botte (§5.4) :
   * `currentPlayer` reste l'attaquant, mais le seul joueur a pouvoir agir est `target`.
   */
  | {
      readonly kind: 'coupFourreWindow';
      readonly attacker: PlayerId;
      readonly target: PlayerId;
      readonly hazard: CardInstance;
    }
  | {
      readonly kind: 'roundOver';
      readonly winner: PlayerId | null;
      readonly reason: RoundEndReason;
    };

export type PhaseKind = Phase['kind'];

export interface RoundState {
  readonly players: Readonly<Record<PlayerId, PlayerState>>;
  readonly order: readonly PlayerId[];
  readonly currentPlayer: PlayerId;
  readonly phase: Phase;
  readonly drawPile: readonly CardInstance[];
  readonly discardPile: readonly CardInstance[];
  /** Etat du PRNG, serialisable : tout l'aleatoire du moteur passe par la. */
  readonly rngState: number;
  readonly log: readonly LogEntry[];
}

/* ------------------------------------------------------------------ */
/* Evenements                                                          */
/* ------------------------------------------------------------------ */

/**
 * Evenements produits par une action. Ils servent au journal de partie et aux animations.
 *
 * Ils sont structures et non textuels : la mise en forme des phrases appartient au client,
 * qui seul sait quel joueur regarde.
 */
export type GameEvent =
  | { readonly type: 'roundStarted'; readonly firstPlayer: PlayerId }
  | { readonly type: 'drew'; readonly player: PlayerId }
  | {
      readonly type: 'distancePlayed';
      readonly player: PlayerId;
      readonly value: DistanceValue;
      readonly total: number;
    }
  | {
      readonly type: 'hazardPlayed';
      readonly player: PlayerId;
      readonly target: PlayerId;
      readonly hazard: Hazard;
    }
  | {
      readonly type: 'remedyPlayed';
      readonly player: PlayerId;
      readonly remedy: Remedy;
    }
  | {
      readonly type: 'safetyPlayed';
      readonly player: PlayerId;
      readonly safety: Safety;
      readonly coupFourre: boolean;
    }
  /**
   * L'ouverture de la fenetre revele que la cible detient la botte. C'est assume : le
   * choix inverse (fenetre systematique) revelerait l'information par son absence de
   * declenchement, en plus de ralentir chaque attaque.
   */
  | { readonly type: 'coupFourreWindowOpened'; readonly target: PlayerId }
  | { readonly type: 'coupFourreDeclined'; readonly player: PlayerId }
  | {
      readonly type: 'discarded';
      readonly player: PlayerId;
      readonly card: Card;
    }
  | { readonly type: 'turnChanged'; readonly player: PlayerId }
  | {
      readonly type: 'roundEnded';
      readonly winner: PlayerId | null;
      readonly reason: RoundEndReason;
    };

export interface LogEntry {
  readonly seq: number;
  readonly event: GameEvent;
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

export type Action =
  | { readonly type: 'draw'; readonly player: PlayerId }
  | {
      readonly type: 'playDistance';
      readonly player: PlayerId;
      readonly cardId: string;
    }
  | {
      readonly type: 'playHazard';
      readonly player: PlayerId;
      readonly cardId: string;
      readonly target: PlayerId;
    }
  | {
      readonly type: 'playRemedy';
      readonly player: PlayerId;
      readonly cardId: string;
    }
  | {
      readonly type: 'playSafety';
      readonly player: PlayerId;
      readonly cardId: string;
    }
  | {
      readonly type: 'coupFourre';
      readonly player: PlayerId;
      readonly cardId: string;
    }
  | { readonly type: 'declineCoupFourre'; readonly player: PlayerId }
  | {
      readonly type: 'discard';
      readonly player: PlayerId;
      readonly cardId: string;
    };

export type ActionType = Action['type'];

/**
 * Motif de rejet d'une action.
 *
 * Structure et non textuel, pour deux raisons : le client doit pouvoir en deriver un
 * message localise et un etat visuel (carte grisee, cible interdite), et le serveur doit
 * pouvoir distinguer un desynchronisme benin d'une tentative de triche.
 */
export type RuleViolation =
  | { readonly code: 'unknownPlayer'; readonly player: PlayerId }
  | { readonly code: 'notYourTurn'; readonly currentPlayer: PlayerId }
  | { readonly code: 'wrongPhase'; readonly phase: PhaseKind }
  | { readonly code: 'roundOver' }
  | { readonly code: 'cardNotInHand'; readonly cardId: string }
  | { readonly code: 'wrongCardKind'; readonly expected: CardKind }
  | { readonly code: 'drawPileEmpty' }
  /** Pose de borne : il faut un feu vert, ou la botte Vehicule prioritaire. */
  | { readonly code: 'notRolling' }
  | { readonly code: 'speedLimited'; readonly maxValue: number }
  | {
      readonly code: 'wouldExceedTarget';
      readonly total: number;
      readonly target: number;
    }
  | { readonly code: 'twoHundredLimitReached'; readonly limit: number }
  /** Attaque : la cible est soi-meme ou un coequipier. */
  | { readonly code: 'targetIsAlly'; readonly target: PlayerId }
  | { readonly code: 'targetImmune'; readonly safety: Safety }
  | { readonly code: 'targetNotRolling' }
  | { readonly code: 'targetAlreadySpeedLimited' }
  | { readonly code: 'noHazardToRemedy' }
  | { readonly code: 'remedyMismatch'; readonly hazard: Hazard | null }
  | { readonly code: 'alreadyRolling' }
  | { readonly code: 'notSpeedLimited' }
  | { readonly code: 'safetyAlreadyPlayed'; readonly safety: Safety }
  | { readonly code: 'noCoupFourreWindow' }
  | { readonly code: 'notCoupFourreTarget'; readonly target: PlayerId }
  | { readonly code: 'wrongSafetyForCoupFourre'; readonly expected: Safety };

export type ReduceResult =
  | {
      readonly ok: true;
      readonly state: RoundState;
      readonly events: readonly GameEvent[];
    }
  | { readonly ok: false; readonly error: RuleViolation };
