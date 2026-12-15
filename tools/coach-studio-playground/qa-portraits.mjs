/* Hand-drawn adult QA-only illustrations: no pupil photos or real identities. */
export function qaPortrait({cutout=false,wide=false,variant=0}={}){
 const width=wide?355:256,height=wide?310:340;
 const muted=variant===1;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
 <defs>
 <radialGradient id="back" cx="70%" cy="28%" r="80%"><stop stop-color="#714651"/><stop offset="1" stop-color="#181c25"/></radialGradient>
 <linearGradient id="skin" x1="20%" x2="95%" y1="7%" y2="94%"><stop stop-color="${muted?'#c79370':'#f3c6a9'}"/><stop offset=".56" stop-color="${muted?'#9d624c':'#d99d81'}"/><stop offset="1" stop-color="#814940"/></linearGradient>
 <linearGradient id="fabric" x1="0%" x2="83%" y1="3%" y2="94%"><stop stop-color="${muted?'#4e8d90':'#902b4c'}"/><stop offset=".68" stop-color="${muted?'#295052':'#691c37'}"/><stop offset="1" stop-color="#2a2030"/></linearGradient>
 </defs>
 ${cutout?'':`<rect width="${width}" height="${height}" fill="url(#back)"/><path d="M0 194l${width} -47M0 211l${width} -47" stroke="#fff" opacity=".11"/><circle cx="${width-60}" cy="60" r="52" stroke="#fff" opacity=".14" fill="none"/>`}
 <g transform="translate(${(width-256)/2} ${height-328})">
  <path d="M96 52C74 66 64 96 65 124c0 25 11 33 8 64l-12 30 39 5c21-15 18-61 20-96l-5-67z" fill="#36252a"/>
  <path d="M86 203c-51 8-77 49-82 124h248c-6-61-32-109-76-126l-34-10-25-1z" fill="url(#fabric)"/>
  <path d="M107 154v28c0 12-10 18-18 20 12 21 24 31 43 41 16-14 22-25 34-42-10-3-15-8-16-18l-3-23z" fill="url(#skin)"/>
  <path d="M94 181c8 2 17 10 25 12 9 2 23-5 32-13l-2-29z" fill="#582f32" opacity=".36"/>
  <path d="M82 204l13-4 4 25-18 38-15 64H4c5-63 25-106 78-123zM177 202c48 16 70 61 75 125h-52l-14-62-19-33-4-33z" fill="url(#skin)"/>
  <path d="M91 202c13 24 29 37 39 39l-2 9c-21-5-38-22-47-45zM164 198l11 5c-10 22-26 39-44 47l-3-9c14-8 26-23 36-43z" fill="#e1c0b8" opacity=".82"/>
  <path d="M134 39c30 0 49 17 49 50l-5 33-10 35c-5 13-27 31-39 31-13 0-30-13-40-26-8-10-16-35-16-52L77 76c4-26 28-37 57-37z" fill="url(#skin)"/>
  <path d="M83 112c-16-13-16 12-6 28 3 4 7 6 11 7z" fill="url(#skin)"/>
  <path d="M79 115c-24-25-13-76 9-91 22-15 57-20 85-1 16 11 25 36 13 67-8-22-17-33-29-44-13 26-41 38-63 46l-4 32z" fill="#35232a"/>
  <path d="M80 79c15-24 47-20 73-43-13 22-42 34-66 44m9-39c15-16 48-18 64-9" fill="none" stroke="#926b62" stroke-width="2" opacity=".6"/>
  <path d="M103 106q11-7 23-1m24 1q10-6 22 0" fill="none" stroke="#593438" stroke-width="3" stroke-linecap="round"/>
  <path d="M105 115q10-4 17 1m29 0q8-5 16-1" fill="none" stroke="#322631" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="115" cy="115" r="2.3" fill="#342632"/><circle cx="161" cy="115" r="2.3" fill="#342632"/>
  <path d="M139 119l-5 20q4 5 10 1m-20 14q12 4 25-2m-21 7q8 3 15-1" fill="none" stroke="#824852" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M106 133q7 8 16 7m31-3q10-2 13-7" fill="none" stroke="#b86057" stroke-width="2.4" opacity=".43"/>
  <path d="M93 273c14 6 23 10 38 10h29" fill="none" stroke="#ffdfd3" opacity=".31" stroke-width="2"/>
 </g></svg>`;
}
