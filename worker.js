async function analyze() {
  const r = await fetch('https://api.kraken.com/0/public/OHLC?pair=ETHUSDC&interval=15');
  if (!r.ok) throw new Error('HTTP '+r.status);
  const d = await r.json();
  if (d.error?.length) throw new Error(d.error.join(', '));
  const key = Object.keys(d.result).find(k=>k!=='last');
  const p = d.result[key].slice(0,-1).map(c=>Number(c[4]));
  if(p.length<50 || p.some(x=>!Number.isFinite(x)||x<=0)) throw new Error('Datos insuficientes o invalidos');
  const ema=n=>p.reduce((a,b)=>b*2/(n+1)+a*(1-2/(n+1)));
  const price=p.at(-1), fast=ema(20), slow=ema(50), momentum=(price/p.at(-13)-1)*100;
  return {price,fast,slow,momentum,signal:fast>slow&&momentum>0.5?'COMPRA':fast<slow&&momentum< -0.5?'VENTA':'ESPERAR',updated:new Date().toISOString()};
}
export default {
  async scheduled(){console.log(JSON.stringify(await analyze()));},
  async fetch(){try{
    const r=await analyze();
    return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QUANT AI MOBILE</title><style>body{background:#080f1c;color:white;font:18px system-ui;padding:20px;max-width:600px;margin:auto}section{background:#152237;padding:18px;margin:12px 0;border-radius:14px}h1{color:#41dfa0}button{padding:16px;width:100%;border:0;border-radius:10px;background:#41dfa0}</style><h1>QUANT AI MOBILE 3.0</h1><p>ETH/USDC · Red objetivo: Base</p><section>Capital previsto (no depositado): 100 €<br>Aportación prevista: 5 €/día</section><section>Precio de referencia: ${r.price.toFixed(2)} USDC</section><section>Señal experimental: ${r.signal}<br>Momentum: ${r.momentum.toFixed(2)}%<br>EMA 20: ${r.fast.toFixed(2)}<br>EMA 50: ${r.slow.toFixed(2)}</section><section>Fuente: Kraken<br>Trading real: DESACTIVADO<br>${r.updated}</section><button onclick="location.reload()">Actualizar mercado</button></html>`,{headers:{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'no-store'}});
  }catch(e){console.error(e);return new Response('Datos de mercado no disponibles',{status:503});}}
};
