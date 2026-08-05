/**
 * Generateur pseudo-aleatoire seede et melange Fisher-Yates.
 *
 * L'etat tient dans un entier 32 bits non signe, donc il se serialise en JSON sans
 * precaution : c'est ce qui permet a une Durable Object hibernee de reprendre la partie
 * exactement la ou elle en etait, et a un test de rejouer une manche a l'identique.
 *
 * Algorithme : mulberry32. Sa qualite statistique est tres au-dessus de ce qu'exige un
 * melange de 106 cartes, et il tient en quatre lignes sans dependance.
 */

export interface RngResult<T> {
  readonly value: T;
  readonly state: number;
}

const UINT32 = 0x1_0000_0000;

/** Reel dans [0, 1). La borne haute est exclue, ce dont depend `nextInt`. */
export function nextFloat(state: number): RngResult<number> {
  const next = (state + 0x6d2b_79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / UINT32, state: next };
}

/** Entier dans [0, boundExclusive). Retourne 0 si la borne est nulle ou negative. */
export function nextInt(
  state: number,
  boundExclusive: number,
): RngResult<number> {
  if (boundExclusive <= 0) {
    return { value: 0, state };
  }
  const draw = nextFloat(state);
  return { value: Math.floor(draw.value * boundExclusive), state: draw.state };
}

/** Melange Fisher-Yates. L'entree n'est pas modifiee. */
export function shuffle<T>(
  items: readonly T[],
  state: number,
): RngResult<T[]> {
  const result = items.slice();
  let cursor = state;
  for (let i = result.length - 1; i > 0; i -= 1) {
    const draw = nextInt(cursor, i + 1);
    cursor = draw.state;
    swapInPlace(result, i, draw.value);
  }
  return { value: result, state: cursor };
}

/**
 * Les deux indices sont bornes par la longueur du tableau, par construction de la boucle
 * et de `nextInt`. Le lancer signale donc un bug du moteur et non une action illegale : il
 * n'a pas a remonter comme violation de regle.
 */
function swapInPlace<T>(items: T[], i: number, j: number): void {
  const a = items[i];
  const b = items[j];
  if (a === undefined || b === undefined) {
    throw new RangeError(`echange hors bornes : ${i} <-> ${j}`);
  }
  items[i] = b;
  items[j] = a;
}
