import { describeCondition, groupLabel, isConditionGroup, type HomeKitCondition } from './conditions';

/**
 * An automation's conditions as they combine: the list is all-of, and a group
 * says "Any of" / "None of" / "All of" over its indented parts. Read only —
 * the editor's own rows edit the plain all-of case.
 */
export function ConditionTree({ conditions, testId }: { conditions: HomeKitCondition[]; testId?: string }) {
  return (
    <ul className="space-y-1" data-testid={testId}>
      {conditions.map((condition, i) => <ConditionNode key={i} condition={condition} />)}
    </ul>
  );
}

function ConditionNode({ condition }: { condition: HomeKitCondition }) {
  if (isConditionGroup(condition)) {
    return (
      <li data-testid="condition-group" data-operator={condition.operator}>
        <span className="text-xs font-semibold text-muted-foreground">{groupLabel(condition.operator)}</span>
        <div className="mt-1 ml-1 border-l-2 border-border/70 pl-3">
          <ConditionTree conditions={condition.conditions ?? []} />
        </div>
      </li>
    );
  }
  return <li className="text-sm break-words">{describeCondition(condition)}</li>;
}
