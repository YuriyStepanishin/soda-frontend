import { Execution } from './Execution';
import { PlanEditor } from './PlanEditor';

export { ExecutionTable } from './ExecutionTable';

export default function LaskaPlanTargets({ canEdit, execution }: { canEdit: boolean; execution: boolean }) {
  return execution ? <Execution /> : <PlanEditor canEdit={canEdit} />;
}
