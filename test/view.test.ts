import { describe, expect, it } from 'vitest';

import { legalActions, reduce, startRound } from '../src/rules.js';
import { playerView } from '../src/view.js';
import type { CardInstance, PlayerId, RoundState } from '../src/types.js';
import {
  dist,
  distancePileOf,
  expectOk,
  haz,
  makePlayer,
  makeRound,
  playerOf,
  rem,
  saf,
} from './helpers.js';

const SEATS = [
  { id: 'anne', teamId: 'anne' },
  { id: 'bruno', teamId: 'bruno' },
  { id: 'chloe', teamId: 'chloe' },
];

/** Toutes les cartes qu'un destinataire donne ne doit en aucun cas pouvoir identifier. */
function hiddenFrom(state: RoundState, viewer: PlayerId): CardInstance[] {
  const hidden = [...state.drawPile];
  for (const id of state.order) {
    if (id !== viewer) {
      hidden.push(...playerOf(state, id).hand);
    }
  }
  return hidden;
}

function boardOf(state: RoundState, viewer: PlayerId, target: PlayerId) {
  const board = playerView(state, viewer).boards.find(
    (entry) => entry.id === target,
  );
  if (board === undefined) {
    throw new Error(`tableau absent pour ${target}`);
  }
  return board;
}

describe('non-fuite d information', () => {
  it('ne laisse filtrer aucune carte cachee dans la vue serialisee', () => {
    // Recherche sur la vue serialisee plutot que champ par champ : le test reste valable
    // le jour ou quelqu un ajoute un champ a `PlayerView` sans y penser.
    const state = startRound({ players: SEATS, seed: 7 });
    const json = JSON.stringify(playerView(state, 'anne'));

    for (const card of hiddenFrom(state, 'anne')) {
      expect(json).not.toContain(JSON.stringify(card.id));
    }
    expect(hiddenFrom(state, 'anne').length).toBeGreaterThan(0);
  });

  it('reste etanche a chaque etape d une manche complete', () => {
    let state = startRound({ players: SEATS, seed: 21 });
    for (let step = 0; step < 120 && state.phase.kind !== 'roundOver'; step += 1) {
      for (const viewer of state.order) {
        const json = JSON.stringify(playerView(state, viewer));
        for (const card of hiddenFrom(state, viewer)) {
          expect(json).not.toContain(JSON.stringify(card.id));
        }
      }
      const actor =
        state.phase.kind === 'coupFourreWindow'
          ? state.phase.target
          : state.currentPlayer;
      const available = legalActions(state, actor);
      const action = available[0];
      if (action === undefined) {
        break;
      }
      state = expectOk(reduce(state, action));
    }
  });

  it('n expose ni la pioche ni l etat du generateur aleatoire', () => {
    const state = startRound({ players: SEATS, seed: 3 });
    const json = JSON.stringify(playerView(state, 'anne'));
    expect(json).not.toContain('rngState');
    expect(json).not.toContain('drawPile"');
    expect(json).toContain('drawPileCount');
  });

  it('ne laisse rien filtrer par le journal', () => {
    // Les evenements sont structures pour etre publiables tels quels : `drew` ne porte pas
    // la carte piochee. Si cela changeait, ce test tomberait.
    let state = startRound({ players: SEATS, seed: 11 });
    for (let step = 0; step < 40 && state.phase.kind !== 'roundOver'; step += 1) {
      const actor =
        state.phase.kind === 'coupFourreWindow'
          ? state.phase.target
          : state.currentPlayer;
      const action = legalActions(state, actor)[0];
      if (action === undefined) {
        break;
      }
      state = expectOk(reduce(state, action));
    }
    const journal = JSON.stringify(playerView(state, 'chloe').log);
    for (const card of hiddenFrom(state, 'chloe')) {
      expect(journal).not.toContain(JSON.stringify(card.id));
    }
  });
});

