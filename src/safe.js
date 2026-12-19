// Input and URL hardening used by the UI. Untrusted feed values are escaped or
// rejected before they are interpolated into HTML.

export function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

export function isDateKey(value){
  const s=String(value||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const t=Date.parse(s+'T12:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
}

export function safeYoutubeId(id){
  const s=String(id||'');
  return /^[\w-]{6,20}$/.test(s)?s:'';
}

export function safeMatchId(id){
  const s=String(id||'');
  if(!s||s.length>180||/[<>"'`\\]/.test(s))return '';
  return s;
}

function parseHttpsUrl(value){
  const raw=String(value||'').trim();
  if(!raw||raw.startsWith('//')||raw.startsWith('\\'))return null;
  try{
    const url=new URL(raw);
    if(url.protocol==='http:')url.protocol='https:';
    if(url.protocol!=='https:')return null;
    if(url.username||url.password)return null;
    return url;
  }catch{
    return null;
  }
}

export function safeHttpUrl(value){
  const url=parseHttpsUrl(value);
  return url?url.href:'';
}

export function safeNwflUrl(value){
  const url=parseHttpsUrl(value);
  if(!url)return '';
  const host=url.hostname.toLowerCase();
  return host==='thenwfl.com'||host==='www.thenwfl.com'?url.href:'';
}

export function safeChannelId(id){
  const s=String(id||'');
  return /^UC[\w-]{20,24}$/.test(s)?s:'';
}
