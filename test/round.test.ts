/**
 * Manches completes jouees de bout en bout par des robots deterministes.
 *
 * C'est le filet de securite contre les regressions de refactoring : une graine fixee, un
 * flux de decisions fixe, un etat final attendu. Les invariants verifies apres chaque
 * action (conservation des 106 cartes, taille de main) valent pour toute partie et
 * attrapent les erreurs que les tests unitaires ciblent mal.
 *
 * Deux politiques, parce qu'une seule ne couvre pas les deux fins de manche : un robot qui
 * tire uniformement parmi les actions legales defausse presque toujours — il y a sept
 * defausses possibles pour une ou deux poses — et la pioche s'epuise avant que quiconque
 * ait parcouru 1000 bornes. Le chemin de la victoire demande un robot qui pousse.
 */

import { describe, expect, it } from 'vitest';

import { DECK_SIZE } from '../src/cards.js';
import { nextInt } from '../src/rng.js';
import {
  TARGET_DISTANCE,
  distanceTotal,
  legalActions,
  reduce,
  startRound,
} from '../src/rules.js';
import type {
  Action,
  CardInstance,
  PlayerId,
  RoundState,
} from '../src/types.js';
import { playerOf } from './helpers.js';

const SEATS = [
  { id: 'anne', teamId: 'anne' },
  { id: 'bruno', teamId: 'bruno' },
  { id: 'chloe', teamId: 'chloe' },
  { id: 'dimitri', teamId: 'dimitri' },
];

type Policy = 'random' | 'greedy';

interface RunOptions {
  readonly policy?: Policy;
  readonly freeze?: boolean;
  readonly invariants?: boolean;
}

interface RunResult {
  readonly state: RoundState;
  readonly actions: number;
}

/* ------------------------------------------------------------------ */
/* Invariants                                                          */
/* ------------------------------------------------------------------ */

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  Object.freeze(value);
  return value;
}

function allInstances(state: RoundState): CardInstance[] {
  const cards = [...state.drawPile, ...state.discardPile];
  if (state.phase.kind === 'coupFourreWindow') {
    // Carte en vol : elle a quitte la main de l'attaquant sans avoir touche sa cible.
    cards.push(state.phase.hazard);
  }
  for (const id of state.order) {
    const player = playerOf(state, id);
    cards.push(
      ...player.hand,
      ...player.battlePile,
      ...player.speedPile,
      ...player.distancePile,
    );
  }
  return cards;
}

function posedSafetyCount(state: RoundState): number {
  return state.order.reduce(
    (total, id) => total + playerOf(state, id).safeties.length,
    0,
  );
}

