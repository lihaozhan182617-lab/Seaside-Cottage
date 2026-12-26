'use strict';
const fs=require('node:fs'),path=require('node:path');
function inside(root,file){
 const rel=path.relative(root,file);
 return rel!==''&&!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);
}
// Real rather than lexical containment. ENOENT can still use a declared compressed asset.
// No claim of protection if a hostile local process changes the filesystem between checks/reads.
function checkedFile(root,file){
 try{
  const canonicalRoot=fs.realpathSync(root),canonical=fs.realpathSync(file);
  return inside(canonicalRoot,canonical)?{status:'inside',file:canonical}:{status:'outside'};
 }catch(e){return e?.code==='ENOENT'?{status:'missing'}:{status:'outside'}}
}
module.exports={inside,checkedFile};
