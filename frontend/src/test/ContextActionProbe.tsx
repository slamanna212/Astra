import { usePageContextAction } from '../layout/contextAction';

/** Renders the header context action a page registered, so page tests can click it. */
export function ContextActionProbe() {
  const action = usePageContextAction();
  if (!action) return null;
  return (
    <button type="button" onClick={action.onClick} disabled={action.disabled}>
      {action.label}
    </button>
  );
}
