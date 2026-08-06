import { describe, expect, it } from 'vitest';

import {
  distanceTotal,
  isRolling,
  isSpeedLimited,
  legalActions,
  reduce,
  setConnected,
} from '../src/rules.js';
import {
  dist,
  distancePileOf,
  expectFail,
  expectOk,
  haz,
  makePlayer,
  makeRound,
  playerOf,
  rem,
  saf,
} from './helpers.js';

describe('pose de bornes', () => {
  it('refuse de demarrer sans feu vert', () => {
    const borne = dist(75);
    const state = makeRound([
      makePlayer('p1', { hand: [borne] }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: borne.id }),
    );
    expect(error.code).toBe('notRolling');
  });

  it('autorise la pose une fois le feu vert pose', () => {
    const borne = dist(75);
    const state = makeRound([
      makePlayer('p1', { hand: [borne], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: borne.id }),
    );
    expect(distanceTotal(playerOf(next, 'p1'))).toBe(75);
  });

  it('plafonne les bornes a 50 sous limite de vitesse', () => {
    const grande = dist(75);
    const petite = dist(50);
    const state = makeRound([
      makePlayer('p1', {
        hand: [grande, petite],
        battlePile: [rem('roll')],
        speedPile: [haz('speedLimit')],
      }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: grande.id }),
    );
    expect(error).toEqual({ code: 'speedLimited', maxValue: 50 });

    const next = expectOk(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: petite.id }),
    );
    expect(distanceTotal(playerOf(next, 'p1'))).toBe(50);
  });

  it('interdit de depasser 1000', () => {
    const trop = dist(100);
    const juste = dist(50);
    const state = makeRound([
      makePlayer('p1', {
        hand: [trop, juste],
        battlePile: [rem('roll')],
        distancePile: distancePileOf(100, 100, 100, 100, 100, 100, 100, 100, 100, 50),
      }),
      makePlayer('p2'),
    ]);
    expect(distanceTotal(playerOf(state, 'p1'))).toBe(950);

    const error = expectFail(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: trop.id }),
    );
    expect(error).toEqual({
      code: 'wouldExceedTarget',
      total: 1050,
      target: 1000,
    });

    const next = expectOk(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: juste.id }),
    );
    expect(distanceTotal(playerOf(next, 'p1'))).toBe(1000);
  });

  it('limite a deux cartes 200 par manche', () => {
    const troisieme = dist(200);
    const state = makeRound([
      makePlayer('p1', {
        hand: [troisieme],
        battlePile: [rem('roll')],
        distancePile: distancePileOf(200, 200),
      }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: troisieme.id }),
    );
    expect(error).toEqual({ code: 'twoHundredLimitReached', limit: 2 });
  });

  it('autorise la deuxieme carte 200', () => {
    const deuxieme = dist(200);
    const state = makeRound([
      makePlayer('p1', {
        hand: [deuxieme],
        battlePile: [rem('roll')],
        distancePile: distancePileOf(200),
      }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: deuxieme.id }),
    );
    expect(distanceTotal(playerOf(next, 'p1'))).toBe(400);
  });

  it('termine la manche a 1000 pile', () => {
    const derniere = dist(100);
    const state = makeRound([
      makePlayer('p1', {
        hand: [derniere],
        battlePile: [rem('roll')],
        distancePile: distancePileOf(200, 200, 100, 100, 100, 100, 100),
      }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playDistance', player: 'p1', cardId: derniere.id }),
    );
    expect(next.phase).toEqual({
      kind: 'roundOver',
      winner: 'p1',
      reason: 'distance',
    });
  });
});

