/* Replace only two known predicates in an exported public-media rule.
 * Fail closed on partial installation or a different production baseline. */
const ownerRule="auth != null && auth.uid === $uid && root.child('publishers').child(auth.uid).val() === true && (!newData.exists() || (root.child('publicTeams').child($uid).child($slug).exists() && newData.parent().parent().parent().child('publicTeams').child($uid).child($slug).exists())) && root.child('archiveMigration').child($uid).child($slug).child('phase').val() !== 'frozen' && newData.parent().parent().parent().child('archiveMigration').child($uid).child($slug).child('phase').val() !== 'frozen'";
const rootBefore="newData.hasChildren(['name','system','format','rows']) && ((newData.child('manual').val() === true && newData.child('system').val() === 'groups' && !newData.hasChild('games')) || (!newData.hasChild('manual') && newData.hasChild('games')))";
const gameBefore="$i.matches(/^(0|[1-9][0-9]?|[1-4][0-9][0-9])$/) && newData.hasChildren(['round','group','a','b','date','time','venue','status']) && ((newData.child('status').val() === 'finished' && newData.hasChild('score')) || (newData.child('status').val() !== 'finished' && !newData.hasChild('score')))";
const rootAfter=rootBefore.replace("!newData.hasChild('games')","(!newData.hasChild('games') || newData.child('format').val() === 'volleyball')");
const gameAfter=gameBefore+" && (!newData.parent().parent().child('manual').exists() || (newData.child('status').val() === 'finished' && newData.child('round').val() === 0 && newData.child('group').val() > 0 && newData.child('a').val() !== newData.child('b').val() && newData.child('date').val() === '' && newData.child('time').val() === '' && newData.child('venue').val() === '' && newData.child('score').isString() && newData.child('score').val().matches(/^(3:[012]|[012]:3)$/)))";
const ownGrant="auth != null && auth.uid === $uid";
export function tournamentScoreRulesPreview(){return {'publishers/$uid':{'.read':ownGrant},tournament:rootAfter,'tournament/games/$i':gameAfter};}
export function prepareTournamentScoreRules(current){
 const media=current?.rules?.publicMedia?.$uid?.$slug,node=media?.tournament;
 if(current?.rules?.['.read']!==false||current.rules['.write']!==false||
  media?.['.write']!==ownerRule||
  node?.$other?.['.validate']!=='false'||node?.games?.$i?.$other?.['.validate']!=='false')throw Error('Missing reviewed public-media ownership or validation.');
 const grants=current.rules.publishers,leaf=grants?.$uid;
 if(grants?.['.read']!==false||grants?.['.write']!==false||Object.keys(grants).some(k=>!['.read','.write','$uid'].includes(k))||
  (leaf!==undefined&&(Object.keys(leaf??{}).length!==1||leaf?.['.read']!==ownGrant)))throw Error('Publisher grant rules differ; inspect manually.');
 const pair=[node['.validate'],node.games.$i['.validate']];
 if(leaf&&pair[0]===rootAfter&&pair[1]===gameAfter)return {changed:false,document:current};
 if(pair[0]!==rootBefore||pair[1]!==gameBefore)throw Error('Public-media tournament rules differ; inspect manually.');
 const document=structuredClone(current),target=document.rules.publicMedia.$uid.$slug.tournament;
 document.rules.publishers.$uid={'.read':ownGrant};
 target['.validate']=rootAfter;target.games.$i['.validate']=gameAfter;
 return {changed:true,document};
}
