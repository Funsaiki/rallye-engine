/**
 * Reducteur de regles et predicats de legalite.
 *
 * Contrat (§6.1) : fonction pure, aucune mutation de l'entree, aucune exception pour une
 * action illegale — elle produit `{ ok: false, error }`. Les seuls `throw` du fichier
 * concernent une configuration de manche invalide, c'est-a-dire un bug appelant.
 *
 * `legalActions` et `reduce` partagent les memes predicats `check*` : le client grise les
 * cartes et le serveur valide avec exactement le meme code, il ne peut pas y avoir de
 * divergence entre les deux.
 */

import {
  HAZARDS_COVERED_BY_SAFETY,
  REMEDY_FOR_HAZARD,
  SAFETY_FOR_HAZARD,
  buildDeck,
} from './cards.js';
import { nextInt, shuffle } from './rng.js';
import type {
  Action,
  CardInstance,
  DistanceCard,
  GameEvent,
  Hazard,
  Phase,
  PlayerId,
  PlayerState,
  ReduceResult,
  Remedy,
  RoundEndReason,
  RoundState,
  RuleViolation,
  Safety,
  TeamId,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Constantes de regle                                                 */
/* ------------------------------------------------------------------ */

export const TARGET_DISTANCE = 1000;
export const HAND_SIZE = 6;
/** Sous limite de vitesse, seules les bornes de 25 et 50 restent jouables. */
export const SPEED_LIMIT_MAX_DISTANCE = 50;
export const MAX_TWO_HUNDREDS_PER_ROUND = 2;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/* ------------------------------------------------------------------ */
/* Selecteurs                                                          */
/* ------------------------------------------------------------------ */

export function top<T>(pile: readonly T[]): T | undefined {
  return pile.length > 0 ? pile[pile.length - 1] : undefined;
}

/** L'attaque au sommet d'une pile, si cette pile est bloquee. */
export function topHazard(pile: readonly CardInstance[]): Hazard | undefined {
  const card = top(pile);
  return card !== undefined && card.card.kind === 'hazard'
    ? card.card.hazard
    : undefined;
}

export function distanceTotal(player: PlayerState): number {
  let total = 0;
  for (const instance of player.distancePile) {
    if (instance.card.kind === 'distance') {
      total += instance.card.value;
    }
  }
  return total;
}

export function twoHundredsPlayed(player: PlayerState): number {
  let count = 0;
  for (const instance of player.distancePile) {
    if (instance.card.kind === 'distance' && instance.card.value === 200) {
      count += 1;
    }
  }
  return count;
}

export function hasSafety(player: PlayerState, safety: Safety): boolean {
  return player.safeties.includes(safety);
}

/** L'attaque qui bloque la pile de bataille. La limite de vitesse n'y figure jamais. */
export function battleHazard(player: PlayerState): Hazard | undefined {
  return topHazard(player.battlePile);
}

export function isSpeedLimited(player: PlayerState): boolean {
  return topHazard(player.speedPile) === 'speedLimit';
}

/**
 * La pile de bataille permet-elle d'avancer ?
 *
 * Parer suffit a repartir (§5.3) : n'importe quelle parade au sommet remet la pile en
 * marche. Le feu rouge fait exception, mais elle se resout d'elle-meme puisque son unique
 * parade est le feu vert — qui se retrouve alors au sommet.
 *
 * Seule une pile vide n'est pas roulante : il faut un feu vert pour s'elancer. Le Vehicule
 * prioritaire en dispense (§5.5), et c'est desormais la l'essentiel de son avantage.
 */
export function isRolling(player: PlayerState): boolean {
  if (battleHazard(player) !== undefined) {
    return false;
  }
  if (hasSafety(player, 'rightOfWay')) {
    return true;
  }
  // La fin de limite vit sur la pile de vitesse : une parade trouvee ici ne peut etre
  // qu'un feu vert, de l'essence, une roue de secours ou des reparations.
  const card = top(player.battlePile);
  return card !== undefined && card.card.kind === 'remedy';
}

/* ------------------------------------------------------------------ */
/* Predicats de legalite                                               */
/* ------------------------------------------------------------------ */

function checkPlayDistance(
  player: PlayerState,
  card: DistanceCard,
): RuleViolation | undefined {
  if (!isRolling(player)) {
    return { code: 'notRolling' };
  }
  if (isSpeedLimited(player) && card.value > SPEED_LIMIT_MAX_DISTANCE) {
    return { code: 'speedLimited', maxValue: SPEED_LIMIT_MAX_DISTANCE };
  }
  const total = distanceTotal(player) + card.value;
  if (total > TARGET_DISTANCE) {
    // Le total doit tomber exactement sur 1000 : toute pose qui depasse est interdite.
    return { code: 'wouldExceedTarget', total, target: TARGET_DISTANCE };
  }
  if (
    card.value === 200 &&
    twoHundredsPlayed(player) >= MAX_TWO_HUNDREDS_PER_ROUND
  ) {
    return { code: 'twoHundredLimitReached', limit: MAX_TWO_HUNDREDS_PER_ROUND };
  }
  return undefined;
}

function checkPlayHazard(
  state: RoundState,
  attacker: PlayerState,
  hazard: Hazard,
  targetId: PlayerId,
): RuleViolation | undefined {
  const target = state.players[targetId];
  if (target === undefined) {
    return { code: 'unknownPlayer', player: targetId };
  }
  // Une equipe par joueur en v1, donc ce test se reduit a « pas sur soi-meme ». Il est
  // ecrit ainsi pour rester juste le jour ou le mode equipes arrive.
  if (target.teamId === attacker.teamId) {
    return { code: 'targetIsAlly', target: targetId };
  }
  const safety = SAFETY_FOR_HAZARD[hazard];
  if (hasSafety(target, safety)) {
    return { code: 'targetImmune', safety };
  }
  if (hazard === 'speedLimit') {
    // Les deux piles sont independantes : une limite de vitesse frappe aussi un joueur
    // arrete par un feu rouge, ou qui n'a pas encore demarre. Seul l'etat de sa pile de
    // vitesse compte.
    return isSpeedLimited(target)
      ? { code: 'targetAlreadySpeedLimited' }
      : undefined;
  }
  // On n'attaque pas quelqu'un qui est deja arrete, ni quelqu'un qui n'a pas demarre.
  return isRolling(target) ? undefined : { code: 'targetNotRolling' };
}

function checkPlayRemedy(
  player: PlayerState,
  remedy: Remedy,
): RuleViolation | undefined {
  if (remedy === 'endOfLimit') {
    return isSpeedLimited(player) ? undefined : { code: 'notSpeedLimited' };
  }

  const blocking = battleHazard(player);
  if (remedy === 'roll') {
    if (blocking !== undefined && blocking !== 'stop') {
      // Il faut d'abord la parade specifique de la panne en cours.
      return { code: 'remedyMismatch', hazard: blocking };
    }
    // Depuis que parer suffit a repartir, le feu vert ne sert plus qu'a deux choses :
    // demarrer, et lever un feu rouge. Par-dessus une parade il n'aurait aucun effet, et
    // `legalActions` ne doit jamais proposer un coup vide a l'UI.
    return isRolling(player) ? { code: 'alreadyRolling' } : undefined;
  }

  if (blocking === undefined) {
    return { code: 'noHazardToRemedy' };
  }
  return REMEDY_FOR_HAZARD[blocking] === remedy
    ? undefined
    : { code: 'remedyMismatch', hazard: blocking };
}

function checkPlaySafety(
  player: PlayerState,
  safety: Safety,
): RuleViolation | undefined {
  // Une botte est jouable a tout moment de son tour, y compris sans attaque en cours.
  return hasSafety(player, safety)
    ? { code: 'safetyAlreadyPlayed', safety }
    : undefined;
}

/* ------------------------------------------------------------------ */
/* Mise en place                                                       */
/* ------------------------------------------------------------------ */

export interface Seat {
  readonly id: PlayerId;
  readonly teamId: TeamId;
}

export interface RoundSetup {
  readonly players: readonly Seat[];
  readonly seed: number;
  /** Tire au sort avec le PRNG de la manche si absent. */
  readonly firstPlayer?: PlayerId;
}

export function startRound(setup: RoundSetup): RoundState {
  const seats = setup.players;
  if (seats.length < MIN_PLAYERS || seats.length > MAX_PLAYERS) {
    throw new RangeError(
      `une manche se joue de ${MIN_PLAYERS} a ${MAX_PLAYERS} joueurs, ${seats.length} demandes`,
    );
  }
  const order = seats.map((seat) => seat.id);
  if (new Set(order).size !== order.length) {
    throw new RangeError('identifiants de joueurs dupliques');
  }

  const shuffled = shuffle(buildDeck(), setup.seed);
  let rngState = shuffled.state;
  const cards = shuffled.value;

  // Le paquet est deja melange : distribuer par tranches contigues ou une carte a la fois
  // revient strictement au meme, autant prendre la forme la plus lisible.
  const players: Record<PlayerId, PlayerState> = {};
  seats.forEach((seat, index) => {
    players[seat.id] = {
      id: seat.id,
      teamId: seat.teamId,
      hand: cards.slice(index * HAND_SIZE, (index + 1) * HAND_SIZE),
      battlePile: [],
      speedPile: [],
      distancePile: [],
      safeties: [],
      coupFourres: [],
      connected: true,
    };
  });
  const drawPile = cards.slice(seats.length * HAND_SIZE);

  let firstPlayer = setup.firstPlayer;
  if (firstPlayer === undefined) {
    const draw = nextInt(rngState, order.length);
    rngState = draw.state;
    const picked = order[draw.value];
    if (picked === undefined) {
      throw new RangeError('tirage du premier joueur hors bornes');
    }
    firstPlayer = picked;
  } else if (!order.includes(firstPlayer)) {
    throw new RangeError(`premier joueur inconnu : ${firstPlayer}`);
  }

  return {
    players,
    order,
    currentPlayer: firstPlayer,
    phase: { kind: 'draw' },
    drawPile,
    discardPile: [],
    rngState,
    log: [{ seq: 0, event: { type: 'roundStarted', firstPlayer } }],
  };
}

/**
 * Marque la presence d'un joueur.
 *
 * Deliberement hors du systeme d'actions : se deconnecter n'est pas un coup, ca ne se
 * refuse pas, ca ne fait pas passer le tour et ca n'a pas a apparaitre dans le journal.
 * Un joueur deconnecte reste dans l'ordre du tour — il revient avec le meme code (§2).
 */
export function setConnected(
  state: RoundState,
  playerId: PlayerId,
  connected: boolean,
): RoundState {
  const player = state.players[playerId];
  if (player === undefined || player.connected === connected) {
    return state;
  }
  return withPlayer(state, { ...player, connected });
}

/* ------------------------------------------------------------------ */
/* Actions legales                                                     */
/* ------------------------------------------------------------------ */

/**
 * Les poses possibles pour un joueur, sans tenir compte du tour ni de la phase.
 *
 * Sert a deux choses : construire `legalActions`, et decider si la manche est bloquee
 * apres epuisement de la pioche. La defausse en est volontairement absente — elle est
 * toujours possible, donc elle ne dit rien sur la capacite a faire avancer la partie.
 */
function playableCardActions(
  state: RoundState,
  player: PlayerState,
): Action[] {
  const actions: Action[] = [];
  for (const instance of player.hand) {
    const card = instance.card;
    switch (card.kind) {
      case 'distance':
        if (checkPlayDistance(player, card) === undefined) {
          actions.push({
            type: 'playDistance',
            player: player.id,
            cardId: instance.id,
          });
        }
        break;
      case 'hazard':
        for (const targetId of state.order) {
          if (checkPlayHazard(state, player, card.hazard, targetId) === undefined) {
            actions.push({
              type: 'playHazard',
              player: player.id,
              cardId: instance.id,
              target: targetId,
            });
          }
        }
        break;
      case 'remedy':
        if (checkPlayRemedy(player, card.remedy) === undefined) {
          actions.push({
            type: 'playRemedy',
            player: player.id,
            cardId: instance.id,
          });
        }
        break;
      case 'safety':
        if (checkPlaySafety(player, card.safety) === undefined) {
          actions.push({
            type: 'playSafety',
            player: player.id,
            cardId: instance.id,
          });
        }
        break;
    }
  }
  return actions;
}

export function legalActions(state: RoundState, playerId: PlayerId): Action[] {
  const player = state.players[playerId];
  if (player === undefined) {
    return [];
  }
  const phase = state.phase;
  switch (phase.kind) {
    case 'roundOver':
      return [];
    case 'coupFourreWindow': {
      if (phase.target !== playerId) {
        return [];
      }
      const hazard = phase.hazard.card;
      if (hazard.kind !== 'hazard') {
        return [];
      }
      const expected = SAFETY_FOR_HAZARD[hazard.hazard];
      const counters = player.hand
        .filter(
          (instance) =>
            instance.card.kind === 'safety' && instance.card.safety === expected,
        )
        .map<Action>((instance) => ({
          type: 'coupFourre',
          player: playerId,
          cardId: instance.id,
        }));
      return [...counters, { type: 'declineCoupFourre', player: playerId }];
    }
    case 'draw':
      if (state.currentPlayer !== playerId || state.drawPile.length === 0) {
        return [];
      }
      return [{ type: 'draw', player: playerId }];
    case 'play': {
      if (state.currentPlayer !== playerId) {
        return [];
      }
      const discards = player.hand.map<Action>((instance) => ({
        type: 'discard',
        player: playerId,
        cardId: instance.id,
      }));
      return [...playableCardActions(state, player), ...discards];
    }
  }
}

/* ------------------------------------------------------------------ */
/* Reducteur                                                           */
/* ------------------------------------------------------------------ */

export function reduce(state: RoundState, action: Action): ReduceResult {
  const actor = state.players[action.player];
  if (actor === undefined) {
    return fail({ code: 'unknownPlayer', player: action.player });
  }

  const phase = state.phase;
  if (phase.kind === 'roundOver') {
    return fail({ code: 'roundOver' });
  }

  if (phase.kind === 'coupFourreWindow') {
    if (action.type !== 'coupFourre' && action.type !== 'declineCoupFourre') {
      return fail({ code: 'wrongPhase', phase: phase.kind });
    }
    if (action.player !== phase.target) {
      return fail({ code: 'notCoupFourreTarget', target: phase.target });
    }
    return action.type === 'coupFourre'
      ? applyCoupFourre(state, phase, actor, action.cardId)
      : applyDecline(state, phase);
  }

  if (action.type === 'coupFourre' || action.type === 'declineCoupFourre') {
    return fail({ code: 'noCoupFourreWindow' });
  }
  if (action.player !== state.currentPlayer) {
    return fail({ code: 'notYourTurn', currentPlayer: state.currentPlayer });
  }

  if (action.type === 'draw') {
    return phase.kind === 'draw'
      ? applyDraw(state, actor)
      : fail({ code: 'wrongPhase', phase: phase.kind });
  }
  if (phase.kind !== 'play') {
    return fail({ code: 'wrongPhase', phase: phase.kind });
  }

  switch (action.type) {
    case 'playDistance':
      return applyPlayDistance(state, actor, action.cardId);
    case 'playHazard':
      return applyPlayHazard(state, actor, action.cardId, action.target);
    case 'playRemedy':
      return applyPlayRemedy(state, actor, action.cardId);
    case 'playSafety':
      return applyPlaySafety(state, actor, action.cardId);
    case 'discard':
      return applyDiscard(state, actor, action.cardId);
  }
}

/* ------------------------------------------------------------------ */
/* Application des actions                                             */
/* ------------------------------------------------------------------ */

function applyDraw(state: RoundState, actor: PlayerState): ReduceResult {
  const next = state.drawPile[0];
  if (next === undefined) {
    return fail({ code: 'drawPileEmpty' });
  }
  const events: GameEvent[] = [];
  let result = withPlayer(state, { ...actor, hand: [...actor.hand, next] });
  result = { ...result, drawPile: state.drawPile.slice(1) };
  result = record(result, events, { type: 'drew', player: actor.id });
  return { ok: true, state: { ...result, phase: { kind: 'play' } }, events };
}

function applyPlayDistance(
  state: RoundState,
  actor: PlayerState,
  cardId: string,
): ReduceResult {
  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  if (instance.card.kind !== 'distance') {
    return fail({ code: 'wrongCardKind', expected: 'distance' });
  }
  const violation = checkPlayDistance(actor, instance.card);
  if (violation !== undefined) {
    return fail(violation);
  }

  const events: GameEvent[] = [];
  const player: PlayerState = {
    ...actor,
    hand: withoutCard(actor.hand, cardId),
    distancePile: [...actor.distancePile, instance],
  };
  const total = distanceTotal(player);
  let result = record(withPlayer(state, player), events, {
    type: 'distancePlayed',
    player: actor.id,
    value: instance.card.value,
    total,
  });
  result =
    total === TARGET_DISTANCE
      ? endRound(result, events, actor.id, 'distance')
      : finishTurn(result, events);
  return { ok: true, state: result, events };
}

function applyPlayHazard(
  state: RoundState,
  actor: PlayerState,
  cardId: string,
  targetId: PlayerId,
): ReduceResult {
  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  if (instance.card.kind !== 'hazard') {
    return fail({ code: 'wrongCardKind', expected: 'hazard' });
  }
  const hazard = instance.card.hazard;
  const violation = checkPlayHazard(state, actor, hazard, targetId);
  if (violation !== undefined) {
    return fail(violation);
  }
  const target = state.players[targetId];
  if (target === undefined) {
    return fail({ code: 'unknownPlayer', player: targetId });
  }

  const events: GameEvent[] = [];
  // La carte quitte la main de l'attaquant des maintenant : pendant la fenetre de
  // coup-fourre elle n'appartient plus a personne, elle est portee par la phase.
  let result = withPlayer(state, {
    ...actor,
    hand: withoutCard(actor.hand, cardId),
  });

  if (holdsSafetyInHand(target, SAFETY_FOR_HAZARD[hazard])) {
    result = record(result, events, {
      type: 'coupFourreWindowOpened',
      target: targetId,
    });
    const phase: Phase = {
      kind: 'coupFourreWindow',
      attacker: actor.id,
      target: targetId,
      hazard: instance,
    };
    return { ok: true, state: { ...result, phase }, events };
  }

  result = applyHazardToTarget(result, targetId, instance);
  result = record(result, events, {
    type: 'hazardPlayed',
    player: actor.id,
    target: targetId,
    hazard,
  });
  return { ok: true, state: finishTurn(result, events), events };
}

function applyPlayRemedy(
  state: RoundState,
  actor: PlayerState,
  cardId: string,
): ReduceResult {
  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  if (instance.card.kind !== 'remedy') {
    return fail({ code: 'wrongCardKind', expected: 'remedy' });
  }
  const remedy = instance.card.remedy;
  const violation = checkPlayRemedy(actor, remedy);
  if (violation !== undefined) {
    return fail(violation);
  }

  const events: GameEvent[] = [];
  // Une parade posee laisse la pile de bataille a l'arret : il faudra un feu vert ensuite,
  // sauf pour le detenteur du Vehicule prioritaire (cf. `isRolling`).
  const player: PlayerState =
    remedy === 'endOfLimit'
      ? { ...actor, hand: withoutCard(actor.hand, cardId), speedPile: [...actor.speedPile, instance] }
      : { ...actor, hand: withoutCard(actor.hand, cardId), battlePile: [...actor.battlePile, instance] };
  const result = record(withPlayer(state, player), events, {
    type: 'remedyPlayed',
    player: actor.id,
    remedy,
  });
  return { ok: true, state: finishTurn(result, events), events };
}

function applyPlaySafety(
  state: RoundState,
  actor: PlayerState,
  cardId: string,
): ReduceResult {
  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  if (instance.card.kind !== 'safety') {
    return fail({ code: 'wrongCardKind', expected: 'safety' });
  }
  const safety = instance.card.safety;
  const violation = checkPlaySafety(actor, safety);
  if (violation !== undefined) {
    return fail(violation);
  }

  const events: GameEvent[] = [];
  const posed = poseSafety(
    { ...actor, hand: withoutCard(actor.hand, cardId) },
    safety,
    false,
  );
  let result = withPlayer(state, posed.player);
  result = {
    ...result,
    discardPile: [...result.discardPile, ...posed.discarded],
  };
  result = record(result, events, {
    type: 'safetyPlayed',
    player: actor.id,
    safety,
    coupFourre: false,
  });
  // Une botte donne droit a rejouer : le joueur repioche et joue a nouveau.
  return { ok: true, state: openTurn(result, actor.id, events), events };
}

function applyCoupFourre(
  state: RoundState,
  phase: Extract<Phase, { kind: 'coupFourreWindow' }>,
  actor: PlayerState,
  cardId: string,
): ReduceResult {
  const pending = phase.hazard.card;
  if (pending.kind !== 'hazard') {
    return fail({ code: 'noCoupFourreWindow' });
  }
  const expected = SAFETY_FOR_HAZARD[pending.hazard];

  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  if (instance.card.kind !== 'safety') {
    return fail({ code: 'wrongCardKind', expected: 'safety' });
  }
  if (instance.card.safety !== expected) {
    return fail({ code: 'wrongSafetyForCoupFourre', expected });
  }

  const events: GameEvent[] = [];
  const posed = poseSafety(
    { ...actor, hand: withoutCard(actor.hand, cardId) },
    expected,
    true,
  );
  let result = withPlayer(state, posed.player);
  // L'attaque contree est defaussee, ainsi que toute attaque en cours que la botte annule.
  result = {
    ...result,
    discardPile: [...result.discardPile, phase.hazard, ...posed.discarded],
  };
  result = record(result, events, {
    type: 'safetyPlayed',
    player: actor.id,
    safety: expected,
    coupFourre: true,
  });
  // La carte de remplacement ramene la main a 6 ; le tour qui s'ouvre ensuite comporte sa
  // propre pioche, sans quoi le joueur finirait a 5 et l'invariant du §5.2 tomberait.
  result = drawReplacement(result, actor.id, events);
  return { ok: true, state: openTurn(result, actor.id, events), events };
}

function applyDecline(
  state: RoundState,
  phase: Extract<Phase, { kind: 'coupFourreWindow' }>,
): ReduceResult {
  const pending = phase.hazard.card;
  if (pending.kind !== 'hazard') {
    return fail({ code: 'noCoupFourreWindow' });
  }
  const events: GameEvent[] = [];
  let result = applyHazardToTarget(state, phase.target, phase.hazard);
  result = record(result, events, {
    type: 'coupFourreDeclined',
    player: phase.target,
  });
  result = record(result, events, {
    type: 'hazardPlayed',
    player: phase.attacker,
    target: phase.target,
    hazard: pending.hazard,
  });
  return { ok: true, state: finishTurn(result, events), events };
}

function applyDiscard(
  state: RoundState,
  actor: PlayerState,
  cardId: string,
): ReduceResult {
  const instance = handCard(actor, cardId);
  if (instance === undefined) {
    return fail({ code: 'cardNotInHand', cardId });
  }
  const events: GameEvent[] = [];
  let result = withPlayer(state, {
    ...actor,
    hand: withoutCard(actor.hand, cardId),
  });
  result = { ...result, discardPile: [...result.discardPile, instance] };
  result = record(result, events, {
    type: 'discarded',
    player: actor.id,
    card: instance.card,
  });
  return { ok: true, state: finishTurn(result, events), events };
}

/* ------------------------------------------------------------------ */
/* Mecanique interne                                                   */
/* ------------------------------------------------------------------ */

function fail(error: RuleViolation): ReduceResult {
  return { ok: false, error };
}

function handCard(
  player: PlayerState,
  cardId: string,
): CardInstance | undefined {
  return player.hand.find((instance) => instance.id === cardId);
}

function holdsSafetyInHand(player: PlayerState, safety: Safety): boolean {
  return player.hand.some(
    (instance) =>
      instance.card.kind === 'safety' && instance.card.safety === safety,
  );
}

function withoutCard(
  hand: readonly CardInstance[],
  cardId: string,
): CardInstance[] {
  return hand.filter((instance) => instance.id !== cardId);
}

function withPlayer(state: RoundState, player: PlayerState): RoundState {
  return {
    ...state,
    players: { ...state.players, [player.id]: player },
  };
}

function record(
  state: RoundState,
  events: GameEvent[],
  event: GameEvent,
): RoundState {
  events.push(event);
  return { ...state, log: [...state.log, { seq: state.log.length, event }] };
}

function applyHazardToTarget(
  state: RoundState,
  targetId: PlayerId,
  instance: CardInstance,
): RoundState {
  const target = state.players[targetId];
  if (target === undefined || instance.card.kind !== 'hazard') {
    return state;
  }
  return withPlayer(
    state,
    instance.card.hazard === 'speedLimit'
      ? { ...target, speedPile: [...target.speedPile, instance] }
      : { ...target, battlePile: [...target.battlePile, instance] },
  );
}

interface PosedSafety {
  readonly player: PlayerState;
  /** Attaques annulees par la pose, a envoyer a la defausse. */
  readonly discarded: readonly CardInstance[];
}

/**
 * Pose une botte : immunite definitive, et annulation immediate des attaques qu'elle
 * couvre si elles sont en cours.
 *
 * Le Vehicule prioritaire est le seul cas ou deux piles sont touchees : il leve a la fois
 * un feu rouge sur la pile de bataille et une limite de vitesse sur la pile de vitesse.
 */
function poseSafety(
  player: PlayerState,
  safety: Safety,
  coupFourre: boolean,
): PosedSafety {
  let battlePile = player.battlePile;
  let speedPile = player.speedPile;
  const discarded: CardInstance[] = [];

  for (const hazard of HAZARDS_COVERED_BY_SAFETY[safety]) {
    if (hazard === 'speedLimit') {
      const card = top(speedPile);
      if (card !== undefined && topHazard(speedPile) === 'speedLimit') {
        discarded.push(card);
        speedPile = speedPile.slice(0, -1);
      }
      continue;
    }
    const card = top(battlePile);
    if (card !== undefined && topHazard(battlePile) === hazard) {
      discarded.push(card);
      battlePile = battlePile.slice(0, -1);
    }
  }

  return {
    player: {
      ...player,
      battlePile,
      speedPile,
      safeties: [...player.safeties, safety],
      coupFourres: coupFourre
        ? [...player.coupFourres, safety]
        : player.coupFourres,
    },
    discarded,
  };
}

function drawReplacement(
  state: RoundState,
  playerId: PlayerId,
  events: GameEvent[],
): RoundState {
  const next = state.drawPile[0];
  const player = state.players[playerId];
  if (next === undefined || player === undefined) {
    return state;
  }
  const result = withPlayer(
    { ...state, drawPile: state.drawPile.slice(1) },
    { ...player, hand: [...player.hand, next] },
  );
  return record(result, events, { type: 'drew', player: playerId });
}

function nextPlayerId(state: RoundState, from: PlayerId): PlayerId {
  const index = state.order.indexOf(from);
  return state.order[(index + 1) % state.order.length] ?? from;
}

function finishTurn(state: RoundState, events: GameEvent[]): RoundState {
  return openTurn(state, nextPlayerId(state, state.currentPlayer), events);
}

/**
 * Ouvre un tour pour `playerId`, ou termine la manche si plus rien ne peut avancer.
 *
 * Une fois la pioche vide, les mains decroissent et la manche s'arrete des qu'aucun joueur
 * ne peut plus poser quoi que ce soit. S'arreter sur « plus aucune action legale » ne
 * marcherait pas : la defausse reste toujours possible, la manche ne finirait jamais.
 */
function openTurn(
  state: RoundState,
  playerId: PlayerId,
  events: GameEvent[],
): RoundState {
  if (state.drawPile.length === 0 && !hasAnyUsefulAction(state)) {
    return endRound(state, events, null, 'exhaustion');
  }

  // Un joueur a court de cartes n'a aucune action a proposer : lui donner la main
  // bloquerait la manche. La boucle se termine forcement, puisque le test ci-dessus
  // garantit qu'au moins un joueur a encore de quoi jouer.
  let candidate = playerId;
  for (let hop = 0; hop < state.order.length; hop += 1) {
    const player = state.players[candidate];
    if (
      player !== undefined &&
      (player.hand.length > 0 || state.drawPile.length > 0)
    ) {
      break;
    }
    candidate = nextPlayerId(state, candidate);
  }

  const phase: Phase =
    state.drawPile.length > 0 ? { kind: 'draw' } : { kind: 'play' };
  return record(
    { ...state, currentPlayer: candidate, phase },
    events,
    { type: 'turnChanged', player: candidate },
  );
}

function hasAnyUsefulAction(state: RoundState): boolean {
  return state.order.some((id) => {
    const player = state.players[id];
    return player !== undefined && playableCardActions(state, player).length > 0;
  });
}

function endRound(
  state: RoundState,
  events: GameEvent[],
  winner: PlayerId | null,
  reason: RoundEndReason,
): RoundState {
  const result = record(state, events, {
    type: 'roundEnded',
    winner,
    reason,
  });
  return { ...result, phase: { kind: 'roundOver', winner, reason } };
}
