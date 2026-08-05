import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SCORING_TABLE,
  GAME_TARGET,
  addRoundScore,
  gameOutcome,
  scoreRound,
} from '../src/scoring.js';
import type { ScoreLineKind, ScoringTable } from '../src/scoring.js';
import type { PlayerId, RoundState } from '../src/types.js';
import { distancePileOf, makePlayer, makeRound } from './helpers.js';

/** Etat de fin de manche minimal : pioche vidangee ou non selon le bonus teste. */
function finishedRound(
  players: Parameters<typeof makeRound>[0],
  winner: PlayerId | null,
  patch: Partial<RoundState> = {},
): RoundState {
  return makeRound(players, {
    phase: {
      kind: 'roundOver',
      winner,
      reason: winner === null ? 'exhaustion' : 'distance',
    },
    ...patch,
  });
}

function pointsFor(state: RoundState, id: PlayerId, table?: ScoringTable): number {
  const score = scoreRound(state, table);
  return score.players[id]?.total ?? 0;
}

function lineKinds(state: RoundState, id: PlayerId): ScoreLineKind[] {
  return (scoreRound(state).players[id]?.lines ?? []).map((line) => line.kind);
}

/** Une pile de 1000 bornes sans carte 200, pour isoler les primes du vainqueur. */
const MILLE_SANS_DEUX_CENTS = () =>
  distancePileOf(100, 100, 100, 100, 100, 100, 100, 100, 100, 75, 25);

describe('bareme, bonus par bonus', () => {
  it('compte un point par kilometre parcouru', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: distancePileOf(200, 100, 75, 25) }),
        makePlayer('p2'),
      ],
      null,
    );
    expect(pointsFor(state, 'p1')).toBe(400);
    expect(scoreRound(state).players['p1']?.distance).toBe(400);
  });

  it('ne donne aucune prime de fin quand la manche s epuise sans vainqueur', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: distancePileOf(100) }),
        makePlayer('p2'),
      ],
      null,
      { drawPile: [] },
    );
    expect(lineKinds(state, 'p1')).toEqual(['distance']);
    expect(pointsFor(state, 'p1')).toBe(100);
  });

  it('donne 400 au joueur qui termine la manche', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2', { distancePile: distancePileOf(100) }),
      ],
      'p1',
    );
    // 1000 bornes + 400 (manche terminee) + 300 (aucune carte 200).
    expect(pointsFor(state, 'p1')).toBe(1700);
    expect(pointsFor(state, 'p2')).toBe(100);
  });

  it('donne 100 par botte posee, et rien pour une botte restee en main', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { safeties: ['rightOfWay', 'extraTank'] }),
        makePlayer('p2', { hand: [] }),
      ],
      null,
    );
    expect(pointsFor(state, 'p1')).toBe(200);
    expect(pointsFor(state, 'p2')).toBe(0);
  });

  it('ajoute 300 pour les quatre bottes', () => {
    const state = finishedRound(
      [
        makePlayer('p1', {
          safeties: ['rightOfWay', 'extraTank', 'punctureProof', 'drivingAce'],
        }),
        makePlayer('p2'),
      ],
      null,
    );
    // 4 x 100 + 300.
    expect(pointsFor(state, 'p1')).toBe(700);
    expect(lineKinds(state, 'p1')).toEqual([
      'distance',
      'safeties',
      'allSafeties',
    ]);
  });

  it('ajoute 300 par coup-fourre sans retirer les points de la botte', () => {
    const state = finishedRound(
      [
        makePlayer('p1', {
          safeties: ['drivingAce'],
          coupFourres: ['drivingAce'],
        }),
        makePlayer('p2'),
      ],
      null,
    );
    // 100 pour la botte posee, 300 pour le coup-fourre.
    expect(pointsFor(state, 'p1')).toBe(400);
  });

  it('donne le capot quand tous les adversaires restent a zero', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2'),
        makePlayer('p3'),
      ],
      'p1',
    );
    // 1000 + 400 + 500 (capot) + 300 (sans carte 200).
    expect(pointsFor(state, 'p1')).toBe(2200);
    expect(lineKinds(state, 'p1')).toContain('shutout');
  });

  it('refuse le capot des qu un seul adversaire a parcouru des bornes', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2'),
        makePlayer('p3', { distancePile: distancePileOf(25) }),
      ],
      'p1',
    );
    expect(lineKinds(state, 'p1')).not.toContain('shutout');
    expect(pointsFor(state, 'p1')).toBe(1700);
  });

  it('donne 300 pour une manche gagnee sans carte 200', () => {
    const avec = finishedRound(
      [
        makePlayer('p1', {
          distancePile: distancePileOf(200, 200, 100, 100, 100, 100, 100, 75, 25),
        }),
        makePlayer('p2', { distancePile: distancePileOf(25) }),
      ],
      'p1',
    );
    expect(lineKinds(avec, 'p1')).not.toContain('noTwoHundreds');
    expect(pointsFor(avec, 'p1')).toBe(1400);

    const sans = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2', { distancePile: distancePileOf(25) }),
      ],
      'p1',
    );
    expect(pointsFor(sans, 'p1')).toBe(1700);
  });

  it('donne 300 pour une manche gagnee apres epuisement de la pioche', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2', { distancePile: distancePileOf(25) }),
      ],
      'p1',
      { drawPile: [] },
    );
    expect(lineKinds(state, 'p1')).toContain('emptyDrawPileWin');
    // 1000 + 400 + 300 + 300.
    expect(pointsFor(state, 'p1')).toBe(2000);
  });

  it('cumule tous les bonus sur une manche parfaite', () => {
    const state = finishedRound(
      [
        makePlayer('p1', {
          distancePile: MILLE_SANS_DEUX_CENTS(),
          safeties: ['rightOfWay', 'extraTank', 'punctureProof', 'drivingAce'],
          coupFourres: ['rightOfWay', 'extraTank'],
        }),
        makePlayer('p2'),
      ],
      'p1',
      { drawPile: [] },
    );
    // 1000 + 400 + 400 (bottes) + 300 (les quatre) + 600 (deux coups-fourres)
    // + 500 (capot) + 300 (sans 200) + 300 (pioche epuisee).
    expect(pointsFor(state, 'p1')).toBe(3800);
    expect(lineKinds(state, 'p1')).toEqual([
      'distance',
      'roundCompleted',
      'safeties',
      'allSafeties',
      'coupFourres',
      'shutout',
      'noTwoHundreds',
      'emptyDrawPileWin',
    ]);
  });
});

