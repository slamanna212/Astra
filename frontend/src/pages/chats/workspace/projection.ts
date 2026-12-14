import { buildLiveBlocks, type TurnBlock, type TranscriptEntry } from '../../../lib/turnBlocks';
import type { LiveTurn } from '../../../lib/liveTurn';
import { createContext } from 'react';
import { observe } from './observations';
import { project, type Event } from './timeline';
import type { Card } from './cards';

export const ProjectionScope = createContext<string | null>(null);

function collect(events:Event[],key:string,block:TurnBlock) {
  if (block.kind==='text' && !/^(c-|live-c-)/.test(block.key)) events.push({key,answer:block.text});
  if (block.kind!=='activity') return;
  for (const item of block.items) {
    if (item.kind!=='tool'  || !['web_search','web_extract','present_workspace','todo_list','tool_call'].includes(item.name??'')) continue;
    const card=observe(item)?.card;
    if (card && (card.kind==='sources'||card.kind==='tracker')) events.push({key,card});
  }
}

export type ArtifactEvent = {at:number} & (
  | {kind:'artifact.saved';revision:string}
  | {kind:'artifact.failed';revision:null}
);

// Events arrive oldest first. Don't attach captures outside the loaded message window.
export function historyEvents(entries:TranscriptEntry[], artifacts:ArtifactEvent[]=[], through=0) {
  let cursor = 0;
  let owner = '';
  function drain(end:number) {
    while (cursor < artifacts.length && artifacts[cursor]!.at < end) {
      const event = artifacts[cursor++]!;
      if (!owner) continue;
      if (event.kind==='artifact.failed') events.push({key:owner,report:'failed'});
      if (event.kind==='artifact.saved' && /^[a-f0-9]{32}$/.test(event.revision)) {
        events.push({key:owner,report:event.revision});
      }
    }
  }
  const events:Event[]=[];
  for (const entry of entries) {
    if (entry.kind==='block') collect(events,entry.key,entry.block);
    else if (entry.message.role==='user') {
      drain(Math.min(through,entry.message.timestamp));
      owner=entry.key;
      const content=entry.message.content;
      const user=typeof content==='string'?content:content?.map(part=>part.text??'').join('\n')??'';
      events.push({key:entry.key,user});
    }
  }
  drain(through);
  return events;
}

export function projections(history:Event[],turn:LiveTurn|null,leading:TurnBlock|null,evidence?:Map<string,Card>) {
  const events=history.slice();
  if (turn) {
    // History can catch up before the optimistic row retires on reconnect.
    const savedUser = history.findLast(event => event.user !== undefined);
    if (turn.userText && turn.userText !== savedUser?.user) {
      events.push({key:'live-turn',user:turn.userText});
    }
    for (const block of buildLiveBlocks(turn)) collect(events,'live-turn',block);
  }
  const cards = new Map<string,Card[]>();
  for (const {key,card} of project(events,evidence)) {
    const target=key===leading?.key?'live-turn':key;
    const list=cards.get(target)??[];
    list.push(card);cards.set(target,list);
  }
  return cards;
}
