// Imitation minimale de l'API Drive v3, limitée à ce que l'application utilise.
export class FakeDrive {
  files = new Map();
  calls = [];
  expired = false;
  #n = 0;

  #trashed(f) {
    return f.trashed || (f.parents ?? []).some((p) => this.files.has(p) && this.#trashed(this.files.get(p)));
  }

  async handle(method, url, headers, body) {
    const u = new URL(url);
    this.calls.push(`${method} ${u.pathname}`);
    const reply = (status, data) => ({ status, body: typeof data === 'string' ? data : JSON.stringify(data) });
    if (this.expired || headers.authorization !== 'Bearer jeton-test') return reply(401, {});
    const id = /\/files\/([^/]+)$/.exec(u.pathname)?.[1];
    if (id && !this.files.has(id)) return reply(404, {});
    if (method === 'GET' && id) return reply(200, this.files.get(id).content);
    if (method === 'GET') {
      const q = u.searchParams.get('q');
      const m = /^appProperties has \{ key='(\w+)' and value='([^']+)' \} and trashed = false$/.exec(q);
      if (!m) return reply(400, { q });
      const hits = [...this.files.values()].filter((f) => f.appProperties?.[m[1]] === m[2] && !this.#trashed(f));
      // Pages de 2 éléments, pour éprouver la pagination.
      const from = Number(u.searchParams.get('pageToken') ?? 0);
      return reply(200, { files: hits.slice(from, from + 2), ...(from + 2 < hits.length && { nextPageToken: String(from + 2) }) });
    }
    let meta, content;
    if (u.pathname.startsWith('/upload/')) {
      const b = /boundary=(.+)$/.exec(headers['content-type'])[1];
      const parts = body.toString('latin1').split(`--${b}`);
      if (parts.length !== 4 || parts[3] !== '--\r\n') return reply(400, {});
      const data = parts.slice(1, 3).map((p) => Buffer.from(p.slice(p.indexOf('\r\n\r\n') + 4, -2), 'latin1'));
      meta = JSON.parse(data[0].toString('utf8'));
      content = /image\/png/.test(parts[2]) ? data[1] : data[1].toString('utf8');
    } else meta = JSON.parse(body.toString('utf8'));
    const f = id ? this.files.get(id) : { id: `f${++this.#n}` };
    Object.assign(f, meta, content !== undefined && { content });
    this.files.set(f.id, f);
    return reply(200, { id: f.id, name: f.name });
  }

  named(name) {
    return [...this.files.values()].filter((f) => f.name === name && !this.#trashed(f));
  }
}
