import { parse, serialize, type Card } from '../data/card';

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
export const ROOT_NAME = 'MesCartes';

/** Le jeton a expiré : l'utilisateur doit se reconnecter. */
export class ExpiredError extends Error {
  constructor() {
    super('Connexion à Google expirée');
  }
}

type Kind = 'root' | 'card' | 'json' | 'png';
interface File { id: string; name: string; appProperties?: { wcards?: Kind; cardId?: string } }
export interface Pulled { cards: Card[]; unreadable: string[] }

/**
 * Accès à Drive avec le droit drive.file : seuls les fichiers créés par
 * l'application sont visibles. Ils sont retrouvés par leurs appProperties, si
 * bien que renommer ou déplacer un dossier dans Drive ne casse rien.
 */
export class Drive {
  constructor(private token: () => string | undefined, private http: typeof fetch = (...a) => fetch(...a)) {}

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const token = this.token();
    if (!token) throw new ExpiredError();
    const res = await this.http(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new ExpiredError();
    if (!res.ok) throw new Error(`Drive a répondu ${res.status}`);
    return res;
  }

  private async find(cond: string): Promise<File[]> {
    const out: File[] = [];
    let pageToken: string | undefined;
    do {
      const q = new URLSearchParams({
        q: `${cond} and trashed = false`, orderBy: 'createdTime', pageSize: '1000',
        fields: 'nextPageToken,files(id,name,appProperties)', ...(pageToken && { pageToken }),
      });
      const page = (await (await this.call(`${API}?${q}`)).json()) as { files: File[]; nextPageToken?: string };
      out.push(...page.files);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return out;
  }

  private async folder(name: string, appProperties: File['appProperties'], parent?: string): Promise<File> {
    const body = JSON.stringify({ name, mimeType: FOLDER, appProperties, ...(parent && { parents: [parent] }) });
    return (await this.call(`${API}?fields=id,name`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).json() as Promise<File>;
  }

  private async upload(old: File | undefined, name: string, appProperties: File['appProperties'], parent: string, data: Blob): Promise<void> {
    const meta = old ? { name } : { name, appProperties, parents: [parent] };
    const b = `wcards-${crypto.randomUUID()}`;
    const body = new Blob([
      `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
      `--${b}\r\nContent-Type: ${data.type}\r\n\r\n`, data, `\r\n--${b}--\r\n`,
    ]);
    await this.call(`${old ? `${UPLOAD}/${old.id}` : UPLOAD}?uploadType=multipart&fields=id`, {
      method: old ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${b}` }, body,
    });
  }

  private root?: Promise<string>;
  private rootId(): Promise<string> {
    this.root ??= (async () => {
      const [found] = await this.find(`appProperties has { key='wcards' and value='root' }`);
      return (found ?? (await this.folder(ROOT_NAME, { wcards: 'root' }))).id;
    })().catch((e) => {
      this.root = undefined;
      throw e;
    });
    return this.root;
  }

  async pull(): Promise<Pulled> {
    const files = await this.find(`appProperties has { key='wcards' and value='json' }`);
    const cards = new Map<string, Card>();
    const unreadable: string[] = [];
    const queue = [...files];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const text = await (await this.call(`${API}/${f.id}?alt=media`)).text();
        try {
          const card = parse(text);
          if (card.id !== f.appProperties?.cardId) throw new Error('identifiant modifié');
          const seen = cards.get(card.id);
          if (!seen || card.updatedAt > seen.updatedAt) cards.set(card.id, card);
        } catch {
          unreadable.push(f.appProperties?.cardId ?? f.id);
        }
      }
    }));
    return { cards: [...cards.values()], unreadable };
  }

  /** Rejouable : retrouve ce qui existe déjà au lieu de créer des doublons. */
  async save(card: Card, png: Blob | undefined): Promise<void> {
    const files = await this.ofCard(card.id);
    const get = (k: Kind) => files.find((f) => f.appProperties?.wcards === k);
    const props = (wcards: Kind) => ({ wcards, cardId: card.id });
    let dir = get('card');
    if (!dir) dir = await this.folder(card.name, props('card'), await this.rootId());
    else if (dir.name !== card.name) {
      await this.call(`${API}/${dir.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: card.name }) });
    }
    if (png) await this.upload(get('png'), 'code.png', props('png'), dir.id, png);
    // En dernier : sa présence signifie que la carte est complète.
    await this.upload(get('json'), 'carte.json', props('json'), dir.id, new Blob([serialize(card)], { type: 'application/json' }));
  }

  /** Met la carte à la corbeille de Drive, d'où elle reste récupérable. */
  async trash(cardId: string): Promise<void> {
    // Le json d'abord : c'est lui qui fait exister la carte.
    const order: Kind[] = ['json', 'png', 'card'];
    const files = await this.ofCard(cardId);
    files.sort((a, b) => order.indexOf(a.appProperties!.wcards!) - order.indexOf(b.appProperties!.wcards!));
    const dir = files.find((f) => f.appProperties?.wcards === 'card');
    // Le dossier entraîne son contenu : un seul élément à restaurer.
    for (const f of dir ? [dir] : files) {
      await this.call(`${API}/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
    }
  }

  private ofCard(id: string): Promise<File[]> {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Identifiant de carte invalide');
    return this.find(`appProperties has { key='cardId' and value='${id}' }`);
  }
}
