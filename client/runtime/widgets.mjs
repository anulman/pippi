import { LocaleChoice, PI_WORKSPACE, TargetNames, until } from '@earendil-works/pi-roam/v1';
import { WidgetKind } from '@earendil-works/pi-roam/v1/html-widgets';
import { contractBinding } from './binding.mjs';

export async function widgetBindings(ctx, person, app, thing) {
  const params = { things: thing, workspaces: '', at: PI_WORKSPACE };
  const lookup = await ctx.get(TargetNames, params);
  const target = (await until(lookup.things, () => true, ctx)).rows[0];
  if (target?.kind !== WidgetKind.name || target.thing !== thing) throw Error('Widget unavailable');
  const { workspace } = target;
  return [
    contractBinding({ type: LocaleChoice, params: {}, read: ['pick'] }),
    contractBinding({ type: TargetNames, params, admission: {}, read: ['workspaces', 'things'] }),
    contractBinding({
      type: WidgetKind.contract, params: { workspace, thing }, admission: { caller: { kind: 'person', person } },
      read: ['name', 'newest', 'errors', 'widgetState', 'present'], allow: ['frame', 'changeState', 'report', 'send'],
      async mapResult(name, value) {
        if (name !== 'frame') return value;
        const path = `/x/pi.html-widgets/frame/${workspace}/${thing}/${value.version}`;
        if (!value.url.startsWith(`${path}?pi-roam-token=`)) throw Error('Unexpected widget frame');
        const url = await window.pippiHost.registerWidgetFrame(app, value.url);
        return { version: value.version, url };
      },
    }),
  ];
}
