/**
 * Decompte des points de fin de manche.
 *
 * Le bareme est un objet de configuration et non des constantes en dur : les valeurs
 * varient selon les editions et les sources (§5.7), et il faut pouvoir en ajuster une
 * apres une vraie partie sans toucher au calcul.
 *
 * Le calcul est purement derive de l'etat : c'est pour cela que `distancePile` stocke les
 * cartes et non un total, et que `coupFourres` est un sous-ensemble de `safeties`.
 */

import { SAFETIES } from './cards.js';
import { distanceTotal, twoHundredsPlayed } from './rules.js';
import type {
  PlayerId,
  PlayerState,
  RoundEndReason,
  RoundState,
  TeamId,
} from './types.js';

/* ------------------------------------------------------------------ */
/* Bareme                                                              */
/* ------------------------------------------------------------------ */

export interface ScoringTable {
  /** Points par kilometre parcouru. */
  readonly perKilometre: number;
  /** Prime au joueur qui atteint les 1000 bornes. */
  readonly roundCompleted: number;
  /** Par botte posee. Une botte restee en main ne rapporte rien. */
  readonly safety: number;
  /** Prime supplementaire pour les quatre bottes posees. */
  readonly allSafeties: number;
  /** Par coup-fourre, en plus des points de la botte elle-meme. */
  readonly coupFourre: number;
  /** Capot : tous les adversaires terminent a 0 borne. */
  readonly shutout: number;
  /** Manche gagnee sans avoir joue de carte 200. */
  readonly noTwoHundreds: number;
  /** Manche gagnee alors que la pioche etait deja epuisee. */
  readonly emptyDrawPileWin: number;
}

export const DEFAULT_SCORING_TABLE: ScoringTable = {
  perKilometre: 1,
  roundCompleted: 400,
  safety: 100,
  allSafeties: 300,
  coupFourre: 300,
  shutout: 500,
  // Certaines editions donnent 200 ici : c'est exactement le genre d'arbitrage qu'on ne
  // veut pas figer dans le calcul.
  noTwoHundreds: 300,
  emptyDrawPileWin: 300,
};

/** Total cumule a partir duquel la partie s'arrete. */
export const GAME_TARGET = 5000;

/* ------------------------------------------------------------------ */
/* Resultat                                                            */
/* ------------------------------------------------------------------ */

export type ScoreLineKind =
  | 'distance'
  | 'roundCompleted'
  | 'safeties'
  | 'allSafeties'
  | 'coupFourres'
  | 'shutout'
  | 'noTwoHundreds'
  | 'emptyDrawPileWin';

export interface ScoreLine {
  readonly kind: ScoreLineKind;
  /** Kilometres pour la distance, nombre de cartes pour les bottes, 1 pour une prime. */
  readonly count: number;
  readonly points: number;
}

export interface PlayerScore {
  readonly playerId: PlayerId;
  readonly teamId: TeamId;
  readonly distance: number;
  /** Detail ligne a ligne, dans l'ordre de la feuille de score. */
  readonly lines: readonly ScoreLine[];
  readonly total: number;
}

export interface RoundScore {
  /** Faux si la manche est encore en cours : les primes de fin ne sont pas attribuees. */
  readonly finished: boolean;
  readonly winner: PlayerId | null;
  readonly reason: RoundEndReason | null;
  readonly players: Readonly<Record<PlayerId, PlayerScore>>;
  /** Agregation par equipe. Une equipe par joueur en v1. */
  readonly teams: Readonly<Record<TeamId, number>>;
}

/* ------------------------------------------------------------------ */
/* Calcul                                                              */
/* ------------------------------------------------------------------ */

/**
 * Capot : le vainqueur de la manche n'a laisse aucun adversaire parcourir la moindre
 * borne.
 *
 * Interpretation retenue pour les parties a trois joueurs et plus (cf. docs/arbitrages) :
 * la prime est unique et exige que *tous* les adversaires soient a zero. La cumuler par
 * adversaire immobilise monterait a 2500 points a six joueurs et deciderait la partie sur
 * une seule manche.
 */
