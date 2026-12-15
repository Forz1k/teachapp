import {basename} from 'node:path';
import {bootstrap} from './fixtures.mjs';

// Used only by local test servers. It never writes to the static artifact.
export function withRehearsal(path,bytes,extra=''){
 if(basename(path)!=='index.html')return bytes;
 const html=bytes.toString();
 return html.replace(/<\/head>/i,()=>'<script>'+bootstrap+'\n'+extra+'</script></head>');
}
