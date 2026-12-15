// Paths from the approved Design Kit assets/icons SVGs; rendered inline for currentColor + offline use.
const paths=Object.freeze({
  "arrow": "M3 12h18 M15 6l6 6-6 6",
  "ball": "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 2c-5 5-5 10 0 15 M3 8c7 0 12 4 14 12 M21 8c-5 0-10 2-14 8",
  "bell": "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4",
  "box": "M4 4h16v16H4z",
  "calendar": "M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18",
  "chart": "M3 21h18 M5 18v-6 M10 18V8 M15 18V4 M20 18v-9",
  "crest": "M12 2 21 5v6c0 5-4 9-9 11-5-2-9-6-9-11V5z M7 11 10 14 17 7",
  "chevron": "M9 5l7 7-7 7",
  "clock": "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 6v6l4 2",
  "close": "M5 5l14 14 M19 5 5 19",
  "cup": "M7 3h10v7a5 5 0 0 1-10 0z M7 5H3v3a5 5 0 0 0 5 5 M17 5h4v3a5 5 0 0 1-5 5 M12 15v6 M8 21h8",
  "grid": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "home": "M3 10 12 3l9 7v11h-7v-7h-4v7H3z",
  "list": "M4 5h16 M4 12h16 M4 19h16",
  "more": "M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2 M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2 M19 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2",
  "sidebarCollapse": "M3 5h18v14H3z M9 5v14 M17 9l-3 3 3 3",
  "sidebarExpand": "M3 5h18v14H3z M9 5v14 M14 9l3 3-3 3",
  "match": "M4 3h16v18H4z M8 8h8 M8 12h8 M8 16h4",
  "media": "M3 4h18v16H3z M9 8l7 4-7 4z",
  "pen": "M4 20l5-1L21 7l-4-4L5 15z",
  "play": "M8 4l12 8-12 8z",
  "plus": "M12 4v16 M4 12h16",
  "pointer": "M4 3l15 10-7 1-3 7z",
  "shield": "M12 2l8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5z",
  "settings": "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2 M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10",
  "spark": "M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
  "swap": "M3 7h18l-4-4 M21 17H3l4 4",
  "tactic": "M3 3h18v18H3z M12 3v18 M7 8h0 M17 16h0 M7 16 17 8",
  "text": "M4 5h16 M12 5v15 M8 20h8",
  "trash": "M5 7h14 M8 7V4h8v3 M7 7l1 14h8l1-14",
  "users": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 8 M22 21v-2a4 4 0 0 0-3-4"
});
const namespace='http://www.w3.org/2000/svg';
export const coachBrand=new URL('../icons/brand.svg',import.meta.url).href;
export const clubCrest=new URL('../icons/fan-crest.svg',import.meta.url).href;
export function studioIcon(name){
 const svg=document.createElementNS(namespace,'svg');
 for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.6',
  'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',class:'cs-kit-icon'}))svg.setAttribute(k,v);
 const path=document.createElementNS(namespace,'path');
 path.setAttribute('d',Object.hasOwn(paths,name)?paths[name]:paths.box);
 svg.append(path);
 return svg;
}
export function studioTeamCrest(name){
 // The bundled owl belongs to Gymnasium No. 26, not to all teams in the cabinet.
 return /^гимназия\s*(?:№\s*)?26$/iu.test(String(name).trim())?clubCrest:null;
}

/** One offline control constructor for Coach Studio and its local Playground. */
export function studioButton({text='', label='', glyph='', tone='secondary', className='', pressed, busy=false, disabled=false, onClick}={}){
 const button=document.createElement('button');
 button.type='button';
 button.className=['btn',className].filter(Boolean).join(' ');
 if(tone)button.dataset.variant=tone;
 if(label)button.setAttribute('aria-label',label);
 if(typeof pressed==='boolean')button.setAttribute('aria-pressed',String(pressed));
 if(busy)button.setAttribute('aria-busy','true');
 button.disabled=Boolean(disabled);
 if(glyph)button.append(studioIcon(glyph));
 if(text)button.append(document.createTextNode(text));
 if(onClick)button.addEventListener('click',onClick);
 return button;
}

/** Wraps a native select without replacing its keyboard, iOS picker or label. */
export function studioTeamPicker(select,name){
 const make=(className,...children)=>{
  const span=document.createElement('span');span.className=className;
  span.setAttribute('aria-hidden','true');span.append(...children);return span;
 };
 const label=document.createElement('label');
 label.className='coach-desk-picker';
 const crest=studioTeamCrest(name);
 const emblem=crest?Object.assign(document.createElement('img'),{src:crest,alt:'',width:34,height:34}):studioIcon('crest');
 label.append(make('cs-team-emblem',emblem),make('cs-team-full-name',name||'Выбрать команду'),make('cs-team-expand',studioIcon('chevron')),select);
 return label;
}
