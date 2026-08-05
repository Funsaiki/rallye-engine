/**
 * Projection de l'etat vers ce qu'un joueur a le droit de voir.
 *
 * C'est la seule protection contre la triche par inspection du trafic reseau, et elle ne
 * coute rien : le serveur ne met jamais un `RoundState` sur le socket, seulement une
 * `PlayerView`. Deux choses en disparaissent — les mains des autres, reduites a un compte,
 * et la pioche, reduite a sa taille.
 *
 * Corollaire a garder en tete en ajoutant un champ ici : tout ce qui entre dans ce fichier
 * part sur le reseau. Le test de non-fuite serialise la vue et verifie qu'aucun
 * identifiant de carte cachee n'y apparait, quel que soit l'endroit ou on l'aurait glisse.
 */

import {
  distanceTotal,
  isRolling,
  isSpeedLimited,
  legalActions,
  top,
} from './rules.js';
import type {
  Action,
  CardInstance,
  LogEntry,
  Phase,
  PlayerId,
  PlayerState,
  RoundState,
  Safety,
  TeamId,
} from './types.js';

/** Le tableau d'un joueur : uniquement des cartes posees, donc entierement public. */
export interface PlayerBoardView {
  readonly id: PlayerId;
  readonly teamId: TeamId;
  /** Les cartes elles-memes restent cachees. */
  readonly handCount: number;
  readonly battlePile: readonly CardInstance[];
  readonly speedPile: readonly CardInstance[];
  readonly distancePile: readonly CardInstance[];
  readonly distance: number;
  readonly safeties: readonly Safety[];
  readonly coupFourres: readonly Safety[];
  /**
   * Etats derives des regles, calcules ici plutot que reimplementes cote client : le
   * moteur reste la seule source de verite, meme pour un simple badge « arrete ».
   */
  readonly rolling: boolean;
  readonly speedLimited: boolean;
  readonly connected: boolean;
}

export interface PlayerView {
  readonly viewer: PlayerId;
  readonly order: readonly PlayerId[];
  /** Tous les tableaux, dans l'ordre de la table, celui du destinataire compris. */
  readonly boards: readonly PlayerBoardView[];
  /** La main du destinataire, la seule qu'il voit. */
  readonly hand: readonly CardInstance[];
  readonly currentPlayer: PlayerId;
  /**
   * La phase part telle quelle : l'attaque en vol d'une fenetre de coup-fourre a ete jouee
   * ouvertement, et l'ouverture de la fenetre revele deja que la cible detient la botte —
   * c'est le compromis assume du §5.4.
   */
  readonly phase: Phase;
  readonly drawPileCount: number;
  /**
   * Sommet de la defausse et taille du tas, comme sur une vraie table. L'historique
   * complet des defausses reste lisible dans le journal, ou il a sa place.
   */
  readonly discardTop: CardInstance | null;
  readonly discardCount: number;
  readonly log: readonly LogEntry[];
  /** Coups possibles pour le destinataire : de quoi griser le reste de sa main. */
  readonly legalActions: readonly Action[];
}

function boardOf(player: PlayerState): PlayerBoardView {
  return {
    id: player.id,
    teamId: player.teamId,
    handCount: player.hand.length,
    battlePile: player.battlePile,
    speedPile: player.speedPile,
    distancePile: player.distancePile,
    distance: distanceTotal(player),
    safeties: player.safeties,
    coupFourres: player.coupFourres,
    rolling: isRolling(player),
    speedLimited: isSpeedLimited(player),
    connected: player.connected,
  };
}

/**
 * Un `viewer` inconnu obtient une vue de spectateur : les tableaux, pas de main, aucun
 * coup possible.
 *
 * Degrader plutot que lever : cette fonction tourne dans une Durable Object, ou une
 * exception sur une entree inattendue couterait la partie de tout le monde.
 */
export function playerView(state: RoundState, viewer: PlayerId): PlayerView {
  const self = state.players[viewer];
  const boards: PlayerBoardView[] = [];
  for (const id of state.order) {
    const player = state.players[id];
    if (player !== undefined) {
      boards.push(boardOf(player));
    }
  }

  return {
    viewer,
    order: state.order,
    boards,
    hand: self?.hand ?? [],
    currentPlayer: state.currentPlayer,
    phase: state.phase,
    drawPileCount: state.drawPile.length,
    discardTop: top(state.discardPile) ?? null,
    discardCount: state.discardPile.length,
    log: state.log,
    legalActions: legalActions(state, viewer),
  };
}
