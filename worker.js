const fee=.003;
async function market(){
 const r=await fetch('https://api.kraken.com/0/public/OHLC?pair=ETHUSDC&interval=15');
 if(!r.ok) throw Error('Kraken HTTP '+r.status);
 const d=await r.json(); if(d.error?.length) throw Error(d.error.join(','));
 const rows=d.result[Object.keys(d.result).find(k=>k!=='last')].slice(0,-1);
 const p=rows.map(c=>Number(c[4])); if(p.length<50||p.some(x=>!Number.isFinite(x)||x<=0)) throw Error('Datos invalidos');
 const t=Number(rows.at(-1)[0]); if(!Number.isFinite(t)||Date.now()/1000-t>3600||t+900>Date.now()/1000) throw Error('Vela no vigente');
 const ema=n=>p.reduce((a,b)=>a+(b-a)*2/(n+1)); const fast=ema(20),slow=ema(50),price=p.at(-1),momentum=(price/p.at(-13)-1)*100;
 return {t,price,fast,slow,momentum,signal:fast>slow&&momentum>.5?'COMPRA':fast<slow&&momentum<-.5?'VENTA':'ESPERA'};
}
async function init(db){await db.prepare('CREATE TABLE IF NOT EXISTS paper_v4 (t INTEGER PRIMARY KEY, day TEXT NOT NULL, price REAL NOT NULL, signal TEXT NOT NULL, action TEXT NOT NULL, cash REAL NOT NULL, eth REAL NOT NULL, contributed REAL NOT NULL, fees REAL NOT NULL, equity REAL NOT NULL)').run();}
async function tick(env){
 const m=await market(); await init(env.DB);
 // EUR/USDC reference conversion, using Kraken EUR/USD and USDC/USD ticker.
 const r=await fetch('https://api.kraken.com/0/public/Ticker?pair=EURUSD,USDCUSD'); if(!r.ok) throw Error('FX HTTP'); const d=await r.json(); if(d.error?.length) throw Error(d.error.join(','));
 const keys=Object.keys(d.result); const eur=Number(d.result[keys.find(k=>k.includes('EUR'))]?.c[0]),usdc=Number(d.result[keys.find(k=>k.includes('USDC'))]?.c[0]); const fx=eur/usdc; if(!Number.isFinite(fx)||fx<=0) throw Error('FX invalido');
 const day=new Date().toISOString().slice(0,10);
 // Atomic insert derives state from the latest stored candle; duplicate or older candles are ignored.
 await env.DB.prepare(`INSERT OR IGNORE INTO paper_v4 SELECT ?1,?2,?3,?4,action, cash+CASE WHEN action='VENTA' THEN eth*?3*(1-?5) WHEN action='COMPRA' THEN -cash*.50 ELSE 0 END, CASE WHEN action='VENTA' THEN 0 WHEN action='COMPRA' THEN eth+cash*.50*(1-?5)/?3 ELSE eth END, contributed, fees+CASE WHEN action='VENTA' THEN eth*?3*?5 WHEN action='COMPRA' THEN cash*.50*?5 ELSE 0 END, cash+eth*?3-CASE WHEN action='VENTA' THEN eth*?3*?5 WHEN action='COMPRA' THEN cash*.50*?5 ELSE 0 END FROM (SELECT *, CASE WHEN ?4='COMPRA' AND eth=0 THEN 'COMPRA' WHEN ?4='VENTA' AND eth>0 THEN 'VENTA' ELSE 'ESPERA' END action FROM (SELECT COALESCE(cash,100*?6)+CASE WHEN day IS NOT NULL AND day<>?2 THEN 5*?6 ELSE 0 END cash, COALESCE(eth,0) eth, COALESCE(contributed,100*?6)+CASE WHEN day IS NOT NULL AND day<>?2 THEN 5*?6 ELSE 0 END contributed, COALESCE(fees,0) fees FROM (SELECT 1) LEFT JOIN (SELECT * FROM paper_v4 ORDER BY t DESC LIMIT 1) ON 1=1 WHERE t IS NULL OR t<?1))`).bind(m.t,day,m.price,m.signal,fee,fx).run();
 console.log(JSON.stringify({mode:'paper',...m}));
}
const fmt=n=>Number(n).toFixed(2);
export default {
 async scheduled(event,env){await tick(env);},
 async fetch(req,env){try{
 if(new URL(req.url).pathname!=='/') return new Response('Not found',{status:404});
 await init(env.DB); const {results}=await env.DB.prepare('SELECT * FROM paper_v4 ORDER BY t DESC LIMIT 96').all(); const a=results[0];
 const vals=results.slice().reverse().map(x=>x.equity); const lo=Math.min(...vals),hi=Math.max(...vals); const points=vals.map((v,i)=>`${i*300/Math.max(1,vals.length-1)},${110-(v-lo)*100/Math.max(.01,hi-lo)}`).join(' ');
 return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:#0b1120;color:#eee;font:18px system-ui;padding:20px}h1{color:#75dca5}section{background:#182235;padding:16px;border-radius:12px;margin:12px 0}small{color:#b8c5d8}a{color:#75dca5}table{width:100%;font-size:13px;text-align:left}</style><h1>QUANT AI MOBILE 4.1</h1><section>SIMULACIÓN · D1 conectado<br>Trading real: DESACTIVADO</section>${a?`<section>Capital virtual: ${fmt(a.equity)} USDC<br>Aportado: ${fmt(a.contributed)} USDC<br>Resultado neto: ${fmt(a.equity-a.contributed)} USDC<br>Comisiones: ${fmt(a.fees)} USDC<br>ETH: ${a.eth.toFixed(6)}<br>Disponible: ${fmt(a.cash)} USDC</section><section>Última señal: ${a.signal}<br>Operación: ${a.action}<br>Precio: ${fmt(a.price)} USDC<br><small>Vela UTC: ${new Date(a.t*1000).toISOString()}</small></section><section>Capital (incluye aportaciones)<svg viewBox="0 0 300 120" width="100%"><polyline points="${points}" fill="none" stroke="#75dca5" stroke-width="2"/></svg></section><section><table><tr><th>UTC</th><th>Acción</th><th>Capital</th></tr>${results.map(x=>`<tr><td>${new Date(x.t*1000).toISOString().slice(5,16)}</td><td>${x.action}</td><td>${fmt(x.equity)}</td></tr>`).join('')}</table></section>`:'<section>Esperando primera ejecución automática.</section>'}<small>Kraken · 100 EUR iniciales y 5 EUR por nuevo día UTC observado, convertidos a USDC. Comisión simulada 0,3% por operación; sin gas ni deslizamiento. Compra del 50% del efectivo cuando no hay posición. No representa ejecución en Base.</small><p><a href="/">Actualizar panel</a></p></html>`,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}});
 }catch(e){console.error(e);return new Response('Error de datos o D1. Revisar Observability.',{status:503});}}
};
