import { Icon } from "@/components/ui/Icon";
import { useAppStore } from "@/state/store";

/** Real app activity log: project opens, file writes, terminal runs, errors. */
export function OutputPanel() {
  const output = useAppStore((state) => state.output);

  if (output.length === 0) {
    return (
      <div className="empty-state">
        <span className="empty-state__icon">
          <Icon name="box" size={22} />
        </span>
        <span className="empty-state__title">Nothing logged yet</span>
        <span>App events appear here as you open projects, edit and save files.</span>
      </div>
    );
  }

  return (
    <div className="output-list">
      {output.map((line) => (
        <div className="output-row" key={line.id}>
          <span className="output-row__time">{line.time}</span>
          <span className={`output-row__level output-row__level--${line.level}`}>
            {line.level}
          </span>
          <span className="output-row__message">{line.message}</span>
        </div>
      ))}
    </div>
  );
}
