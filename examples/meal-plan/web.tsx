import { type ReactNode, useState } from "react";
import { defineFacet, PI_WORKSPACE, type PiRoamPrincipal, type Static, Translations } from "@earendil-works/pi-roam/v1";
import {
  plugin, appView, CalendarMonthIcon, CloseIcon, EditIcon, requestForm, type RequestFormProps, type ThingViewProps, thingPage,
  useAction, useHeld, useHost, useMessages, useThing, useThings, useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import {
  AccessRequest, AppScopes, pippiHost, approveAccess, mealScope, days, dinnerLimit, type Edit, itemLimit, messages, Week, WeekLink, type WeekState,
} from "./contract.ts";
import { MealApp, meals } from "./plugin.ts";
import "./style.css";

type BoardProps = Pick<ThingViewProps<typeof Week, ["week"]>, "held">;
type Plan = NonNullable<WeekState["plan"]>;

const InstallControl = plugin(pippiHost.name).component<{
  id: string;
  children(action: "install" | "open", button: (content: ReactNode, className?: string) => ReactNode, failed: boolean): ReactNode;
}>("install-control");

function Installed() {
  const { t } = useMessages(messages);
  return <small className="mp-installed">{t("installed")}</small>;
}

function MacControl() {
  const { t } = useMessages(messages);
  return <InstallControl id={MealApp}>{(action, button, failed) => <div className="mp-mac">
    {action === "open" && <Installed />}
    {button(<><CalendarMonthIcon />{t(action)}</>)}
    {failed && <small role="alert">{t("failed")}</small>}
  </div>}</InstallControl>;
}

type AccessProps = RequestFormProps<Static<typeof AccessRequest.input>, Static<typeof AccessRequest.answer>>;

function AccessDescription({ input }: Pick<AccessProps, "input">) {
  const { t } = useMessages(messages);
  return t(input.access === "edit" ? "accessEdit" : "accessRead");
}

function AccessForm(form: AccessProps) {
  return form.canAnswer ? <AccessActions {...form} /> : null;
}

function AccessActions(form: AccessProps) {
  const { t } = useMessages(messages);
  const host = useHost<PiRoamPrincipal>();
  const action = useAction();
  const pi = useWorkspace(PI_WORKSPACE, []);
  const weeks = useThings(PI_WORKSPACE, { kind: Week, from: "here" });
  if (pi.kind === "loading" || weeks.kind === "loading") return null;
  const canShare = form.session === form.workspace && pi.kind === "ready" && pi.held.can.share &&
    weeks.kind === "ready" && weeks.rows.some(row => row.shares);
  const pending = action.pending || form.pending;
  return <div className="mp-access">
    <p>{t(canShare ? "effects" : "unavailable")}</p>
    {(form.failed || action.error) && <p role="alert">{t("replyFailed")}</p>}
    <div>
      <button type="button" disabled={pending} onClick={() => void form.decline()}>{t("decline")}</button>
      {canShare && <button type="button" disabled={pending} onClick={() =>
        action.run(context => host.root(ctx => approveAccess(form.request, ctx), context))}>
        {t(form.input.access === "edit" ? "allowEdit" : "allowRead")}
      </button>}
    </div>
  </div>;
}

function MealPlanApp() {
  const { t } = useMessages(messages);
  const link = useHeld(WeekLink, {}, ["thing"]);
  const thing = link.kind === "ready" ? link.held.data.thing : undefined;
  const pi = useWorkspace(thing ? PI_WORKSPACE : undefined, ["info"]);
  const workspace = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
  const board = useThing(Week, workspace ?? PI_WORKSPACE, workspace ? thing ?? undefined : undefined, ["week"]);
  if (thing === null) return <p className="meal-plan">{t("access")}</p>;
  for (const hold of [link, pi, board]) {
    if (hold.kind === "failed") return <p role="alert">{hold.error}</p>;
    if (hold.kind === "unavailable") return <p className="meal-plan">{t("access")}</p>;
  }
  if (board.kind !== "ready") return <p className="meal-plan" role="status">{t("loading")}</p>;
  return <Board held={board.held} />;
}

function Board({ held }: BoardProps) {
  const { t } = useMessages(messages);
  const { plan } = held.data.week;
  const write = held.can.write;
  const action = useAction(held);
  return <div className="meal-plan">
    <div className="mp-page">
      <header>
        <div><h1>{t("title")}</h1><span>{t(write ? "shared" : "viewOnly")}</span></div>
        <MacControl />
      </header>
      {!plan ? <section className="mp-start">
        <CalendarMonthIcon />
        <p>{t(write ? "intro" : "empty")}</p>
        {write && <button disabled={action.pending} onClick={() => action.run(ctx => write.create({}, ctx))}>
          {t("start")}
        </button>}
        {action.error && <p role="alert">{action.error}</p>}
      </section> : <div className="mp-panels" key={write ? "edit" : "read"}>
        <section>
          <h2>{t("menu")} <span>{t("outOf", plan.menu.length, days.length)}</span></h2>
          {days.map(day => <Dinner key={day} held={held} day={day}
            dinner={plan.menu.find(row => row.day === day)?.dinner ?? ""} />)}
        </section>
        <Shopping held={held} shopping={plan.shopping} />
      </div>}
    </div>
  </div>;
}

function Dinner({ held, day, dinner }: BoardProps & { day: typeof days[number]; dinner: string }) {
  const { t } = useMessages(messages);
  const action = useAction(held);
  const [draft, setDraft] = useState<{ previous: string; text: string }>();
  const write = held.can.write;
  const dayName = t(day);
  const label = t("edit", dayName);
  const text = dinner || t(write ? "addMeal" : "noMeal");
  return <div className="mp-day">
    <strong>{dayName}</strong>
    {!write ? <span>{text}</span> : draft ? <form onSubmit={async event => {
      event.preventDefault();
      const edit: Edit = { kind: "meal", day, dinner: draft.text, previous: draft.previous };
      const result = await action.run(ctx => write.update({ edits: [edit] }, ctx));
      if (result.kind === "done") setDraft(undefined);
    }}>
      <input autoFocus aria-label={label} value={draft.text} maxLength={dinnerLimit} disabled={action.pending}
        onChange={event => setDraft({ ...draft, text: event.currentTarget.value })}
        onKeyDown={event => { if (event.key === "Escape") setDraft(undefined); }} />
      <button disabled={action.pending}>{t("save")}</button>
      <button className="mp-plain" type="button" disabled={action.pending} onClick={() => setDraft(undefined)}>
        {t("cancel")}
      </button>
      {action.error && <p role="alert">{action.error}</p>}
    </form> : <button className="mp-edit" aria-label={`${label}: ${text}`} data-empty={!dinner}
      onClick={() => setDraft({ previous: dinner, text: dinner })}>
      {text} <EditIcon />
    </button>}
  </div>;
}

function Shopping({ held, shopping }: BoardProps & Pick<Plan, "shopping">) {
  const { t } = useMessages(messages);
  const action = useAction(held);
  const [draft, setDraft] = useState("");
  const write = held.can.write;
  const packed = shopping.filter(row => row.checked).length;
  const update = (edit: Edit) => write && action.run(ctx => write.update({ edits: [edit] }, ctx));
  return <section>
    <h2>{t("shopping")} <span aria-live="polite">{t("outOf", packed, shopping.length)}</span></h2>
    {write && <form onSubmit={async event => {
      event.preventDefault();
      if (!draft.trim()) return;
      const result = await update({ kind: "add", item: draft });
      if (result?.kind === "done") setDraft("");
    }}>
      <input placeholder={t("item")} aria-label={t("item")} value={draft} maxLength={itemLimit}
        onChange={event => setDraft(event.currentTarget.value)} readOnly={action.pending} />
      <button disabled={action.pending || !draft.trim()}>{t("add")}</button>
    </form>}
    {action.error && <p role="alert">{action.error}</p>}
    {!shopping.length ? <p>{t("groceries")}</p> : <>
      <progress value={packed} max={shopping.length} aria-label={t("shopping")} />
      {packed === shopping.length && <p>{t("allSet")}</p>}
      <ul>{shopping.map(({ item, checked }) => <li key={item}>
        <label>
          <input type="checkbox" disabled={!write || action.pending} checked={checked}
            onChange={() => update({ kind: "check", item, checked: !checked })} />
          <span>{item}</span>
        </label>
        {write && <button className="mp-plain" aria-label={t("remove", item)} disabled={action.pending}
          onClick={() => update({ kind: "remove", item })}><CloseIcon /></button>}
      </li>)}</ul>
    </>}
  </section>;
}

export default defineFacet((_host, self) => {
  self.contribute(AppScopes, [mealScope]);
  self.contribute(Translations, messages.translations);
  const title = messages.message("title");
  requestForm(self, AccessRequest, AccessForm, { title, icon: CalendarMonthIcon, description: AccessDescription });
  appView(self, { id: MealApp, title, icon: CalendarMonthIcon, component: MealPlanApp });
  const device = () => (window as Window & { pippiInstall?: {
    snapshot(id: string): string;
    act(id: string, action: "install" | "open"): Promise<void>;
  } }).pippiInstall;
  self.contribute(CodingRailRows, [{
    kind: Week.name,
    icon: () => <span data-pippi-icon={MealApp}><CalendarMonthIcon /></span>,
    mark: () => <InstallControl id={MealApp}>{action => action === "open" && <Installed />}</InstallControl>,
    actions: (["install", "open"] as const).map(action => ({
      id: `meal.plan.${action}`, title: messages.message(action), order: 75,
      appliesTo: (row: RailRow) => row.kind === "thing" && row.letIn && device()?.snapshot(MealApp) === action,
      run: async () => { await device()?.act(MealApp, action); },
    })),
  }]);
  thingPage(self, Week, {
    settings: { component: MacControl },
    title, icon: CalendarMonthIcon,
    views: [{ id: meals.view("menu"), title, area: "main", read: ["week"], component: Board }],
  });
});
