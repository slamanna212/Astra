import type { ChatModelOption } from '../../api/chat';
import type { ModelGroup } from './ComposerPickers';

export function groupModels(models: ChatModelOption[], providerOrder: string[]): ModelGroup[] {
  const byProvider = new Map<string, ChatModelOption[]>();
  const other: ChatModelOption[] = [];
  for (const option of models) {
    if (option.provider) {
      if (!byProvider.has(option.provider)) byProvider.set(option.provider, []);
      byProvider.get(option.provider)!.push(option);
    } else {
      other.push(option);
    }
  }
  const groups: ModelGroup[] = [];
  for (const provider of providerOrder) {
    const group = byProvider.get(provider);
    if (group?.length) {
      groups.push({ provider, models: group });
      byProvider.delete(provider);
    }
  }
  for (const [provider, group] of byProvider) groups.push({ provider, models: group });
  if (other.length) groups.push({ provider: null, models: other });
  return groups;
}
