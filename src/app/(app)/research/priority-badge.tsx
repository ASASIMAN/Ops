import { PRIORITY_LABEL, type Priority } from "@/lib/research/options";
import { FlagIcon } from "./rd-icons";

/** Yellow flag = normal, red flag = urgent - the same flags as the form's priority toggle. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span className="rd-priority-badge" data-priority={priority}>
      <FlagIcon />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}
