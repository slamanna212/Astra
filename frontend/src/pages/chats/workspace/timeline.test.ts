import { expect,it } from 'vitest';
import { implementationDraft,submitted } from './selection';
import { project, type Event } from './timeline';
const plan={kind:'plan',title:'Scope',rows:[{Step:'Skip'},{Step:'Keep'}]};
const text=implementationDraft(plan,plan.rows.slice(1));
const ItemId=submitted(text)!.rows[0]!.ItemId!;
const update=(Status:string):Event=>({key:'t',card:{kind:'tracker',title:'Update',rows:[{Item:'Keep',Status,ItemId},{Item:'Skip',Status,ItemId:'other'}]}});
it('rebuilds only submitted scope on reload, repeated frames and resumed turns',()=>{
 const start={key:'u',user:text};
 expect(project([start])[0]?.card.rows[0]?.Status).toBe('open');
 const events=[start,update('in progress'),update('in progress')];
 expect(project(events)[0]?.card.rows[0]?.Status).toBe('in progress');
 const saved=project([...structuredClone(events),{key:'next',user:'resume'},update('done')]);
 expect(saved).toHaveLength(1);
 expect(saved[0]?.card.rows).toEqual([{Item:'Keep',ItemId,Status:'done',Detail:''}]);
});
it('combines sources across blocks, not across turns',()=>{
 const event={key:'s',card:{kind:'sources',title:'Search',rows:[{url:'https://example.org',Stage:'Discovered'}]}};
 const cards=project([event,{...event,key:'s2'},{key:'a',answer:'Claim [1](https://example.org)'},{key:'u',user:'next'},event]);
 expect(cards).toHaveLength(2);
 expect(cards[0]?.card.rows).toHaveLength(1);
 expect(cards[0]?.card.rows[0]?.Claim).toContain('Claim');
 expect(cards[1]?.card.rows[0]?.Citation).toBeUndefined();
});
