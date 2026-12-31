// Export just the public demo. No app backend, account files, private CI assets, or access keys.
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {mkdirSync,copyFileSync,writeFileSync} from 'node:fs';
import cfg from '../lib/analytics-config.json' with {type:'json'};
const root=fileURLToPath(new URL('..',import.meta.url));
const out=resolve(process.argv[2]||join(root,'dist/site'));
const region=process.env.FOLIO_POSTHOG_REGION||cfg.region;
const token=process.env.FOLIO_POSTHOG_PROJECT_TOKEN||cfg.projectToken;
const download=process.env.FOLIO_PUBLIC_MAC_DOWNLOAD||'';
if(!['eu','us'].includes(region)||(token&&!/^phc_[\w-]{16,120}$/.test(token)))throw Error('Invalid public project configuration');
if(download&&!/^https:\/\/github\.com\/qiantoman\/Folio-releases\/releases\/(?:latest|tag\/v\d+\.\d+\.\d+)$/.test(download))throw Error('Use a public release page');
mkdirSync(out,{recursive:true});
for(const asset of ['index.html','site.css','site.js'])copyFileSync(join(root,'website',asset),join(out,asset));
copyFileSync(join(root,'client/mark.svg'),join(out,'mark.svg'));
writeFileSync(join(out,'config.js'),'window.FolioSite='+JSON.stringify({token,region,download})+';\n');