function checkInvariants(state: RoundState): void {
  const instances = allInstances(state);
  // Une botte posee n'est plus une CardInstance : elle se compte a part.
  expect(instances.length + posedSafetyCount(state)).toBe(DECK_SIZE);
  expect(new Set(instances.map((card) => card.id)).size).toBe(instances.length);

  if (state.phase.kind === 'draw') {
    // La phase de pioche n'est ouverte que si la pioche a encore des cartes, et un joueur
    // entame toujours son tour a six. C'est ce qui attrape une erreur d'arithmetique de
    // main apres un coup-fourre ou un tour supplementaire de botte.
    expect(state.drawPile.length).toBeGreaterThan(0);
    expect(playerOf(state, state.currentPlayer).hand).toHaveLength(6);
  }

  for (const id of state.order) {
    const player = playerOf(state, id);
    expect(player.hand.length).toBeLessThanOrEqual(7);
    expect(distanceTotal(player)).toBeLessThanOrEqual(TARGET_DISTANCE);
    for (const safety of player.coupFourres) {
      expect(player.safeties).toContain(safety);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Robots                                                              */
/* ------------------------------------------------------------------ */

/**
 * Ordre de preference du robot « greedy » : faire avancer la partie, garder les bottes en
 * main tant qu'il y a mieux a faire — un coup-fourre rapporte trois fois plus qu'une botte
 * posee tranquillement —, defausser en dernier recours.
 */
function greedyPool(available: readonly Action[]): readonly Action[] {
  const advancing = available.filter(
    (action) =>
      action.type === 'playDistance' ||
      action.type === 'playRemedy' ||
      action.type === 'playHazard' ||
      action.type === 'coupFourre',
  );
  if (advancing.length > 0) {
    return advancing;
  }
  const safeties = available.filter((action) => action.type === 'playSafety');
  return safeties.length > 0 ? safeties : available;
}

function playRound(seed: number, options: RunOptions = {}): RunResult {
  const policy = options.policy ?? 'random';
  let state = startRound({ players: SEATS, seed });
  // Flux de decision distinct de celui du melange, pour ne pas correler les deux.
  let bot = (seed * 7919 + 13) >>> 0;
  let actions = 0;

  while (state.phase.kind !== 'roundOver') {
    actions += 1;
    if (actions > 4000) {
      throw new Error('la manche ne se termine pas');
    }
    const actor: PlayerId =
      state.phase.kind === 'coupFourreWindow'
        ? state.phase.target
        : state.currentPlayer;
    const available = legalActions(state, actor);
    if (available.length === 0) {
      throw new Error(
        `aucune action legale pour ${actor} en phase ${state.phase.kind}`,
      );
    }

    const pool = policy === 'greedy' ? greedyPool(available) : available;
    const draw = nextInt(bot, pool.length);
    bot = draw.state;
    const action = pool[draw.value];
    if (action === undefined) {
      throw new Error('tirage hors bornes');
    }

    const result = reduce(options.freeze === true ? deepFreeze(state) : state, action);
    if (!result.ok) {
      throw new Error(
        `action issue de legalActions refusee : ${result.error.code}`,
      );
    }
    state = result.state;
    if (options.invariants !== false) {
      checkInvariants(state);
    }
  }
  return { state, actions };
}

function endReason(state: RoundState): string {
  return state.phase.kind === 'roundOver' ? state.phase.reason : 'inacheve';
}

function coupFourreCount(state: RoundState): number {
  return state.order.reduce(
    (total, id) => total + playerOf(state, id).coupFourres.length,
    0,
  );
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

describe('manche complete', () => {
  it('se termine et respecte ses invariants, quelle que soit la politique', () => {
    for (const policy of ['random', 'greedy'] as const) {
      for (let seed = 1; seed <= 30; seed += 1) {
        const { state } = playRound(seed, { policy });
        expect(state.phase.kind).toBe('roundOver');
        if (state.phase.kind === 'roundOver' && state.phase.winner !== null) {
          expect(distanceTotal(playerOf(state, state.phase.winner))).toBe(
            TARGET_DISTANCE,
          );
        }
      }
    }
  });

  it('ne mute jamais l etat qu on lui passe', () => {
    // Chaque etat est gele avant d'entrer dans le reducteur : la moindre mutation en
    // place leverait un TypeError, les modules ES etant en mode strict.
    expect(() =>
      playRound(1234, { policy: 'greedy', freeze: true }),
    ).not.toThrow();
    expect(() => playRound(1234, { freeze: true })).not.toThrow();
  });

  it('rejoue exactement la meme manche depuis la meme graine', () => {
    const options = { policy: 'greedy', invariants: false } as const;
    expect(playRound(42, options).state).toEqual(playRound(42, options).state);
  });

  it('produit des manches differentes selon la graine', () => {
    const options = { policy: 'greedy', invariants: false } as const;
    expect(playRound(42, options).state).not.toEqual(
      playRound(43, options).state,
    );
  });

  it('se gagne aux 1000 bornes quand les joueurs poussent', () => {
    const wins = [];
    for (let seed = 1; seed <= 30; seed += 1) {
      const { state } = playRound(seed, {
        policy: 'greedy',
        invariants: false,
      });
      if (endReason(state) === 'distance') {
        wins.push(seed);
      }
    }
    expect(wins.length).toBeGreaterThan(0);
  });

  it('se termine par epuisement quand personne ne pousse', () => {
    const exhausted = [];
    for (let seed = 1; seed <= 30; seed += 1) {
      const { state } = playRound(seed, { invariants: false });
      if (endReason(state) === 'exhaustion') {
        exhausted.push(seed);
      }
    }
    expect(exhausted.length).toBeGreaterThan(0);
  });

  it('declenche des coups-fourres en conditions reelles', () => {
    // Le robot « greedy » garde ses bottes en main : c'est ce qui rend la fenetre de
    // coup-fourre atteignable en partie complete, et non seulement en test unitaire.
    let total = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      const { state } = playRound(seed, {
        policy: 'greedy',
        invariants: false,
      });
      total += coupFourreCount(state);
    }
    expect(total).toBeGreaterThan(0);
  });

  it('atteint un etat final connu pour la graine 42', () => {
    const { state, actions } = playRound(42, { policy: 'greedy' });
    const summary = {
      actions,
      phase: state.phase,
      totals: Object.fromEntries(
        state.order.map((id) => [id, distanceTotal(playerOf(state, id))]),
      ),
      safeties: Object.fromEntries(
        state.order.map((id) => [id, playerOf(state, id).safeties]),
      ),
      coupFourres: Object.fromEntries(
        state.order.map((id) => [id, playerOf(state, id).coupFourres]),
      ),
      drawPile: state.drawPile.length,
      discardPile: state.discardPile.length,
      log: state.log.length,
    };
    expect(summary).toMatchInlineSnapshot(`
      {
        "actions": 171,
        "coupFourres": {
          "anne": [],
          "bruno": [],
          "chloe": [
            "extraTank",
          ],
          "dimitri": [],
        },
        "discardPile": 9,
        "drawPile": 0,
        "log": 262,
        "phase": {
          "kind": "roundOver",
          "reason": "exhaustion",
          "winner": null,
        },
        "safeties": {
          "anne": [],
          "bruno": [
            "rightOfWay",
            "drivingAce",
          ],
          "chloe": [
            "extraTank",
          ],
          "dimitri": [
            "punctureProof",
          ],
        },
        "totals": {
          "anne": 850,
          "bruno": 850,
          "chloe": 875,
          "dimitri": 600,
        },
      }
    `);
  });
});

describe('mise en place', () => {
  it('distribue six cartes a chacun et garde le reste en pioche', () => {
    const state = startRound({ players: SEATS, seed: 1 });
    for (const id of state.order) {
      expect(playerOf(state, id).hand).toHaveLength(6);
    }
    expect(state.drawPile).toHaveLength(DECK_SIZE - SEATS.length * 6);
    expect(state.discardPile).toHaveLength(0);
    checkInvariants(state);
  });

  it('tire un premier joueur reproductible', () => {
    const first = startRound({ players: SEATS, seed: 5 }).currentPlayer;
    expect(startRound({ players: SEATS, seed: 5 }).currentPlayer).toBe(first);
    expect(SEATS.map((seat) => seat.id)).toContain(first);
  });

  it('accepte un premier joueur impose', () => {
    const state = startRound({
      players: SEATS,
      seed: 5,
      firstPlayer: 'chloe',
    });
    expect(state.currentPlayer).toBe('chloe');
  });

  it('refuse une table hors des bornes de joueurs', () => {
    expect(() => startRound({ players: SEATS.slice(0, 1), seed: 1 })).toThrow(
      RangeError,
    );
    expect(() =>
      startRound({
        players: [
          ...SEATS,
          ...SEATS.map((seat) => ({ ...seat, id: `${seat.id}-bis` })),
        ],
        seed: 1,
      }),
    ).toThrow(RangeError);
  });

  it('refuse des identifiants dupliques', () => {
    const seat = { id: 'anne', teamId: 'anne' };
    expect(() => startRound({ players: [seat, seat], seed: 1 })).toThrow(
      RangeError,
    );
  });
});