describe('attaques', () => {
  it('refuse une attaque sur un joueur deja arrete', () => {
    const feuRouge = haz('stop');
    const state = makeRound([
      makePlayer('p1', { hand: [feuRouge] }),
      makePlayer('p2', { battlePile: [rem('roll'), haz('stop')] }),
    ]);

    const error = expectFail(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: feuRouge.id,
        target: 'p2',
      }),
    );
    expect(error.code).toBe('targetNotRolling');
  });

  it('refuse une attaque sur un joueur qui n a pas demarre', () => {
    const panne = haz('outOfGas');
    const state = makeRound([
      makePlayer('p1', { hand: [panne] }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: panne.id,
        target: 'p2',
      }),
    );
    expect(error.code).toBe('targetNotRolling');
  });

  it('autorise une limite de vitesse sur un joueur arrete par un feu rouge', () => {
    // Les deux piles sont independantes : c'est le point de modelisation le plus souvent
    // rate, il merite son test dedie.
    const limite = haz('speedLimit');
    const state = makeRound([
      makePlayer('p1', { hand: [limite] }),
      makePlayer('p2', { battlePile: [rem('roll'), haz('stop')] }),
    ]);

    const next = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: limite.id,
        target: 'p2',
      }),
    );
    expect(isSpeedLimited(playerOf(next, 'p2'))).toBe(true);
    expect(isRolling(playerOf(next, 'p2'))).toBe(false);
  });

  it('refuse une deuxieme limite de vitesse cumulee', () => {
    const limite = haz('speedLimit');
    const state = makeRound([
      makePlayer('p1', { hand: [limite] }),
      makePlayer('p2', {
        battlePile: [rem('roll')],
        speedPile: [haz('speedLimit')],
      }),
    ]);

    const error = expectFail(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: limite.id,
        target: 'p2',
      }),
    );
    expect(error.code).toBe('targetAlreadySpeedLimited');
  });

  it('refuse une attaque couverte par une botte', () => {
    const crevaison = haz('flatTire');
    const state = makeRound([
      makePlayer('p1', { hand: [crevaison] }),
      makePlayer('p2', {
        battlePile: [rem('roll')],
        safeties: ['punctureProof'],
      }),
    ]);

    const error = expectFail(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: crevaison.id,
        target: 'p2',
      }),
    );
    expect(error).toEqual({ code: 'targetImmune', safety: 'punctureProof' });
  });

  it('refuse de s attaquer soi-meme', () => {
    const accident = haz('accident');
    const state = makeRound([
      makePlayer('p1', { hand: [accident], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p1',
      }),
    );
    expect(error).toEqual({ code: 'targetIsAlly', target: 'p1' });
  });
});

