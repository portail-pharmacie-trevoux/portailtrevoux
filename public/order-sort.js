const names=new Intl.Collator('fr',{sensitivity:'base'});
const field=value=>typeof value==='string'?value.trim():'';
function compareName(a,b){a=field(a);b=field(b);return !a||!b?(a===b?0:a?-1:1):names.compare(a,b);}
function orderNumber(value){const n=Number(value);return Number.isSafeInteger(n)&&n>0?n:Infinity;}
export function compareOrderNumbers(a,b){a=orderNumber(a);b=orderNumber(b);return a===b?0:a<b?-1:1;}
export function compareOrderIdentity(a,b){
 return compareName(a?.lastName,b?.lastName)||compareName(a?.firstName,b?.firstName)||compareOrderNumbers(a?.id,b?.id);
}
export function compareCalendarEntries(a,b){
 if(!a.label||!b.label)return a.label?-1:b.label?1:compareOrderNumbers(a.line,b.line);
 return compareOrderIdentity({...a.label,id:a.id},{...b.label,id:b.id})||compareOrderNumbers(a.line,b.line);
}
