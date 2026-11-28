import test from 'node:test';
import assert from 'node:assert/strict';
import {googleCredentialMatches,mountGoogleDeviceLogin} from '../platform-candidate/google-login.js';
const googleClientId='1234-synthetic.apps.googleusercontent.com',config={origin:'https://app.example.invalid',apiOrigin:'https://api.example.invalid',firebase:{projectId:'synthetic-project',apiKey:'synthetic_public_key',googleClientId}},location=new URL(config.origin+'/platform-candidate/');
const jwt=claims=>'eyJhbGciOiJSUzI1NiJ9.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.syntheticsignature';
test('Google callback checks nonce, audience, issuer, expiry and never treats local claims as authorization',async()=>{
 const now=Date.now(),claims={iss:'https://accounts.google.com',aud:googleClientId,nonce:'nonce',exp:Math.floor(now/1000)+120};
 assert.ok(googleCredentialMatches(jwt(claims),googleClientId,'nonce',now));
 for(const c of [{...claims,aud:'foreign'},{...claims,nonce:'other'},{...claims,iss:'https://foreign.invalid'},{...claims,exp:Math.floor(now/1000)-1}])assert.equal(googleCredentialMatches(jwt(c),googleClientId,'nonce',now),false);
 let opts=null,rendered=0,accepted=[],errors=[];
 const container={isConnected:true,replaceChildren(){}},gis={initialize(v){opts=v;},renderButton(node){assert.equal(node,container);rendered++;}};
 await mountGoogleDeviceLogin({config,location,container,onCredential:x=>accepted.push(x),onError:x=>errors.push(x),loadApi:async()=>gis});
 assert.equal(rendered,1);assert.equal(opts.auto_select,false);
 const good=jwt({...claims,nonce:opts.nonce});
 opts.callback({credential:good});opts.callback({credential:good});
 assert.deepEqual(accepted,[good]);assert.deepEqual(errors,[]);
});
