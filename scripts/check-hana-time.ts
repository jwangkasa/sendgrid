import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { query } from '../lib/db';

async function main() {
  const r = await query('SELECT CURRENT_TIMESTAMP AS TS FROM DUMMY');
  console.log('HANA CURRENT_TIMESTAMP:', JSON.stringify(r.rows[0]));
  const now = new Date();
  console.log('Node now (ISO):', now.toISOString());
  console.log('Node now (local):', now.toString());
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