describe('parades', () => {
  it('repart aussitot apres un accident pare, sans feu vert', () => {
    const reparations = rem('repairs');
    const state = makeRound([
      makePlayer('p1', {
        hand: [reparations],
        battlePile: [rem('roll'), haz('accident')],
      }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, {
        type: 'playRemedy',
        player: 'p1',
        cardId: reparations.id,
      }),
    );
    expect(isRolling(playerOf(next, 'p1'))).toBe(true);
  });

  it('repart aussitot apres une panne ou une crevaison paree', () => {
    for (const [attaque, parade] of [
      ['outOfGas', 'gas'],
      ['flatTire', 'spareTire'],
    ] as const) {
      const carte = rem(parade);
      const state = makeRound([
        makePlayer('p1', {
          hand: [carte],
          battlePile: [rem('roll'), haz(attaque)],
        }),
        makePlayer('p2'),
      ]);
      const next = expectOk(
        reduce(state, { type: 'playRemedy', player: 'p1', cardId: carte.id }),
      );
      expect(isRolling(playerOf(next, 'p1'))).toBe(true);
    }
  });

  it('exige toujours un feu vert apres un feu rouge', () => {
    // La seule exception, et elle se resout d'elle-meme : l'unique parade du feu rouge
    // est le feu vert.
    const arrete = makePlayer('p1', { battlePile: [rem('roll'), haz('stop')] });
    expect(isRolling(arrete)).toBe(false);

    const feuVert = rem('roll');
    const state = makeRound([
      makePlayer('p1', {
        hand: [feuVert],
        battlePile: [rem('roll'), haz('stop')],
      }),
      makePlayer('p2'),
    ]);
    const next = expectOk(
      reduce(state, { type: 'playRemedy', player: 'p1', cardId: feuVert.id }),
    );
    expect(isRolling(playerOf(next, 'p1'))).toBe(true);
  });

  it('laisse le vehicule prioritaire demarrer sans feu vert', () => {
    // C'est desormais l'essentiel de l'avantage de cette botte : les autres attendent un
    // feu vert pour s'elancer, son detenteur part de son premier tour.
    expect(isRolling(makePlayer('p1'))).toBe(false);
    expect(isRolling(makePlayer('p2', { safeties: ['rightOfWay'] }))).toBe(true);
  });

  it('refuse une parade qui ne correspond pas a l attaque en cours', () => {
    const essence = rem('gas');
    const state = makeRound([
      makePlayer('p1', {
        hand: [essence],
        battlePile: [rem('roll'), haz('accident')],
      }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playRemedy', player: 'p1', cardId: essence.id }),
    );
    expect(error).toEqual({ code: 'remedyMismatch', hazard: 'accident' });
  });

  it('refuse un feu vert sur une pile deja roulante', () => {
    const feuVert = rem('roll');
    const state = makeRound([
      makePlayer('p1', { hand: [feuVert], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playRemedy', player: 'p1', cardId: feuVert.id }),
    );
    expect(error.code).toBe('alreadyRolling');
  });

  it('refuse un feu vert par-dessus une parade, devenu sans effet', () => {
    const feuVert = rem('roll');
    const state = makeRound([
      makePlayer('p1', {
        hand: [feuVert],
        battlePile: [rem('roll'), haz('outOfGas'), rem('gas')],
      }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playRemedy', player: 'p1', cardId: feuVert.id }),
    );
    expect(error.code).toBe('alreadyRolling');
  });

  it('refuse une fin de limite hors limite de vitesse', () => {
    const finLimite = rem('endOfLimit');
    const state = makeRound([
      makePlayer('p1', { hand: [finLimite], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playRemedy', player: 'p1', cardId: finLimite.id }),
    );
    expect(error.code).toBe('notSpeedLimited');
  });
});

describe('bottes', () => {
  it('annule une limite de vitesse en cours avec le vehicule prioritaire', () => {
    const botte = saf('rightOfWay');
    const state = makeRound([
      makePlayer('p1', {
        hand: [botte],
        battlePile: [rem('roll')],
        speedPile: [haz('speedLimit')],
      }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playSafety', player: 'p1', cardId: botte.id }),
    );
    const p1 = playerOf(next, 'p1');
    expect(p1.safeties).toEqual(['rightOfWay']);
    expect(isSpeedLimited(p1)).toBe(false);
    expect(p1.speedPile).toHaveLength(0);
    expect(next.discardPile).toHaveLength(1);
  });

  it('leve simultanement le feu rouge et la limite de vitesse', () => {
    // Seule botte a couvrir deux attaques, sur deux piles differentes.
    const botte = saf('rightOfWay');
    const state = makeRound([
      makePlayer('p1', {
        hand: [botte],
        battlePile: [rem('roll'), haz('stop')],
        speedPile: [haz('speedLimit')],
      }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playSafety', player: 'p1', cardId: botte.id }),
    );
    const p1 = playerOf(next, 'p1');
    expect(isRolling(p1)).toBe(true);
    expect(isSpeedLimited(p1)).toBe(false);
    expect(next.discardPile).toHaveLength(2);
  });

  it('donne droit a rejouer', () => {
    const botte = saf('drivingAce');
    const state = makeRound([
      makePlayer('p1', { hand: [botte], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playSafety', player: 'p1', cardId: botte.id }),
    );
    expect(next.currentPlayer).toBe('p1');
    expect(next.phase.kind).toBe('draw');
  });

  it('n alimente pas le compteur de coups-fourres quand elle est posee a son tour', () => {
    const botte = saf('extraTank');
    const state = makeRound([
      makePlayer('p1', { hand: [botte], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'playSafety', player: 'p1', cardId: botte.id }),
    );
    expect(playerOf(next, 'p1').coupFourres).toEqual([]);
  });
});

describe('coup-fourre', () => {
  const setup = (targetHand = [saf('drivingAce')]) => {
    const accident = haz('accident');
    const state = makeRound([
      makePlayer('p1', { hand: [accident] }),
      makePlayer('p2', { hand: targetHand, battlePile: [rem('roll')] }),
    ]);
    return { accident, state };
  };

  it('ouvre la fenetre quand la cible detient la botte', () => {
    const { accident, state } = setup();

    const next = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    expect(next.phase).toEqual({
      kind: 'coupFourreWindow',
      attacker: 'p1',
      target: 'p2',
      hazard: accident,
    });
    // L'attaque n'a pas encore touche sa cible.
    expect(playerOf(next, 'p2').battlePile).toHaveLength(1);
  });

  it('n ouvre pas la fenetre quand la cible n a pas la botte', () => {
    const { accident, state } = setup([rem('roll')]);

    const next = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    expect(next.phase.kind).toBe('draw');
    expect(next.currentPlayer).toBe('p2');
    expect(isRolling(playerOf(next, 'p2'))).toBe(false);
  });

  it('annule l attaque, bascule le tour et compte le coup-fourre', () => {
    const botte = saf('drivingAce');
    const { accident, state } = setup([botte]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    const next = expectOk(
      reduce(attaque, { type: 'coupFourre', player: 'p2', cardId: botte.id }),
    );

    const p2 = playerOf(next, 'p2');
    expect(p2.safeties).toEqual(['drivingAce']);
    expect(p2.coupFourres).toEqual(['drivingAce']);
    expect(isRolling(p2)).toBe(true);
    expect(next.discardPile).toContainEqual(accident);
    expect(next.currentPlayer).toBe('p2');
  });

  it('preserve la main de six cartes de l auteur du coup-fourre', () => {
    // Botte posee (-1), carte de remplacement (+1), puis un tour normal avec sa propre
    // pioche (+1) et sa pose (-1) : le joueur repasse bien par 6.
    const botte = saf('drivingAce');
    const main = [botte, rem('roll'), dist(25), dist(50), dist(75), dist(100)];
    const accident = haz('accident');
    const state = makeRound([
      makePlayer('p1', { hand: [accident] }),
      makePlayer('p2', { hand: main, battlePile: [rem('roll')] }),
    ]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    const contre = expectOk(
      reduce(attaque, { type: 'coupFourre', player: 'p2', cardId: botte.id }),
    );
    expect(playerOf(contre, 'p2').hand).toHaveLength(6);
    expect(contre.phase.kind).toBe('draw');

    const pioche = expectOk(reduce(contre, { type: 'draw', player: 'p2' }));
    expect(playerOf(pioche, 'p2').hand).toHaveLength(7);

    const pose = expectOk(
      reduce(pioche, {
        type: 'playDistance',
        player: 'p2',
        cardId: main[2]?.id ?? '',
      }),
    );
    expect(playerOf(pose, 'p2').hand).toHaveLength(6);
  });

  it('applique l attaque et termine le tour de l attaquant en cas de renoncement', () => {
    const botte = saf('drivingAce');
    const { accident, state } = setup([botte]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    const next = expectOk(
      reduce(attaque, { type: 'declineCoupFourre', player: 'p2' }),
    );

    const p2 = playerOf(next, 'p2');
    expect(p2.safeties).toEqual([]);
    expect(isRolling(p2)).toBe(false);
    // Le tour de l'attaquant est termine : la main passe au joueur suivant.
    expect(next.currentPlayer).toBe('p2');
    expect(
      next.log.some((entry) => entry.event.type === 'coupFourreDeclined'),
    ).toBe(true);
  });

  it('refuse une botte qui ne correspond pas a l attaque', () => {
    const mauvaise = saf('extraTank');
    const bonne = saf('drivingAce');
    const { accident, state } = setup([bonne, mauvaise]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    const error = expectFail(
      reduce(attaque, { type: 'coupFourre', player: 'p2', cardId: mauvaise.id }),
    );
    expect(error).toEqual({
      code: 'wrongSafetyForCoupFourre',
      expected: 'drivingAce',
    });
  });

  it('interdit a l attaquant d agir pendant la fenetre', () => {
    const botte = saf('drivingAce');
    const { accident, state } = setup([botte]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: accident.id,
        target: 'p2',
      }),
    );
    expect(legalActions(attaque, 'p1')).toEqual([]);
    // Toute action etrangere a la fenetre est hors phase, quel qu en soit l auteur.
    expect(expectFail(reduce(attaque, { type: 'draw', player: 'p1' }))).toEqual({
      code: 'wrongPhase',
      phase: 'coupFourreWindow',
    });
    // Et le contre lui-meme n appartient qu a la cible.
    expect(
      expectFail(
        reduce(attaque, { type: 'coupFourre', player: 'p1', cardId: botte.id }),
      ),
    ).toEqual({ code: 'notCoupFourreTarget', target: 'p2' });
  });

  it('leve aussi la limite de vitesse en cours quand le contre est un vehicule prioritaire', () => {
    // Le feu rouge contre est defausse, et la limite de vitesse qui trainait sur l autre
    // pile tombe avec lui : la botte couvre les deux attaques.
    const botte = saf('rightOfWay');
    const feuRouge = haz('stop');
    const state = makeRound([
      makePlayer('p1', { hand: [feuRouge] }),
      makePlayer('p2', {
        hand: [botte],
        battlePile: [rem('roll')],
        speedPile: [haz('speedLimit')],
      }),
    ]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: feuRouge.id,
        target: 'p2',
      }),
    );
    const next = expectOk(
      reduce(attaque, { type: 'coupFourre', player: 'p2', cardId: botte.id }),
    );

    const p2 = playerOf(next, 'p2');
    expect(p2.coupFourres).toEqual(['rightOfWay']);
    expect(isRolling(p2)).toBe(true);
    expect(isSpeedLimited(p2)).toBe(false);
    expect(next.discardPile).toContainEqual(feuRouge);
    expect(next.discardPile).toHaveLength(2);
  });

  it('refuse un contre hors de toute fenetre', () => {
    const botte = saf('drivingAce');
    const state = makeRound([
      makePlayer('p1', { hand: [botte] }),
      makePlayer('p2'),
    ]);
    const error = expectFail(
      reduce(state, { type: 'coupFourre', player: 'p1', cardId: botte.id }),
    );
    expect(error.code).toBe('noCoupFourreWindow');
  });
});

describe('tour de jeu', () => {
  it('refuse une action hors de son tour', () => {
    const borne = dist(25);
    const state = makeRound([
      makePlayer('p1'),
      makePlayer('p2', { hand: [borne], battlePile: [rem('roll')] }),
    ]);

    const error = expectFail(
      reduce(state, { type: 'playDistance', player: 'p2', cardId: borne.id }),
    );
    expect(error).toEqual({ code: 'notYourTurn', currentPlayer: 'p1' });
  });

  it('refuse de piocher pendant la phase de pose', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')]);
    const error = expectFail(reduce(state, { type: 'draw', player: 'p1' }));
    expect(error).toEqual({ code: 'wrongPhase', phase: 'play' });
  });

  it('refuse de piocher sur une pioche vide', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')], {
      phase: { kind: 'draw' },
      drawPile: [],
    });
    const error = expectFail(reduce(state, { type: 'draw', player: 'p1' }));
    expect(error.code).toBe('drawPileEmpty');
  });

  it('refuse toute action une fois la manche terminee', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')], {
      phase: { kind: 'roundOver', winner: 'p1', reason: 'distance' },
    });
    const error = expectFail(reduce(state, { type: 'draw', player: 'p1' }));
    expect(error.code).toBe('roundOver');
  });

  it('defausse et passe la main', () => {
    const carte = dist(200);
    const state = makeRound([
      makePlayer('p1', { hand: [carte] }),
      makePlayer('p2'),
    ]);

    const next = expectOk(
      reduce(state, { type: 'discard', player: 'p1', cardId: carte.id }),
    );
    expect(next.discardPile).toEqual([carte]);
    expect(next.currentPlayer).toBe('p2');
  });
});

describe('presence', () => {
  it('marque un joueur deconnecte sans toucher au tour ni au journal', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')]);
    const next = setConnected(state, 'p2', false);

    expect(playerOf(next, 'p2').connected).toBe(false);
    expect(playerOf(next, 'p1').connected).toBe(true);
    expect(next.currentPlayer).toBe(state.currentPlayer);
    expect(next.log).toEqual(state.log);
  });

  it('ne cree pas d etat quand rien ne change', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')]);
    expect(setConnected(state, 'p1', true)).toBe(state);
    expect(setConnected(state, 'inconnu', false)).toBe(state);
  });
});

describe('fin de manche par epuisement', () => {
  it('termine la manche quand plus personne ne peut poser', () => {
    const inutile1 = rem('gas');
    const inutile2 = rem('spareTire');
    const state = makeRound(
      [
        makePlayer('p1', { hand: [inutile1] }),
        makePlayer('p2', { hand: [inutile2] }),
      ],
      { drawPile: [] },
    );

    const next = expectOk(
      reduce(state, { type: 'discard', player: 'p1', cardId: inutile1.id }),
    );
    expect(next.phase).toEqual({
      kind: 'roundOver',
      winner: null,
      reason: 'exhaustion',
    });
  });

  it('continue tant qu un joueur peut encore poser', () => {
    const inutile = rem('gas');
    const state = makeRound(
      [
        makePlayer('p1', { hand: [inutile] }),
        makePlayer('p2', {
          hand: [dist(25)],
          battlePile: [rem('roll')],
        }),
      ],
      { drawPile: [] },
    );

    const next = expectOk(
      reduce(state, { type: 'discard', player: 'p1', cardId: inutile.id }),
    );
    expect(next.phase.kind).toBe('play');
    expect(next.currentPlayer).toBe('p2');
  });

  it('saute un joueur qui n a plus de cartes', () => {
    const inutile = rem('gas');
    const state = makeRound(
      [
        makePlayer('p1', { hand: [inutile] }),
        makePlayer('p2', { hand: [] }),
        makePlayer('p3', { hand: [dist(25)], battlePile: [rem('roll')] }),
      ],
      { drawPile: [] },
    );

    const next = expectOk(
      reduce(state, { type: 'discard', player: 'p1', cardId: inutile.id }),
    );
    expect(next.currentPlayer).toBe('p3');
  });
});

describe('legalActions', () => {
  it('ne propose rien a un joueur dont ce n est pas le tour', () => {
    const state = makeRound([
      makePlayer('p1', { hand: [dist(25)] }),
      makePlayer('p2', { hand: [dist(25)], battlePile: [rem('roll')] }),
    ]);
    expect(legalActions(state, 'p2')).toEqual([]);
  });

  it('propose une seule pioche en phase de pioche', () => {
    const state = makeRound([makePlayer('p1'), makePlayer('p2')], {
      phase: { kind: 'draw' },
    });
    expect(legalActions(state, 'p1')).toEqual([
      { type: 'draw', player: 'p1' },
    ]);
  });

  it('enumere une attaque par cible possible', () => {
    const feuRouge = haz('stop');
    const state = makeRound([
      makePlayer('p1', { hand: [feuRouge] }),
      makePlayer('p2', { battlePile: [rem('roll')] }),
      makePlayer('p3', { battlePile: [rem('roll')] }),
      makePlayer('p4', { safeties: ['rightOfWay'], battlePile: [rem('roll')] }),
    ]);

    const attaques = legalActions(state, 'p1').filter(
      (action) => action.type === 'playHazard',
    );
    expect(attaques.map((action) => action.target)).toEqual(['p2', 'p3']);
  });

  it('propose toujours la defausse, meme avec des cartes jouables', () => {
    const borne = dist(25);
    const state = makeRound([
      makePlayer('p1', { hand: [borne], battlePile: [rem('roll')] }),
      makePlayer('p2'),
    ]);

    const actions = legalActions(state, 'p1');
    expect(actions).toContainEqual({
      type: 'playDistance',
      player: 'p1',
      cardId: borne.id,
    });
    expect(actions).toContainEqual({
      type: 'discard',
      player: 'p1',
      cardId: borne.id,
    });
  });

  it('n offre que le contre ou le renoncement pendant la fenetre de coup-fourre', () => {
    const botte = saf('punctureProof');
    const crevaison = haz('flatTire');
    const state = makeRound([
      makePlayer('p1', { hand: [crevaison] }),
      makePlayer('p2', { hand: [botte, dist(25)], battlePile: [rem('roll')] }),
    ]);

    const attaque = expectOk(
      reduce(state, {
        type: 'playHazard',
        player: 'p1',
        cardId: crevaison.id,
        target: 'p2',
      }),
    );
    expect(legalActions(attaque, 'p2')).toEqual([
      { type: 'coupFourre', player: 'p2', cardId: botte.id },
      { type: 'declineCoupFourre', player: 'p2' },
    ]);
  });
});
