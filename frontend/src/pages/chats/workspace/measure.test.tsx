import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '../../../test/render';
import { TurnChoices,WorkspaceResults,WorkspaceScope } from './Workspace';
import type { ToolItem } from '../../../lib/turnBlocks';
import { counts } from './measure';

it('counts eligible, rejected, mounted and interacted cards once across history remounts per profile',()=>{
 const item:ToolItem={kind:'tool',key:'one',name:'present_workspace',status:'done',arguments:{},argumentsTruncated:false,preview:'',duration:0,risk:false,resultTruncated:false,subagents:[],timestamp:null,result:JSON.stringify({astra_workspace:1,kind:'plan',title:'Private sample',rows:[{Step:'Check'}]})};
 const block={kind:'activity' as const,key:'a',items:[item,{...item,key:'two',risk:true}]};
 // A plan is counted where it was made and rendered after the turn's text, as AssistantBlockRow does.
 const show=()=>render(<WorkspaceScope append={vi.fn()}><WorkspaceResults block={block} /><TurnChoices blocks={[block]} /></WorkspaceScope>);
 show().unmount();show();fireEvent.click(screen.getByLabelText('Select row 1'));
 expect(counts()).toEqual({eligible:2,rejected:1,rendered:1,interacted:1});
 expect(counts('other').eligible).toBe(0);
 expect(JSON.stringify(localStorage)).not.toContain('Private sample');
});
