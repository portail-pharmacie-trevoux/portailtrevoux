// Only personal leave routes bypass the directory administration gate.
// Authentication, CSRF, ownership and team/delegation checks stay in schedule-tools.
export function isPersonalLeaveRoute(req){
 const {method,path}=req;
 if(['GET','HEAD'].includes(method)&&path==='/api/leave-requests')return req.query?.scope===undefined||req.query.scope==='mine';
 return method==='POST'&&(path==='/api/leave-requests'||/^\/api\/leave-requests\/[1-9]\d*\/cancel$/.test(path));
}
