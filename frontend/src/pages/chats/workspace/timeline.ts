import type { Card, Row } from './cards';
import { submitted } from './selection';
import { mergeResearch } from './research';

export type Event = {key:string; user?:string; answer?:string; report?:string; card?:Card};
export type Placement = {key:string; card:Card};

// Pure projection: the user message owns scope; tool updates can only change status.
export function project(events: Event[], evidence?: Map<string,Card>): Placement[] {
  const output: Placement[] = [];
  const items = new Map<string,Row>();
  let research: Card[] = [], answer = '', anchor = '';
  let report: string | undefined;
  const answers = new Set<string>();
  function flush() {
    if (research.length) {
      const card = mergeResearch(research, answer);
      if (card) {
        if (report) card.report = report;
        output.push({key:anchor,card});
        for (const key of answers) evidence?.set(key,card);
      }
    }
    answers.clear(); report = undefined;
    research = []; answer = ''; anchor = '';
  }
  for (const {key,user,card,answer:text,report:receipt} of events) {
    if (user !== undefined) {
      flush();
      const scope = submitted(user);
      if (scope) {
        output.push({key, card:scope});
        for (const row of scope.rows) items.set(row.ItemId!,row);
      }
    }
    if (receipt) report = receipt;
    if (text) { answers.add(key); answer += text + '\n'; }
    if (card?.kind === 'sources') { anchor ||= key; research.push(card); }
    if (card?.kind === 'tracker') {
      let matched = false;
      for (const update of card.rows) {
        const row = items.get(update.ItemId ?? '');
        if (row) {
          matched = true;
          if (['done','in progress','open'].includes(update.Status ?? '')) row.Status = update.Status!;
        }
      }
      if (!matched) output.push({key,card});
    }
  }
  flush();
  return output;
}
