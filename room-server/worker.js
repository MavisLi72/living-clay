const MAX_ROOM = 10;
const MAX_BYTES = 220_000;
const COLORS = new Set([
  'Clay',
  'Bread',
  'Sponge',
  'Glass',
  'Wood',
  'Water',
  'Cloud',
  'Jelly',
]);
const PAGES_ORIGIN = 'https://mavisli72.github.io';

function allowedOrigin(request) {
  const origin = request.headers.get('Origin');
  const local = ['localhost', '127.0.0.1'].includes(
    new URL(request.url).hostname,
  );
  return (
    origin === PAGES_ORIGIN ||
    (local && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || ''))
  );
}

function reply(value, status = 200) {
  return Response.json(value, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function point(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => Number.isFinite(n) && n >= 0 && n <= 256)
  );
}

function pair(value) {
  return Array.isArray(value) && value.length === 2 && value.every(point);
}

function bodyIsPNG(body) {
  if (
    typeof body !== 'string' ||
    !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(body)
  )
    return false;
  try {
    const header = atob(body.slice(22, 54));
    return (
      header.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR') &&
      header.slice(16, 24) === '\x00\x00\x01\x00\x00\x00\x01\x00'
    );
  } catch {
    return false;
  }
}

async function boundedJson(request) {
  if (
    !request.body ||
    Number(request.headers.get('Content-Length')) > MAX_BYTES
  )
    return null;
  let length = 0;
  let text = '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}

function validate(input) {
  if (
    !input ||
    typeof input.id !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(input.id) ||
    typeof input.name !== 'string' ||
    !COLORS.has(input.material) ||
    !bodyIsPNG(input.body)
  )
    return null;
  const name = input.name.trim().normalize('NFC');
  if (!name || Array.from(name).length > 24 || /[\p{C}]/u.test(name))
    return null;
  const { rig } = input;
  if (
    !rig ||
    !point(rig.face) ||
    !pair(rig.arms) ||
    !pair(rig.legs) ||
    ![rig.faceScale, rig.unit].every(
      (n) => Number.isFinite(n) && n >= 0.2 && n <= 1.2,
    )
  )
    return null;
  return {
    id: input.id,
    name,
    material: input.material,
    body: input.body,
    rig: {
      face: rig.face,
      arms: rig.arms,
      legs: rig.legs,
      faceScale: rig.faceScale,
      unit: rig.unit,
    },
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/room') return reply({ error: 'Not found.' }, 404);
    if (!['GET', 'POST', 'OPTIONS'].includes(request.method))
      return reply({ error: 'Method not allowed.' }, 405);
    const origin = request.headers.get('Origin');
    if ((origin || request.method !== 'GET') && !allowedOrigin(request))
      return reply({ error: 'Origin not allowed.' }, 403);
    const headers = {
      'Access-Control-Allow-Origin': origin || PAGES_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers });
    const response = await env.ROOM.getByName('public').fetch(request);
    const output = new Response(response.body, response);
    for (const [key, value] of Object.entries(headers))
      output.headers.set(key, value);
    return output;
  },
};

export class LivingRoom {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS residents (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, clay TEXT NOT NULL)',
    );
    this.lastPost = new Map();
  }

  async fetch(request) {
    if (request.method === 'GET') {
      const { seq, count } = this.sql
        .exec('SELECT COALESCE(MAX(seq), 0) AS seq, COUNT(*) AS count FROM residents')
        .one();
      const params = new URL(request.url).searchParams;
      const totalRooms = Math.max(1, Math.ceil(count / MAX_ROOM));
      const requestedRoom = Math.trunc(Number(params.get('room'))) || 1;
      const room = Math.max(1, Math.min(totalRooms, requestedRoom));
      const version = String(seq);
      if (params.get('after') === version)
        return reply({ version, room, totalRooms, unchanged: true });
      const residents = this.sql
        .exec('SELECT clay FROM residents ORDER BY seq LIMIT ? OFFSET ?', MAX_ROOM, (room - 1) * MAX_ROOM)
        .toArray()
        .map((row) => JSON.parse(row.clay));
      return reply({ version, room, totalRooms, residents });
    }
    if (!request.headers.get('Content-Type')?.startsWith('application/json'))
      return reply({ error: 'JSON required.' }, 415);
    const clay = validate(await boundedJson(request));
    if (!clay) return reply({ error: 'Invalid clay.' }, 400);

    const existing = this.sql.exec('SELECT seq FROM residents WHERE id = ?', clay.id).toArray()[0];
    if (existing) {
      const { count } = this.sql.exec(
        'SELECT COUNT(*) AS count FROM residents WHERE seq <= ?', existing.seq,
      ).one();
      return reply({ id: clay.id, room: Math.ceil(count / MAX_ROOM) });
    }
    const source = request.headers.get('CF-Connecting-IP');
    const now = Date.now();
    for (const [address, timestamp] of this.lastPost) {
      if (now - timestamp > 7000) this.lastPost.delete(address);
    }
    if (source && this.lastPost.has(source))
      return reply({ error: 'Slow down and try again.' }, 429);
    if (source) this.lastPost.set(source, now);
    const room = this.ctx.storage.transactionSync(() => {
      this.sql.exec(
        'INSERT INTO residents (id, clay) VALUES (?, ?)',
        clay.id,
        JSON.stringify(clay),
      );
      const { count } = this.sql.exec('SELECT COUNT(*) AS count FROM residents').one();
      return Math.ceil(count / MAX_ROOM);
    });
    return reply({ id: clay.id, room }, 201);
  }
}
