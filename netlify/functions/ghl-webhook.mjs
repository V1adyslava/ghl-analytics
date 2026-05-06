// Принимает события от GHL Workflows и пишет в Google Sheets
const SHEET_ID  = '1DBVihh_-24Yjc6QDb1MIXcMLmFZWj6bKejB_Pxeo6Is';

async function getGoogleToken() {
  const key = Netlify.env.get('GOOGLE_SERVICE_KEY');
  if (!key) throw new Error('GOOGLE_SERVICE_KEY not set');
  const sa = JSON.parse(key);

  const now = Math.floor(Date.now() / 1000);
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));

  // Sign JWT using Web Crypto API
  const pemKey = sa.private_key
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replace(/\s/g, '');
  const binaryKey = Uint8Array.from(atob(pemKey), c => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8', binaryKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false, ['sign']
  );
  const data = new TextEncoder().encode(`${header}.${payload}`);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, data);
  const jwt = `${header}.${payload}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const json = await res.json();
  return json.access_token;
}

async function appendRow(token, row) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/raw_data:append?valueInputOption=USER_ENTERED`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ values: [row] }),
  });
  return res.json();
}

export default async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  // Определяем тип события
  const evt = body.type || body.event_type || 'lead_created';

  const row = [
    new Date().toISOString(),                          // timestamp
    body.contact?.id || body.contactId || '',          // contact_id
    evt,                                               // event_type
    body.contact?.firstName || body.firstName || '',   // first_name
    body.contact?.lastName  || body.lastName  || '',   // last_name
    body.contact?.email     || body.email     || '',   // email
    body.contact?.phone     || body.phone     || '',   // phone
    body.contact?.source    || body.utmSource || body.utm_source  || '', // utm_source
    body.utmMedium   || body.utm_medium   || '',       // utm_medium
    body.utmCampaign || body.utm_campaign || '',       // utm_campaign
    body.utmKeyword  || body.utm_keyword  || body.keyword || '', // utm_keyword
    body.utmContent  || body.utm_content  || '',       // utm_content
    body.opportunity?.pipelineStage || body.pipelineStage || body.stage || '', // pipeline_stage
    body.prevStage   || '',                            // stage_prev
    body.opportunity?.monetaryValue || body.monetaryValue || 0, // opportunity_value
    body.paymentAmount || body.amount || 0,            // payment_amount
    body.paymentStatus || (evt === 'payment_received' ? 'paid' : 'new'), // payment_status
    body.contact?.city    || body.city    || '',       // city
    body.contact?.country || body.country || '',       // country
    body.assignedUser || body.contact?.assignedTo || '', // assigned_user
    body.contact?.score  || 0,                        // lead_score
    (body.contact?.tags || []).join(','),              // tags
  ];

  try {
    const token = await getGoogleToken();
    const result = await appendRow(token, row);
    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('Webhook error:', e);
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const config = {
  path: '/api/webhook',
};
