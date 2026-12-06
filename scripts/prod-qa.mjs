// Прод-QA: три временных аккаунта проходят жеребьёвку, доставку, складчину и уведомления, затем удаляются (DELETE /me).
// Запуск: node scripts/prod-qa.mjs [https://secret-santa-kz.vercel.app]
const B = (process.argv[2] ?? 'https://secret-santa-kz.vercel.app').replace(/\/$/, '') + '/api';
class C {
  cookie = '';
  async req(m, p, b) {
    const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) });
    const sc = r.headers.getSetCookie?.() ?? [];
    if (sc.length) this.cookie = sc.map((s) => s.split(';')[0]).join('; ');
    const t = await r.text();
    let j = null; try { j = JSON.parse(t); } catch {}
    return { s: r.status, j, t };
  }
  get = (p) => this.req('GET', p); post = (p, b = {}) => this.req('POST', p, b); put = (p, b) => this.req('PUT', p, b); del = (p) => this.req('DELETE', p);
}
const ok = (cond, msg) => { console.log((cond ? 'OK   ' : 'FAIL ') + msg); if (!cond) process.exitCode = 1; };
const names = ['QA Ночной А', 'QA Ночной Б', 'QA Ночной В'];
const cs = names.map(() => new C());
const ids = [];
let gid;
try {
  for (let i = 0; i < 3; i++) { const r = await cs[i].post('/auth/mock-register', { name: names[i], avatar: 'elf' }); ids.push(r.j?.id ?? r.j?.user?.id); ok(r.s === 200, `register ${i} ${r.s}`); }
  const d = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const g = await cs[0].post('/groups', { name: 'QA ночная проверка', budget: 5000, currency: 'KZT', drawAt: new Date(Date.now() + 864e5).toISOString(), exchangeDate: d, tz: 'Asia/Almaty', autoDraw: false });
  ok(g.s === 201, `create group ${g.s} ${g.s !== 201 ? g.t : ''}`); gid = g.j.group.id;
  for (const c of cs.slice(1)) ok((await c.post(`/invites/${g.j.group.inviteCode}/join`)).s === 200, 'join');
  // До раскрытия Санта не видит имени получателя (ADR-44) — узнаём пару по метке в вишлисте
  for (let i = 1; i < 3; i++) await cs[i].post(`/groups/${gid}/wishlist/items`, { title: `маркер пары ${i}` });
  const dr = await cs[0].post(`/groups/${gid}/draw`); ok(dr.s === 200, `draw ${dr.s} ${dr.s !== 200 ? dr.t : ''}`);
  const rec = []; for (const c of cs) rec.push((await c.get(`/groups/${gid}/recipient`)).j);
  const mark = rec[0]?.wishlist?.items?.map((i) => i.title).find((t) => t.startsWith('маркер пары '));
  const S = 0, R = mark ? Number(mark.slice(-1)) : -1, X = [0, 1, 2].find((i) => i !== S && i !== R);
  ok(R > 0 && rec[0]?.hidden === true && !JSON.stringify(rec[0]).includes(names[R]) && !JSON.stringify(rec[0]).includes(ids[R]), `S=0 has a hidden recipient (by wishlist mark: ${R})`);
  ok((await cs[R].put(`/groups/${gid}/delivery/me`, { city: 'Астана', point: 'Постамат Kaspi, тест', note: null })).s === 200, 'R saves pickup point');
  const sv = await cs[S].get(`/groups/${gid}/delivery`); ok(sv.j.recipient?.point === 'Постамат Kaspi, тест', 'S sees recipient point');
  const xv = await cs[X].get(`/groups/${gid}/delivery`); ok(!xv.t.includes('Постамат Kaspi, тест'), 'X does not see R point');
  const pool = await cs[S].post(`/groups/${gid}/pools`, { title: 'Плед', target: 20000 }); ok(pool.s === 201, `S opens pool ${pool.s}`);
  const px = await cs[X].get(`/groups/${gid}/pools`); ok(px.j.pools.length === 1 && !px.t.includes(names[S]) && !px.t.includes(ids[S]), 'X sees pool without leader');
  ok((await cs[R].get(`/groups/${gid}/pools`)).j.pools.length === 0, 'R does not see pool');
  ok((await cs[X].post(`/groups/${gid}/pools/${px.j.pools[0].id}/pledge`, { amount: 5000 })).s === 200, 'X pledges');
  ok((await cs[S].post(`/groups/${gid}/delivery/parcel`, { place: 'Астана, Постамат Kaspi, тест', code: '777111', note: `от ${names[S]}` })).s === 200, 'S sends parcel');
  const inc = await cs[R].get(`/groups/${gid}/delivery`); ok(inc.j.incoming?.code === '777111' && !inc.t.includes(names[S]) && !inc.t.includes(ids[S]), `R sees parcel anonymously (note: ${inc.j.incoming?.note})`);
  const nR = (await cs[R].get('/notifications')).j.items.map((n) => n.kind); ok(nR.includes('parcel') && !nR.includes('pool'), `R notifications ${nR}`);
  ok((await cs[R].post(`/groups/${gid}/delivery/received`)).s === 200, 'R received');
  // «Угадай Санту»: R называет S; X видит только число гадающих, без чужой догадки
  const gR = await cs[R].put(`/groups/${gid}/guess`, { userId: ids[S] }); ok(gR.s === 200 && gR.j.mine === ids[S], 'R guesses Santa');
  const gX = await cs[X].get(`/groups/${gid}/guess`); ok(gX.j.guessed === 1 && gX.j.mine === null && !gX.t.includes(`"mine":"${ids[S]}"`), 'X sees only guess count');
  const nS = (await cs[S].get('/notifications')).j.items.map((n) => n.kind); ok(nS.includes('parcel_got') && nS.includes('pool'), `S notifications ${nS}`);
  // Вишлист (п. 3 ТЗ): позицию R видит только его Санта
  const wi = await cs[R].post(`/groups/${gid}/wishlist/items`, { title: 'Тёплые носки в полоску', price: 3000 }); ok(wi.s === 201, `R adds wishlist item ${wi.s}`);
  const wS = (await cs[S].get(`/groups/${gid}/recipient`)).j; ok(wS?.wishlist?.items?.some((i) => i.title === 'Тёплые носки в полоску'), 'S sees R wishlist item');
  ok(!(await cs[X].get(`/groups/${gid}/recipient`)).t.includes('Тёплые носки в полоску'), 'X does not see R wishlist');
  // Анонимный чат (п. 6): без автора, имя Санты в тексте скрыто
  const m1 = await cs[S].post(`/groups/${gid}/chat/recipient`, { text: `Привет! Это ${names[S]}, какой размер?` }); ok(m1.s === 201, `S writes to recipient ${m1.s}`);
  const chR = await cs[R].get(`/groups/${gid}/chat/santa?read=1`);
  const msg = chR.j?.messages?.at(-1);
  ok(msg && !msg.mine && msg.text.includes('какой размер') && !chR.t.includes(names[S]) && !chR.t.includes(ids[S]), `R gets anonymous message (${msg?.text})`);
  ok((await cs[R].post(`/groups/${gid}/chat/santa`, { text: '42-й, спасибо!' })).s === 201, 'R answers Santa');
  ok((await cs[S].get(`/groups/${gid}/chat/recipient`)).j?.messages?.some((m) => !m.mine && m.text === '42-й, спасибо!'), 'S gets answer');
  ok((await cs[X].get(`/groups/${gid}/chat/santa`)).j?.messages?.every((m) => !m.text.includes('какой размер')), 'X does not see S→R thread');
  // Раскрытие и благодарность (п. 8)
  ok((await cs[X].get(`/groups/${gid}/reveal`)).s === 409, 'reveal closed before open');
  ok((await cs[X].post(`/groups/${gid}/reveal/open`, { confirmEarly: true })).s === 403, 'non-organizer cannot open reveal');
  ok((await cs[0].post(`/groups/${gid}/reveal/open`, { confirmEarly: true })).s === 204, 'organizer opens reveal early');
  ok((await cs[R].post(`/groups/${gid}/thanks`, { text: 'Спасибо за носки, QA' })).s === 204, 'R sends thanks');
  const rv = (await cs[X].get(`/groups/${gid}/reveal`)).j;
  const pR = rv?.pairs?.find((p) => p.receiver.name === names[R]);
  ok(rv?.pairs?.length === 3 && pR?.giver.name === names[S] && pR?.thanks === 'Спасибо за носки, QA', 'reveal shows full chain and thanks');
} catch (e) { console.log('ERROR', e); process.exitCode = 1; }
finally {
  if (gid) console.log('delete group', (await cs[0].del(`/groups/${gid}`)).s);
  for (const c of cs) console.log('delete me', (await c.del('/me')).s);
}
