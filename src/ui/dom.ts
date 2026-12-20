export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

const diag = new Map<string, string>();

/** Ajoute une ligne au diagnostic. Il est fait pour être partagé : ni nom ni contenu de carte. */
export function note(key: string, value: string) {
  diag.set(key, value);
  $('diag').replaceChildren(...[...diag].flatMap(([k, v]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    return [dt, dd];
  }));
}
export const diagnostic = () => [...diag].map(([k, v]) => `${k} : ${v}`).join('\n');
