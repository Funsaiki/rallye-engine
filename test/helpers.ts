/** Fabriques d'etats pour les tests unitaires de regles. */

import type {
  Card,
  CardInstance,
  DistanceValue,
  Hazard,
  PlayerId,
  PlayerState,
  ReduceResult,
  Remedy,
  RoundState,
  RuleViolation,
  Safety,
} from '../src/types.js';

let counter = 0;

export function instance(card: Card): CardInstance {
  counter += 1;
  return { id: `t${counter}`, card };
}

export const dist = (value: DistanceValue): CardInstance =>
  instance({ kind: 'distance', value });
export const haz = (hazard: Hazard): CardInstance =>
  instance({ kind: 'hazard', hazard });
export const rem = (remedy: Remedy): CardInstance =>
  instance({ kind: 'remedy', remedy });
export const saf = (safety: Safety): CardInstance =>
  instance({ kind: 'safety', safety });

/** Une pile de bornes totalisant `target`, sans se soucier du realisme du detail. */
export function distancePileOf(...values: DistanceValue[]): CardInstance[] {
  return values.map((value) => dist(value));
}

export function makePlayer(
  id: PlayerId,
  patch: Partial<PlayerState> = {},
): PlayerState {
  return {
    id,
    // Une equipe par joueur : c'est la configuration v1.
    teamId: `team-${id}`,
    hand: [],
    battlePile: [],
    speedPile: [],
    distancePile: [],
    safeties: [],
    coupFourres: [],
    connected: true,
    ...patch,
  };
}

export function makeRound(
  players: readonly PlayerState[],
  patch: Partial<RoundState> = {},
): RoundState {
  const byId: Record<PlayerId, PlayerState> = {};
  for (const player of players) {
    byId[player.id] = player;
  }
  const order = players.map((player) => player.id);
  const first = order[0];
  if (first === undefined) {
    throw new Error('une manche a besoin d au moins un joueur');
  }
  return {
    players: byId,
    order,
    currentPlayer: first,
    phase: { kind: 'play' },
    // Pioche non vide par defaut : sans cela chaque action declencherait le test de fin
    // de manche par epuisement.
    drawPile: [dist(25), dist(25), dist(25), dist(25), dist(25)],
    discardPile: [],
    rngState: 1,
    log: [],
    ...patch,
  };
}

export function playerOf(state: RoundState, id: PlayerId): PlayerState {
  const player = state.players[id];
  if (player === undefined) {
    throw new Error(`joueur inconnu : ${id}`);
  }
  return player;
}

export function expectOk(result: ReduceResult): RoundState {
  if (!result.ok) {
    throw new Error(`action rejetee : ${result.error.code}`);
  }
  return result.state;
}

export function expectFail(result: ReduceResult): RuleViolation {
  if (result.ok) {
    throw new Error('action acceptee alors qu elle devait etre refusee');
  }
  return result.error;
}
