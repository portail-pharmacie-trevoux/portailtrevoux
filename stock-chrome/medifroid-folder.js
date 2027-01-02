// Access is scoped to the one directory explicitly selected by the operator.
// No file:// permission, no native host, no scan of other local files.
function database(){
 return new Promise((resolve,reject)=>{const r=indexedDB.open('portail-medifroid',1);r.onupgradeneeded=()=>r.result.createObjectStore('settings');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
export async function saveMedifroidFolder(handle){
 const db=await database();try{await new Promise((resolve,reject)=>{const t=db.transaction('settings','readwrite');t.objectStore('settings').put(handle,'folder');t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}finally{db.close();}
}
export async function getMedifroidFolder(){
 const db=await database();try{return await new Promise((resolve,reject)=>{const t=db.transaction('settings','readonly'),r=t.objectStore('settings').get('folder');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}finally{db.close();}
}
export async function usableFolder(){
 const handle=await getMedifroidFolder();
 if(!handle||handle.name!=='PortailPlusMedifroid'||await handle.queryPermission({mode:'read'})!=='granted')throw Error('Autorisez le dossier Téléchargements/PortailPlusMedifroid dans les réglages de la veille.');
 return handle;
}
