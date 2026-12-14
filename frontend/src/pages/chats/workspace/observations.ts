import { adapt } from './cards';
import type { ToolItem } from '../../../lib/turnBlocks';
import { currentProfile } from '../../../lib/profileScope';

export function observe(item:ToolItem,profile=currentProfile) {
  if (!item.name || !item.result) return null;
  const args = item.arguments as {calls?:{name?:string}[]; command?:string} | null;
  const name = item.name === 'tool_call' && args?.calls?.length === 1 ? args.calls[0]?.name : item.name;
  if (!name || !/^(present_workspace|web_search|web_extract|todo_list|clarify|terminal|mcp__(homelab|opentodo|orbit|kcwed|home_assistant|cloudflare_api)__.*)$/.test(name)) return null;
  if (name === 'terminal' && !/\b(pytest|vitest|jest|npm (run )?test)\b/.test(String(args?.command))) return null;
  const card = item.risk || item.resultTruncated ? null : adapt(item.name,item.result,item.arguments);
  return {key:item.key,card:card && (profile==='default'||card.kind!=='memory') ? {...card,source:card.source??name}:null};
}