function isShutout(state: RoundState, winner: PlayerState): boolean {
  const opponents = state.order
    .map((id) => state.players[id])
    .filter(
      (player): player is PlayerState =>
        player !== undefined && player.teamId !== winner.teamId,
    );
  return (
    opponents.length > 0 &&
    opponents.every((opponent) => distanceTotal(opponent) === 0)
  );
}

export function scoreRound(
  state: RoundState,
  table: ScoringTable = DEFAULT_SCORING_TABLE,
): RoundScore {
  const finished = state.phase.kind === 'roundOver';
  const winner = state.phase.kind === 'roundOver' ? state.phase.winner : null;
  const reason = state.phase.kind === 'roundOver' ? state.phase.reason : null;
  // La pioche ne se recharge jamais : vide en fin de manche, elle l'etait deja au moment
  // ou le vainqueur a pose sa derniere borne.
  const drawPileEmpty = state.drawPile.length === 0;

  const players: Record<PlayerId, PlayerScore> = {};
  const teams: Record<TeamId, number> = {};

  for (const id of state.order) {
    const player = state.players[id];
    if (player === undefined) {
      continue;
    }

    const lines: ScoreLine[] = [];
    const distance = distanceTotal(player);
    lines.push({
      kind: 'distance',
      count: distance,
      points: distance * table.perKilometre,
    });

    if (winner === id) {
      lines.push({
        kind: 'roundCompleted',
        count: 1,
        points: table.roundCompleted,
      });
    }

    const posed = player.safeties.length;
    if (posed > 0) {
      lines.push({
        kind: 'safeties',
        count: posed,
        points: posed * table.safety,
      });
    }
    if (posed === SAFETIES.length) {
      lines.push({ kind: 'allSafeties', count: 1, points: table.allSafeties });
    }

    const coupFourres = player.coupFourres.length;
    if (coupFourres > 0) {
      // Un coup-fourre s'ajoute aux points de la botte, il ne les remplace pas.
      lines.push({
        kind: 'coupFourres',
        count: coupFourres,
        points: coupFourres * table.coupFourre,
      });
    }

    if (winner === id) {
      if (isShutout(state, player)) {
        lines.push({ kind: 'shutout', count: 1, points: table.shutout });
      }
      if (twoHundredsPlayed(player) === 0) {
        lines.push({
          kind: 'noTwoHundreds',
          count: 1,
          points: table.noTwoHundreds,
        });
      }
      if (drawPileEmpty) {
        lines.push({
          kind: 'emptyDrawPileWin',
          count: 1,
          points: table.emptyDrawPileWin,
        });
      }
    }

    const total = lines.reduce((sum, line) => sum + line.points, 0);
    players[id] = { playerId: id, teamId: player.teamId, distance, lines, total };
    teams[player.teamId] = (teams[player.teamId] ?? 0) + total;
  }

  return { finished, winner, reason, players, teams };
}

/* ------------------------------------------------------------------ */
/* Cumul sur la partie                                                 */
/* ------------------------------------------------------------------ */

export type GameTotals = Readonly<Record<TeamId, number>>;

export function addRoundScore(
  totals: GameTotals,
  round: RoundScore,
): GameTotals {
  const next: Record<TeamId, number> = { ...totals };
  for (const [teamId, points] of Object.entries(round.teams)) {
    next[teamId] = (next[teamId] ?? 0) + points;
  }
  return next;
}

export interface GameOutcome {
  readonly finished: boolean;
  readonly winner: TeamId | null;
  readonly best: number;
}

/**
 * La partie s'arrete des qu'une equipe atteint le total cible.
 *
 * En cas d'egalite parfaite au sommet, personne ne gagne et on enchaine une manche : c'est
 * la seule facon de departager sans inventer un critere secondaire.
 */
export function gameOutcome(
  totals: GameTotals,
  target: number = GAME_TARGET,
): GameOutcome {
  const entries = Object.entries(totals);
  const best = entries.reduce((max, [, points]) => Math.max(max, points), 0);
  if (entries.length === 0 || best < target) {
    return { finished: false, winner: null, best };
  }
  const leaders = entries.filter(([, points]) => points === best);
  const leader = leaders[0];
  return leaders.length === 1 && leader !== undefined
    ? { finished: true, winner: leader[0], best }
    : { finished: false, winner: null, best };
}
