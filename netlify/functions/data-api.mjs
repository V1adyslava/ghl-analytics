// Читает raw_data из Sheets и возвращает агрегированные данные для дашборда
const SHEET_ID  = '1DBVihh_-24Yjc6QDb1MIXcMLmFZWj6bKejB_Pxeo6Is';
const API_KEY   = 'AIzaSyCLriaFWOJR6VVZ_Na3XVNxDEkiPXsbmkw';

export default async (req) => {
  const url = new URL(req.url);
  const days = parseInt(url.searchParams.get('days') || '30');

  try {
    const sheetUrl = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/raw_data?key=${API_KEY}`;
    const res = await fetch(sheetUrl);
    const json = await res.json();

    const [headers, ...rows] = json.values || [];
    if (!headers) return Response.json({ ok: false, error: 'No data' });

    const data = rows.map(r => {
      const obj = {};
      headers.forEach((h, i) => obj[h.trim()] = (r[i] || '').trim());
      return obj;
    });

    // Фильтр по периоду
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const filtered = data.filter(r => {
      const d = new Date(r.timestamp);
      return !isNaN(d) && d >= cutoff;
    });

    // Агрегация по дням
    const byDay = {};
    filtered.forEach(r => {
      const d = r.timestamp?.substring(0, 10);
      if (!d) return;
      if (!byDay[d]) byDay[d] = { date: d, leads:0, clicks:0, submits:0, pays:0, revenue:0 };
      const evt = r.event_type;
      if (evt === 'lead_created')       byDay[d].leads++;
      if (evt === 'appointment_booked') byDay[d].clicks++;
      if (evt === 'appointment_showed' || (evt === 'stage_changed' && r.pipeline_stage === 'Qualified')) byDay[d].submits++;
      if (evt === 'payment_received') { byDay[d].pays++; byDay[d].revenue += Number(r.payment_amount || 0); }
    });

    // Агрегация по каналам
    const byCh = {};
    filtered.forEach(r => {
      const ch = (r.utm_source || 'direct').toLowerCase();
      if (!byCh[ch]) byCh[ch] = { name: r.utm_source || 'Direct', leads:0, submits:0, pays:0, revenue:0 };
      const evt = r.event_type;
      if (evt === 'lead_created') byCh[ch].leads++;
      if (evt === 'stage_changed' && r.pipeline_stage === 'Qualified') byCh[ch].submits++;
      if (evt === 'payment_received') { byCh[ch].pays++; byCh[ch].revenue += Number(r.payment_amount || 0); }
    });

    // Воронка
    const contacts = {};
    filtered.forEach(r => {
      const id = r.contact_id;
      if (!id) return;
      if (!contacts[id]) contacts[id] = { stages: new Set(), paid: false, revenue: 0 };
      contacts[id].stages.add(r.event_type);
      if (r.event_type === 'payment_received') {
        contacts[id].paid = true;
        contacts[id].revenue += Number(r.payment_amount || 0);
      }
    });

    const totalLeads    = Object.values(contacts).length;
    const totalPays     = Object.values(contacts).filter(c => c.paid).length;
    const totalRevenue  = Object.values(contacts).reduce((s, c) => s + c.revenue, 0);
    const totalSubmits  = filtered.filter(r => r.event_type === 'appointment_showed' || (r.event_type === 'stage_changed' && r.pipeline_stage === 'Qualified')).length;

    return Response.json({
      ok: true,
      meta: { totalLeads, totalPays, totalRevenue, totalSubmits, period: days },
      days: Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)),
      channels: Object.values(byCh).sort((a, b) => b.revenue - a.revenue),
    }, {
      headers: { 'Cache-Control': 'public, max-age=60' }, // кэш 1 мин
    });

  } catch (e) {
    return Response.json({ ok: false, error: e.message }, { status: 500 });
  }
};

export const config = {
  path: '/api/data',
};