describe('bareme configurable', () => {
  it('applique les valeurs fournies plutot que celles par defaut', () => {
    // Le cas explicitement cite par le brief : certaines editions donnent 200 pour la
    // manche gagnee sans carte 200.
    const table: ScoringTable = { ...DEFAULT_SCORING_TABLE, noTwoHundreds: 200 };
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
        makePlayer('p2', { distancePile: distancePileOf(25) }),
      ],
      'p1',
    );
    expect(pointsFor(state, 'p1', table)).toBe(1600);
    expect(pointsFor(state, 'p1')).toBe(1700);
  });

  it('supporte un bareme entierement neutralise', () => {
    const zero: ScoringTable = {
      perKilometre: 0,
      roundCompleted: 0,
      safety: 0,
      allSafeties: 0,
      coupFourre: 0,
      shutout: 0,
      noTwoHundreds: 0,
      emptyDrawPileWin: 0,
    };
    const state = finishedRound(
      [
        makePlayer('p1', {
          distancePile: MILLE_SANS_DEUX_CENTS(),
          safeties: ['rightOfWay'],
          coupFourres: ['rightOfWay'],
        }),
        makePlayer('p2'),
      ],
      'p1',
    );
    expect(pointsFor(state, 'p1', zero)).toBe(0);
  });
});

describe('manche en cours', () => {
  it('n attribue aucune prime de fin tant que la manche n est pas terminee', () => {
    const state = makeRound([
      makePlayer('p1', { distancePile: MILLE_SANS_DEUX_CENTS() }),
      makePlayer('p2'),
    ]);
    const score = scoreRound(state);
    expect(score.finished).toBe(false);
    expect(score.winner).toBeNull();
    expect(score.reason).toBeNull();
    expect(score.players['p1']?.total).toBe(1000);
  });
});

describe('cumul sur la partie', () => {
  it('agrege les points par equipe', () => {
    const state = finishedRound(
      [
        makePlayer('p1', { distancePile: distancePileOf(100) }),
        makePlayer('p2', { distancePile: distancePileOf(75) }),
      ],
      null,
    );
    expect(scoreRound(state).teams).toEqual({ 'team-p1': 100, 'team-p2': 75 });
  });

  it('additionne les manches successives', () => {
    const first = scoreRound(
      finishedRound(
        [
          makePlayer('p1', { distancePile: distancePileOf(100) }),
          makePlayer('p2'),
        ],
        null,
      ),
    );
    const second = scoreRound(
      finishedRound(
        [
          makePlayer('p1', { distancePile: distancePileOf(25) }),
          makePlayer('p2', { distancePile: distancePileOf(50) }),
        ],
        null,
      ),
    );
    const totals = addRoundScore(addRoundScore({}, first), second);
    expect(totals).toEqual({ 'team-p1': 125, 'team-p2': 50 });
  });

  it('ne declare pas la partie finie sous le seuil', () => {
    expect(gameOutcome({ a: 4999, b: 100 })).toEqual({
      finished: false,
      winner: null,
      best: 4999,
    });
  });

  it('declare la partie finie au seuil atteint', () => {
    expect(gameOutcome({ a: GAME_TARGET, b: 100 })).toEqual({
      finished: true,
      winner: 'a',
      best: GAME_TARGET,
    });
  });

  it('enchaine une manche de plus en cas d egalite parfaite au sommet', () => {
    expect(gameOutcome({ a: 5200, b: 5200, c: 300 })).toEqual({
      finished: false,
      winner: null,
      best: 5200,
    });
  });

  it('departage deux joueurs au-dessus du seuil', () => {
    expect(gameOutcome({ a: 5200, b: 5100 }).winner).toBe('a');
  });

  it('accepte un seuil personnalise', () => {
    expect(gameOutcome({ a: 1200 }, 1000).finished).toBe(true);
    expect(gameOutcome({ a: 1200 }, 2000).finished).toBe(false);
  });

  it('gere un tableau de scores vide', () => {
    expect(gameOutcome({})).toEqual({ finished: false, winner: null, best: 0 });
  });
});
