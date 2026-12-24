import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { Chat } from "./chat.ts";

export function NewChat({ app, title, projectTitle, className, disabled, onCreate }: {
  app: string; title: string; projectTitle: string; className?: string; disabled?: boolean; onCreate(project?: WorkspaceId): void;
}) {
  const hold = useHeld(Chat, { app: "" }, ["projects"]);
  const projects = hold.kind === "ready" ? hold.held.data.projects : [];
  const label = `${projectTitle} · ${title}`;
  return <>
    <button type="button" className={className} disabled={disabled} title={title} aria-label={title}
      data-pippi-new={app} onClick={() => onCreate()}>+</button>
    {projects.length > 0 && <select className={className} title={label} aria-label={label} disabled={disabled}
      data-pippi-project={app} value="" style={{ width: 22, background: "transparent", color: "inherit", border: 0 }}
      onChange={event => {
        const project = projects.find(row => row.id === event.currentTarget.value);
        if (project) onCreate(project.id);
      }}>
      <option disabled value="">{projectTitle}</option>
      {projects.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select>}
  </>;
}
