import type { Card } from './card';
import type { Entry } from './store';

export interface Plan {
  save: Card[];
  remove: string[];
  /** État local une fois les envois réussis. */
  result: Card[];
  /** Drive vide alors que des cartes y étaient : sans doute un autre compte. */
  suspicious: boolean;
}

/**
 * Compare le téléphone et Drive. La date la plus récente l'emporte : les
 * modifications simultanées sont hors périmètre (SPEC §6).
 */
export function plan(local: Entry[], remote: Card[]): Plan {
  const far = new Map(remote.map((c) => [c.id, c]));
  const out: Plan = {
    save: [], remove: [], result: [],
    suspicious: remote.length === 0 && local.some((e) => !e.pending),
  };
  for (const { card, pending } of local) {
    const other = far.get(card.id);
    far.delete(card.id);
    if (pending === 'delete') {
      if (other) out.remove.push(card.id);
    } else if (pending === 'save' && (!other || card.updatedAt >= other.updatedAt)) {
      out.save.push(card);
      out.result.push(card);
    } else if (other) {
      out.result.push(other);
    } else if (out.suspicious) {
      out.result.push(card); // ne pas vider le téléphone
    }
    // Sinon : déjà sauvegardée puis supprimée de Drive, donc retirée ici.
  }
  out.result.push(...far.values());
  return out;
}