describe('ce que le joueur voit', () => {
  it('lui rend sa main entiere et le seul compte de celle des autres', () => {
    const maMain = [dist(25), saf('drivingAce')];
    const state = makeRound([
      makePlayer('p1', { hand: maMain }),
      makePlayer('p2', { hand: [dist(50), dist(75), haz('stop')] }),
    ]);

    const view = playerView(state, 'p1');
    expect(view.hand).toEqual(maMain);
    expect(boardOf(state, 'p1', 'p1').handCount).toBe(2);
    expect(boardOf(state, 'p1', 'p2').handCount).toBe(3);
  });

  it('expose les tableaux poses de tout le monde', () => {
    const bataille = [rem('roll'), haz('accident')];
    const state = makeRound([
      makePlayer('p1'),
      makePlayer('p2', {
        battlePile: bataille,
        speedPile: [haz('speedLimit')],
        distancePile: distancePileOf(100, 75),
        safeties: ['extraTank'],
        coupFourres: ['extraTank'],
      }),
    ]);

    const board = boardOf(state, 'p1', 'p2');
    expect(board.battlePile).toEqual(bataille);
    expect(board.distance).toBe(175);
    expect(board.safeties).toEqual(['extraTank']);
    expect(board.coupFourres).toEqual(['extraTank']);
    expect(board.rolling).toBe(false);
    expect(board.speedLimited).toBe(true);
  });

  it('remplace la pioche par sa taille et la defausse par son sommet', () => {
    const dessus = dist(200);
    const state = makeRound([makePlayer('p1'), makePlayer('p2')], {
      drawPile: [dist(25), dist(50)],
      discardPile: [dist(75), dessus],
    });

    const view = playerView(state, 'p1');
    expect(view.drawPileCount).toBe(2);
    expect(view.discardTop).toEqual(dessus);
    expect(view.discardCount).toBe(2);
  });

  it('porte les coups possibles du destinataire, et rien pour les autres', () => {
    const borne = dist(25);
    const state = makeRound([
      makePlayer('p1', { hand: [borne], battlePile: [rem('roll')] }),
      makePlayer('p2', { hand: [dist(50)], battlePile: [rem('roll')] }),
    ]);

    expect(playerView(state, 'p1').legalActions).toEqual(
      legalActions(state, 'p1'),
    );
    expect(playerView(state, 'p2').legalActions).toEqual([]);
  });

  it('n offre le contre qu a la cible pendant une fenetre de coup-fourre', () => {
    const botte = saf('punctureProof');
    const crevaison = haz('flatTire');
    const state = expectOk(
      reduce(
        makeRound([
          makePlayer('p1', { hand: [crevaison] }),
          makePlayer('p2', { hand: [botte], battlePile: [rem('roll')] }),
        ]),
        {
          type: 'playHazard',
          player: 'p1',
          cardId: crevaison.id,
          target: 'p2',
        },
      ),
    );

    const cible = playerView(state, 'p2');
    expect(cible.phase.kind).toBe('coupFourreWindow');
    expect(cible.legalActions).toHaveLength(2);
    expect(playerView(state, 'p1').legalActions).toEqual([]);
    // L'attaque en vol est publique : elle a ete jouee ouvertement.
    expect(JSON.stringify(cible.phase)).toContain(crevaison.id);
  });

  it('rend une vue de spectateur a un destinataire inconnu', () => {
    const state = makeRound([
      makePlayer('p1', { hand: [dist(25)] }),
      makePlayer('p2', { hand: [dist(50)] }),
    ]);

    const view = playerView(state, 'curieux');
    expect(view.hand).toEqual([]);
    expect(view.legalActions).toEqual([]);
    expect(view.boards).toHaveLength(2);
    const json = JSON.stringify(view);
    for (const card of [...playerOf(state, 'p1').hand, ...playerOf(state, 'p2').hand]) {
      expect(json).not.toContain(JSON.stringify(card.id));
    }
  });

  it('survit a un aller-retour JSON', () => {
    // La vue part sur un socket : elle doit etre du JSON pur, sans undefined ni cycle.
    const state = startRound({ players: SEATS, seed: 9 });
    const view = playerView(state, 'bruno');
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });
});
