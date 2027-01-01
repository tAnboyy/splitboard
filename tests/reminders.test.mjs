import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reminderSlot, validSubscription, createReminders} from '../server/reminders.mjs';
import {createApp} from '../server/app.mjs';
import webpush from 'web-push';
test('15 daily Eastern slots include 10 AM and midnight in winter and summer',()=>{
 for(const [day,offset] of [['2027-01-15',5],['2027-07-15',4]]){
  for(let hour=0;hour<24;hour++){
   const date=new Date(`${day}T00:00:00Z`);date.setUTCHours(hour+offset);
   assert.equal(Boolean(reminderSlot(date)),hour===0||hour>=10,`${day} ${hour}`);
   date.setUTCMinutes(20);assert.equal(reminderSlot(date),null);
  }
 }
});
test('DST transition dates preserve morning and midnight boundaries',()=>{
 for(const instant of ['2027-03-14T05:00:00Z','2027-03-14T14:00:00Z','2027-11-07T04:00:00Z','2027-11-07T15:00:00Z']) assert.ok(reminderSlot(new Date(instant)),instant);
 for(const instant of ['2027-03-14T06:00:00Z','2027-03-14T13:00:00Z','2027-11-07T05:00:00Z','2027-11-07T06:00:00Z','2027-11-07T14:00:00Z']) assert.equal(reminderSlot(new Date(instant)),null,instant);
});
test('rejects arbitrary endpoints and malformed subscription keys',()=>{
 const sub={endpoint:'https://fcm.googleapis.com/fcm/send/example',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}};
 assert.equal(validSubscription(sub),true);
 for(const endpoint of ['https://localhost/push','http://fcm.googleapis.com/push','https://fcm.googleapis.com.evil.example/push','https://user@fcm.googleapis.com/push']) assert.equal(validSubscription({...sub,endpoint}),false);
 assert.equal(validSubscription({...sub,keys:{}}),false);
});
test('persisted claims deduplicate, expired endpoints removed, transient failures retry',async()=>{
 const rows=[{endpoint:'ok',subscription:{id:'ok'},last:null},{endpoint:'gone',subscription:{id:'gone'},last:null},{endpoint:'retry',subscription:{id:'retry'},last:null}];
 const pool={async query(sql,args){
  if(sql.startsWith('CREATE')) return {};
  if(sql.startsWith('UPDATE')&&sql.includes('RETURNING')){const selected=rows.filter(r=>r.last!==args[0]);for(const r of selected)r.last=args[0];return {rows:selected};}
  if(sql.startsWith('DELETE')){rows.splice(rows.findIndex(r=>r.endpoint===args[0]),1);return {};}
  if(sql.includes('last_slot = NULL')){rows.find(r=>r.endpoint===args[0]).last=null;return {};}
 }};
 const keys=webpush.generateVAPIDKeys();let attempts=0;
 const reminders=await createReminders(pool,{VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:'https://splitboard.example'},async sub=>{
  if(sub.id==='gone') throw {statusCode:410};
  if(sub.id==='retry'&&attempts++===0) throw {statusCode:503};
 });
 const now=new Date('2027-01-15T15:00:00Z');
 assert.deepEqual(await reminders.tick(now),{sent:1,failed:2});
 assert.deepEqual(await reminders.tick(now),{sent:1,failed:0});
 assert.deepEqual(await reminders.tick(now),{sent:0,failed:0});
 assert.equal(rows.some(r=>r.endpoint==='gone'),false);
});
test('reminder endpoints require login, same origin and valid subscriptions',async()=>{
 const accessCode='test-access-code-at-least-24-characters';const origin='https://splitboard.example';let saved=0;
 const app=createApp({db:{},accessCode,reminders:{configured:true,publicKey:'public',async subscribe(){saved++;}}});
 assert.equal((await app(new Request(origin+'/api/reminders'))).status,401);
 const login=await app(new Request(origin+'/api/login',{method:'POST',headers:{origin},body:JSON.stringify({code:accessCode})}));
 const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await app(new Request(origin+'/api/reminders',{headers:{cookie}}))).status,200);
 assert.equal((await app(new Request(origin+'/api/reminders',{method:'POST',headers:{cookie},body:'{}'}))).status,403);
 assert.equal((await app(new Request(origin+'/api/reminders',{method:'POST',headers:{cookie,origin},body:'{}'}))).status,400);
 const subscription={endpoint:'https://web.push.apple.com/example',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}};
 assert.equal((await app(new Request(origin+'/api/reminders',{method:'POST',headers:{cookie,origin},body:JSON.stringify(subscription)}))).status,200);assert.equal(saved,1);
 for(const path of ['/reminders.js','/sw.js','/manifest.webmanifest','/icon.svg'])assert.equal((await app(new Request(origin+path,{headers:{cookie}}))).status,200);
});

test('delayed Actions runs have a bounded delivery window',()=>{
 assert.equal(reminderSlot(new Date('2027-01-15T15:19:59Z')),'2027-01-15T10');
 assert.equal(reminderSlot(new Date('2027-01-15T15:20:00Z')),null);
 assert.equal(reminderSlot(new Date('2027-01-16T05:19:59Z')),'2027-01-16T00');
 assert.equal(reminderSlot(new Date('2027-01-16T06:00:00Z')),null);
});

test('scheduler endpoint uses an independent bearer token and reports delivery failures',async()=>{
 let calls=0;const token='test-only-reminder-token-at-least-32-characters';
 const app=createApp({db:{},accessCode:'test-access-code-at-least-24-characters',reminderRunToken:token,reminders:{configured:true,async tick(){calls++;return {sent:0,failed:1};}}});
 const url='https://splitboard.example/api/reminders/run';
 assert.equal((await app(new Request(url,{method:'POST'}))).status,401);
 assert.equal((await app(new Request(url,{method:'POST',headers:{authorization:'Bearer wrong'}}))).status,401);
 assert.equal(calls,0);
 const result=await app(new Request(url,{method:'POST',headers:{authorization:`Bearer ${token}`}}));
 assert.equal(result.status,502);assert.deepEqual(await result.json(),{sent:0,failed:1});assert.equal(calls,1);
 assert.equal((await app(new Request(url))).status,405);
});
