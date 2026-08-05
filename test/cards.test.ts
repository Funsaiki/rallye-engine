import { describe, expect, it } from 'vitest';

import {
  DECK_SIZE,
  DISTANCE_COUNTS,
  DISTANCE_VALUES,
  HAZARDS,
  HAZARDS_COVERED_BY_SAFETY,
  HAZARD_COUNTS,
  REMEDIES,
  REMEDY_COUNTS,
  REMEDY_FOR_HAZARD,
  SAFETIES,
  SAFETY_COUNTS,
  SAFETY_FOR_HAZARD,
  buildDeck,
} from '../src/cards.js';
import type { Card, DistanceValue, Hazard, Remedy, Safety } from '../src/types.js';

const deck = buildDeck();

function countBy(predicate: (card: Card) => boolean): number {
  return deck.filter((instance) => predicate(instance.card)).length;
}

function countDistance(value: DistanceValue): number {
  return countBy((card) => card.kind === 'distance' && card.value === value);
}

function countHazard(hazard: Hazard): number {
  return countBy((card) => card.kind === 'hazard' && card.hazard === hazard);
}

function countRemedy(remedy: Remedy): number {
  return countBy((card) => card.kind === 'remedy' && card.remedy === remedy);
}

function countSafety(safety: Safety): number {
  return countBy((card) => card.kind === 'safety' && card.safety === safety);
}

describe('composition du paquet', () => {
  it('compte 106 cartes au total', () => {
    expect(deck).toHaveLength(DECK_SIZE);
    expect(deck).toHaveLength(106);
  });

  it('se repartit en 46 bornes, 18 attaques, 38 parades et 4 bottes', () => {
    expect(countBy((card) => card.kind === 'distance')).toBe(46);
    expect(countBy((card) => card.kind === 'hazard')).toBe(18);
    expect(countBy((card) => card.kind === 'remedy')).toBe(38);
    expect(countBy((card) => card.kind === 'safety')).toBe(4);
  });

  it('a le bon nombre de bornes de chaque valeur', () => {
    expect(countDistance(25)).toBe(10);
    expect(countDistance(50)).toBe(10);
    expect(countDistance(75)).toBe(10);
    expect(countDistance(100)).toBe(12);
    expect(countDistance(200)).toBe(4);
  });

  it('a le bon nombre d attaques de chaque type', () => {
    expect(countHazard('stop')).toBe(5);
    expect(countHazard('speedLimit')).toBe(4);
    expect(countHazard('outOfGas')).toBe(3);
    expect(countHazard('flatTire')).toBe(3);
    expect(countHazard('accident')).toBe(3);
  });

  it('a le bon nombre de parades de chaque type', () => {
    expect(countRemedy('roll')).toBe(14);
    expect(countRemedy('endOfLimit')).toBe(6);
    expect(countRemedy('gas')).toBe(6);
    expect(countRemedy('spareTire')).toBe(6);
    expect(countRemedy('repairs')).toBe(6);
  });

  it('contient exactement une botte de chaque type', () => {
    for (const safety of SAFETIES) {
      expect(countSafety(safety)).toBe(1);
    }
  });

  it('vaut la somme de ses tables de composition', () => {
    const sum = (values: readonly number[]): number =>
      values.reduce((total, n) => total + n, 0);

    const distances = sum(DISTANCE_VALUES.map((v) => DISTANCE_COUNTS[v]));
    const hazards = sum(HAZARDS.map((h) => HAZARD_COUNTS[h]));
    const remedies = sum(REMEDIES.map((r) => REMEDY_COUNTS[r]));
    const safeties = sum(SAFETIES.map((s) => SAFETY_COUNTS[s]));

    expect(distances).toBe(46);
    expect(hazards).toBe(18);
    expect(remedies).toBe(38);
    expect(safeties).toBe(4);
    expect(distances + hazards + remedies + safeties).toBe(DECK_SIZE);
  });
});

describe('identite des cartes', () => {
  it('donne un identifiant unique a chaque carte', () => {
    const ids = new Set(deck.map((instance) => instance.id));
    expect(ids.size).toBe(deck.length);
  });

  it('produit deux paquets identiques a deux appels', () => {
    // Le melange est seede : un ordre de construction instable casserait le rejeu.
    expect(buildDeck()).toEqual(buildDeck());
  });

  it('retourne un tableau neuf a chaque appel', () => {
    const first = buildDeck();
    first.pop();
    expect(buildDeck()).toHaveLength(DECK_SIZE);
  });
});

describe('relations attaque / parade / botte', () => {
  it('associe une parade et une botte a chaque attaque', () => {
    for (const hazard of HAZARDS) {
      expect(REMEDIES).toContain(REMEDY_FOR_HAZARD[hazard]);
      expect(SAFETIES).toContain(SAFETY_FOR_HAZARD[hazard]);
    }
  });

  it('associe une attaque distincte a chaque parade', () => {
    const paired = HAZARDS.map((hazard) => REMEDY_FOR_HAZARD[hazard]);
    expect(new Set(paired).size).toBe(HAZARDS.length);
  });

  it('fait couvrir le feu rouge et la limite de vitesse par le vehicule prioritaire', () => {
    // Seule botte a couvrir deux attaques, sur deux piles differentes.
    expect(SAFETY_FOR_HAZARD.stop).toBe('rightOfWay');
    expect(SAFETY_FOR_HAZARD.speedLimit).toBe('rightOfWay');
    expect(HAZARDS_COVERED_BY_SAFETY.rightOfWay).toEqual(['stop', 'speedLimit']);
  });

  it('garde les deux tables de bottes coherentes entre elles', () => {
    for (const safety of SAFETIES) {
      for (const hazard of HAZARDS_COVERED_BY_SAFETY[safety]) {
        expect(SAFETY_FOR_HAZARD[hazard]).toBe(safety);
      }
    }
    for (const hazard of HAZARDS) {
      expect(HAZARDS_COVERED_BY_SAFETY[SAFETY_FOR_HAZARD[hazard]]).toContain(
        hazard,
      );
    }
  });
});
