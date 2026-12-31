/**
 * app/api/hatchdb/lib/pma.ts
 *
 * phpMyAdmin session helper — cookie-managed HTTP session using native fetch.
 * No external dependencies (no tough-cookie, no jsdom, no cheerio).
 */

export interface PmaSession {
  cookies: Record<string, string>;
  baseUrl: string;
  headers: Record<string, string>;
}

// ─── Token extraction ─────────────────────────────────────────────────────────

function extractToken(html: string): string {
  // JS: token:"abc123"
  const jsMatch = html.match(/token['":\s]+["']?([a-f0-9]{32,})["']?/i);
  if (jsMatch) return jsMatch[1]!;
  // Input hidden: <input name="token" value="abc123">
  const inputMatch = html.match(/name=["']token["'][^>]*value=["']([a-f0-9]{32,})["']/i)
    || html.match(/value=["']([a-f0-9]{32,})["'][^>]*name=["']token["']/i);
  if (inputMatch) return inputMatch[1]!;
  return '';
}

// ─── Cookie management ────────────────────────────────────────────────────────

function parseCookies(setCookieHeaders: string[]): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    if (eqIdx < 0) continue;
    const name  = pair.slice(0, eqIdx).trim();
    const value = pair.slice(eqIdx + 1).trim();
    if (name) cookies[name] = value;
  }
  return cookies;
}

function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
}

// ─── Session creation ─────────────────────────────────────────────────────────

export async function createPmaSession(): Promise<{ session: PmaSession; token: string }> {
  const baseUrl  = (process.env.PMA_URL ?? 'https://pma.hatchevent.com').replace(/\/$/, '');
  const username = process.env.PMA_USERNAME ?? 'admin';
  const password = process.env.PMA_PASSWORD ?? '';

  const userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
  const baseHeaders: Record<string, string> = {
    'User-Agent': userAgent,
    'Referer': `${baseUrl}/index.php`,
  };

  // Step 1: GET /index.php to get initial token + cookies
  const initRes = await fetch(`${baseUrl}/index.php`, {
    headers: baseHeaders,
    redirect: 'follow',
  });
  const initHtml = await initRes.text();
  const initToken = extractToken(initHtml);

  // Collect initial cookies
  const rawSetCookies1 = initRes.headers.getSetCookie?.() ?? [];
  let cookies = parseCookies(rawSetCookies1);

  // Step 2: POST login
  const loginBody = new URLSearchParams({
    pma_username: username,
    pma_password: password,
    server:       '1',
    target:       'index.php',
    token:        initToken,
  });

  // Use redirect:'manual' so we capture auth cookies set on the 302 redirect response
  const loginRes = await fetch(`${baseUrl}/index.php?route=/`, {
    method:   'POST',
    headers:  {
      ...baseHeaders,
      'Content-Type':  'application/x-www-form-urlencoded',
      'Cookie':        cookieHeader(cookies),
    },
    body:     loginBody.toString(),
    redirect: 'manual',
  });

  const rawSetCookies2 = loginRes.headers.getSetCookie?.() ?? [];
  cookies = { ...cookies, ...parseCookies(rawSetCookies2) };

  // Step 3: Follow the redirect manually, then re-GET to get post-login token
  const redirectTarget = loginRes.headers.get('location') ?? `${baseUrl}/index.php`;
  const redirectUrl = redirectTarget.startsWith('http') ? redirectTarget : `${baseUrl}${redirectTarget}`;
  const homeRes = await fetch(redirectUrl, {
    headers: { ...baseHeaders, 'Cookie': cookieHeader(cookies) },
    redirect: 'follow',
  });
  const rawSetCookies3 = homeRes.headers.getSetCookie?.() ?? [];
  cookies = { ...cookies, ...parseCookies(rawSetCookies3) };
  const homeHtml = await homeRes.text();
  const freshToken = extractToken(homeHtml) || initToken;

  const session: PmaSession = { cookies, baseUrl, headers: baseHeaders };
  return { session, token: freshToken };
}

// ─── SQL execution ────────────────────────────────────────────────────────────

export async function runSql(
  session: PmaSession,
  token: string,
  db: string,
  sql: string,
): Promise<string> {
  const body = new URLSearchParams({
    ajax_request: '1',
    sql_query:    sql,
    db:           db,
    token:        token,
  });

  const res = await fetch(`${session.baseUrl}/index.php?route=/import`, {
    method:  'POST',
    headers: {
      ...session.headers,
      'Content-Type':     'application/x-www-form-urlencoded',
      'Cookie':           cookieHeader(session.cookies),
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: body.toString(),
    redirect: 'follow',
  });

  const text = await res.text();
  try {
    const json = JSON.parse(text) as { message?: string; success?: boolean; error?: string };
    if (!json.success && json.error) {
      console.error('[pma] runSql error:', json.error, 'sql:', sql.slice(0, 80));
    }
    if (!json.success && !json.message) {
      console.error('[pma] runSql no message, full response:', text.slice(0, 200));
    }
    return json.message ?? text;
  } catch {
    return text;
  }
}

// ─── HTML table parser ────────────────────────────────────────────────────────

function parseHtmlTable(html: string): { columns: string[]; rows: string[][] } {
  const columns: string[] = [];
  const rows: string[][]  = [];

  // Extract all <th> content — skip Edit/Copy/Delete/checkbox columns
  const SKIP_COLS = new Set(['edit', 'copy', 'delete', '', 'sort']);
  const thRegex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
  let thMatch: RegExpExecArray | null;
  while ((thMatch = thRegex.exec(html)) !== null) {
    const raw = thMatch[1]!.replace(/<[^>]+>/g, '').trim().toLowerCase();
    if (!SKIP_COLS.has(raw) && raw.length > 0) {
      // Store original case
      const orig = thMatch[1]!.replace(/<[^>]+>/g, '').trim();
      columns.push(orig);
    }
  }

  // Extract <td class="data"> rows
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const trContent = trMatch[1]!;
    const tdRegex = /<td[^>]*class=["'][^"']*data[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi;
    const cells: string[] = [];
    let tdMatch: RegExpExecArray | null;
    while ((tdMatch = tdRegex.exec(trContent)) !== null) {
      cells.push(tdMatch[1]!.replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length > 0) rows.push(cells);
  }

  return { columns, rows };
}

// ─── Database listing ─────────────────────────────────────────────────────────

const SYSTEM_DBS = new Set(['information_schema', 'performance_schema', 'mysql', 'sys', 'phpmyadmin']);

export async function listDatabases(session: PmaSession, token: string): Promise<string[]> {
  const html = await runSql(session, token, '', 'SHOW DATABASES');
  const { rows } = parseHtmlTable(html);
  const dbs = rows
    .map((r) => r[0]?.trim() ?? '')
    .filter((d) => d && !SYSTEM_DBS.has(d.toLowerCase()));
  return dbs.length > 0 ? dbs : ['heapi'];
}

// ─── Table listing ────────────────────────────────────────────────────────────

export async function listTables(session: PmaSession, token: string, db: string): Promise<string[]> {
  const html = await runSql(session, token, db, `SHOW TABLES FROM \`${db}\``);
  const { rows } = parseHtmlTable(html);
  return rows.map((r) => r[0]?.trim() ?? '').filter(Boolean);
}

// ─── Column fetching ──────────────────────────────────────────────────────────

export interface ColDef {
  name:     string;
  type:     string;
  nullable: string;
  key:      string;
}

export async function fetchTableColumns(
  session: PmaSession,
  token:   string,
  db:      string,
  table:   string,
): Promise<ColDef[]> {
  const html = await runSql(session, token, db, `SHOW COLUMNS FROM \`${db}\`.\`${table}\``);
  const { rows } = parseHtmlTable(html);

  if (rows.length === 0) return [];

  // SHOW COLUMNS returns: Field, Type, Null, Key, Default, Extra
  return rows.map((r) => ({
    name:     r[0] ?? '',
    type:     r[1] ?? '',
    nullable: r[2] ?? '',
    key:      r[3] ?? '',
  })).filter((c) => c.name);
}

// ─── Full table export (paginated) ───────────────────────────────────────────

const PAGE_SIZE = 500;

export async function fetchAllRows(
  session: PmaSession,
  token:   string,
  db:      string,
  table:   string,
): Promise<{ columns: string[]; rows: string[][] }> {
  let allRows: string[][] = [];
  let columns: string[]   = [];
  let offset = 0;

  while (true) {
    const sql  = `SELECT * FROM \`${table}\` LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
    const html = await runSql(session, token, db, sql);
    const page = parseHtmlTable(html);

    if (columns.length === 0 && page.columns.length > 0) {
      columns = page.columns;
    }

    allRows = allRows.concat(page.rows);

    if (page.rows.length < PAGE_SIZE) break; // last page
    offset += PAGE_SIZE;
  }

  return { columns, rows: allRows };
}

// ─── Row preview ──────────────────────────────────────────────────────────────

export async function fetchTableRows(
  session: PmaSession,
  token:   string,
  db:      string,
  table:   string,
  limit:   number,
): Promise<{ columns: string[]; rows: string[][] }> {
  // Use direct table browse URL — more reliable than SQL import for data display
  const url = `${session.baseUrl}/index.php?route=/sql&db=${encodeURIComponent(db)}&table=${encodeURIComponent(table)}&pos=0&session_max_rows=${limit}&token=${token}`;
  const res = await fetch(url, {
    headers: {
      ...session.headers,
      'Cookie': cookieHeader(session.cookies),
    },
    redirect: 'follow',
  });
  const html = await res.text();
  return parseHtmlTable(html);
}
