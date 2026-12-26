'use strict';
// Runtime-only exact publication attestation. Pins were derived by executing the original local verified catalog/report gate.
// This is an integrity allowlist, NOT new gameplay evidence or a public/private signing key. No QA report, screenshots or private IDs shipped.
const crypto=require('node:crypto');
const pins=Object.freeze({
  "wikipedia": {
    "mode": "guest",
    "hash": "d9ee922a1a3b3b79792b3ce433bf1d9bb907c12a831d77e395d15841d3f1e61a"
  },
  "mdn": {
    "mode": "guest",
    "hash": "e8acd898fe159fead5671429cec17ade206869a7e8dbe9c2544345a4d4d771e7"
  },
  "threejs": {
    "mode": "guest",
    "hash": "8ef989de418ac091af548d247c7bd77dd36b42c970dc0d01857f18a654c83eb4"
  },
  "douyin": {
    "mode": "guest",
    "hash": "c59f6622cd06638208683eced3106bc76c6e5b6626310881e655ae1322d6ea2d"
  },
  "bilibili": {
    "mode": "guest",
    "hash": "518fbfcff2a1cec545c12dd62647ea79ef7f6e8593b347cfbc04fd1c6c2ea15b"
  },
  "xiaohongshu": {
    "mode": "guest",
    "hash": "adc748772bdf5cab097538de9530e2fb5d1178fafcd5eb193d5c426e2a8efa75"
  },
  "zhihu": {
    "mode": "guest",
    "hash": "aed60cf8e5e4e7658ec5c4fed79c8e62f1cde7d12959139931ba52b75872cf10"
  },
  "douban": {
    "mode": "guest",
    "hash": "c41832b5714f8ae1215721e419caa1bc4046a236579048a9bbd39e5033948669"
  },
  "netease-cloud": {
    "mode": "guest",
    "hash": "57c6357a12db3bb5108d0bf7d267a81ff34e115083f4a6d28d23dfa872f7d68d"
  },
  "doubao": {
    "mode": "guest",
    "hash": "e6435035d74e6f382f8dee6674a4d9c3fa72268e86160adffe346ea593e1d0a2"
  },
  "baidu": {
    "mode": "guest",
    "hash": "0f68a28606dbc7bcada66448003ed27dac534491eb2fdaf2a04da7edb43138c1"
  },
  "minecraft-classic": {
    "mode": "guest",
    "hash": "7238e48a96f19e59b84a6960781ce7102161fac0652c754782e11d698fc256e9"
  },
  "townscaper": {
    "mode": "external",
    "hash": "c8542e030494a7a2cfbec516073f19d4c7db74016ed2c6b542aaae70da293fd2"
  },
  "dustwake": {
    "mode": "guest",
    "hash": "e1c013630d5323c5ac2e59260264b8ded816dcf927ae5447ae5d89c0917f6958"
  },
  "rimefall": {
    "mode": "guest",
    "hash": "9bb4d71d80a02577ce60146ddd2e3d6153486b1500072ae4dc6870979e5152b7"
  },
  "rolling-start": {
    "mode": "guest",
    "hash": "f80860b893b5884782aeb5a8bc7e147ae08f93c164765746647a83b1e19962dc"
  }
});
function canon(v){return v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}'}
function releaseEvidence(entry,mode){
 try{if(!entry||!Object.hasOwn(pins,entry.id)||pins[entry.id].mode!==mode||entry.openMode!==mode)return false;
 return crypto.createHash('sha256').update(canon(entry)).digest('hex')===pins[entry.id].hash}catch{return false}
}
module.exports={releaseEvidence};
