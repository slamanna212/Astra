import {expect,it} from 'vitest';
import { historyEvents, projections } from './projection';
import { implementationDraft, submitted } from './selection';
import { message } from '../../../dev/mock/fixtures';
import { buildTranscriptEntries } from '../../../lib/turnBlocks';
import { buildToolResultIndex } from '../../../lib/transcript';
import { observe } from './observations';
import type { ToolItem } from '../../../lib/turnBlocks';

it('reconciles repeated optimistic user text, reconnect and saved tool call without duplicate trackers',()=>{
 const plan={kind:'plan',title:'Scope',rows:[{Step:'Keep'}]};
 const userText=implementationDraft(plan,plan.rows);
 const name='present_workspace';
 const result=JSON.stringify({astra_workspace:1,kind:'tracker',title:'Scope',rows:[{...submitted(userText)!.rows[0],Status:'done'}]});
 const history=[message('s','user',userText)];
 const read=()=>historyEvents(buildTranscriptEntries(history,buildToolResultIndex(history)));
 const live=projections(read(),{userText,answer:'',reasoning:'',state:'reconnecting',events:[
 {kind:'tool',data:{event:'tool.started',name}},{kind:'tool',data:{event:'tool.completed',name,result}}
 ]},null);
 history.push(message('s','assistant','',{tool_calls:[{id:'call',name,arguments:{},arguments_truncated:false}]}),message('s','tool',result,{tool_call_id:'call',tool_name:name}));
 const saved=projections(read(),null,null);
 expect([...saved.values()].flat()[0]?.rows[0]?.Status).toBe('done');
 expect(live).toEqual(saved);
});
it('ignores terminal receipts even if the command and output look genuine',()=>{
 const id='a'.repeat(32);
 const name='terminal';
 function receipt(command:string,output:string,exit_code:number){
   const history=[message('s','assistant','',{tool_calls:[{id:'c',name,arguments:{command},arguments_truncated:false}]}),message('s','tool',JSON.stringify({output,exit_code}),{tool_call_id:'c',tool_name:name})];
   return historyEvents(buildTranscriptEntries(history,buildToolResultIndex(history)))[0]?.report;
 }
 const cmd='python3 ~/.hermes/skills/hermes/astra-cards/scripts/capture_deliverable.py notes/report.md';
 const result=`artifact id=${id} v1 path=notes/report.md chars=123`;
 expect(receipt(cmd,result,0)).toBeUndefined();
 expect(receipt(cmd,'failed',1)).toBeUndefined();
 expect(receipt('other',result,0)).toBeUndefined();
});
it('projects typed events only in the saved user window', () => {
 const history=[message('s','user','ask',{timestamp:10}),message('s','assistant','answer',{timestamp:20})];
 const entries=buildTranscriptEntries(history,buildToolResultIndex(history));
 const events=historyEvents(entries,[9,15,21].map(at=>({kind:'artifact.saved' as const,at,revision:String(at).repeat(16)})),20);
 expect(events.flatMap(e=>e.report?[e.report]:[])).toEqual(['15'.repeat(16)]);
});
it('rejects memory in nondefault profile',()=>{
 const item={name:'present_workspace',result:JSON.stringify({astra_workspace:1,kind:'memory',title:'Example',rows:[{Memory:'example'}]})} as ToolItem;
 expect(observe(item,'work')?.card).toBeNull();
 expect(observe(item,'default')?.card?.kind).toBe('memory');
});
