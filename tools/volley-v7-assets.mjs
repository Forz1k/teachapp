const root='icons/volley26-fx-v7/';
const fxPlates=['tip','openCourt','setPoint','matchPoint','comeback','setWin','matchWin','mvp','streak5','streak7','streak10'];
const classics=['0','1','2','3'];
export const v7Style='css/public-volley26-fx-runtime-v7.css';
export const v7Online=Object.freeze([
 ...['authority','catalog','champion','classic','engine','paths','player','sequence','session','teachapp-adapter','titles'].map(n=>'js/volley26-fx-v7/'+n+'.js'),
 ...[
  ...classics.map(n=>'gallery/'+n+'.mp4'),...fxPlates.map(n=>'plates/'+n+'.mp4'),
  ...[...classics,...fxPlates].map(n=>'fallback/'+n+'.v26'),
  ...['owl','kit','medal'].map(n=>'models/'+n+'.png'),
  'fonts/volley.woff','fonts/oswald.woff','fonts/NotoSans-LICENSE.txt','fonts/Oswald-OFL.txt'
 ].map(p=>root+p)
]);
