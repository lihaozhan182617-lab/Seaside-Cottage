/** Draft production-only profile. Install as studio-host/world-profile.cjs
 * in each authorized portable edition. Data is neither packaged nor scanned
 * from AppData/Desktop/old R188 installations. No renderer or argv path input. */
'use strict';
const fs=require('node:fs'),p=require('node:path');
const eq=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
function planPaths(installRoot){
 const real=p.resolve(installRoot);
 if(!eq(fs.realpathSync.native(real),real)||!fs.lstatSync(real).isDirectory())throw Error('Portable installation root cannot be a symlink or junction.');
 const root=p.join(real,'Data'),userData=p.join(root,'electron-profile');
 return{qa:false,runId:null,root,userData,saves:p.join(root,'world-saves'),journal:p.join(root,'fishing-journal-v1.json')};
}
function folder(f){fs.mkdirSync(f,{mode:0o700});const s=fs.lstatSync(f);if(!s.isDirectory()||s.isSymbolicLink()||!eq(fs.realpathSync.native(f),f))throw Error('Unsafe portable data directory');}
function ensure(f){
 if(fs.existsSync(f)){const s=fs.lstatSync(f);if(!s.isDirectory()||s.isSymbolicLink()||!eq(fs.realpathSync.native(f),f))throw Error('Unsafe portable data directory');}
 else folder(f);
}
function resolveProfile(){
 const installRoot=p.resolve(__dirname,'..'),flag=p.join(installRoot,'PORTABLE-EDITION.json');
 if(!fs.existsSync(flag)||fs.lstatSync(flag).isSymbolicLink()||!eq(fs.realpathSync.native(flag),flag))throw Error('Not a portable release root');
 const edition=JSON.parse(fs.readFileSync(flag,'utf8'));
 if(edition.schema!=='r188-portable-editable-v1'||edition.planningOnly||!edition.sourceAccepted||!['friend','public'].includes(edition.edition))throw Error('Portable release is not ready');
 const profile=planPaths(installRoot);ensure(profile.root);ensure(profile.userData);ensure(profile.saves);
 // A pre-existing journal must never be followed through a link.
 if(fs.existsSync(profile.journal)){const s=fs.lstatSync(profile.journal);if(!s.isFile()||s.isSymbolicLink()||!eq(fs.realpathSync.native(profile.journal),profile.journal))throw Error('Unsafe portable journal file');}
 return profile;
}
module.exports={resolveProfile,planPaths};
