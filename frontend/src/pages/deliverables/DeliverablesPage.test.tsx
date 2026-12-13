import {fireEvent, screen} from '@testing-library/react';
import {it, expect, vi, afterEach} from 'vitest';
import {render,jsonResponse} from '../../test/render';
import DeliverablesPage from './DeliverablesPage';

afterEach(()=>{vi.unstubAllGlobals()});
it('shows escaped revision and scoped links',async()=>{
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>jsonResponse(url.endsWith('/id')?{text:'<script>unsafe</script>'}:[{id:'id',path:'test.md',version:1,session:'s1',task:'t1'}])));
 render(<DeliverablesPage/>);
 expect(await screen.findByText('<script>unsafe</script>')).toBeVisible();
 expect(screen.getByText('Session s1')).toHaveAttribute('href','/chats/s1');
 expect(screen.getByText('Download')).toHaveAttribute('href','/api/profiles/default/deliverables/id/download');
});
it('invalidates on edits and submits exact reviewed IDs',async()=>{
 const decision={id:'key',sha:'b'.repeat(40),base_sha:'a'.repeat(40)};
 const fetcher=vi.fn(async(url:string,_init?:RequestInit):Promise<Response>=>jsonResponse(url.endsWith('/diff')?{...decision,diff:'+real'}:url.endsWith('/history') && fetcher.mock.calls.some(([path])=>path.endsWith('/approve'))?[{...decision,proposal:{title:'Title',repo:'demo'},url:'https://github.com/slamanna212/demo/pull/7'}]:[]));
 vi.stubGlobal('fetch',fetcher);
 render(<DeliverablesPage/>);
 fireEvent.click(screen.getByText('GitHub review'));
 for(const [label,value] of [['Repository','slamanna212/demo'],['Head branch','feature'],['PR title','Title']] as const)fireEvent.change(screen.getByLabelText(label),{target:{value}});
 fireEvent.click(screen.getByText('Load diff'));
 expect(await screen.findByText('+real')).toBeVisible();
 fireEvent.change(screen.getByLabelText('PR title'),{target:{value:'Edited'}});
 expect(screen.queryByText('+real')).toBeNull();
 fireEvent.click(screen.getByText('Load diff'));
 fireEvent.click(await screen.findByText('Approve and create PR'));
 expect(await screen.findByText('View PR')).toBeVisible();
 expect(JSON.parse(String(fetcher.mock.calls.find(([url])=>url.endsWith('/approve'))?.[1]?.body))).toEqual(decision);
});
