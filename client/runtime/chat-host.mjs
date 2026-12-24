import {
  allow, BACKGROUND_CONTEXT, constant, createHost, deny, LocaleChoice, Me, memoryLinkPair, MyMarks,
  Server, Session, ThingsList, untilAborted, WebScripts,
} from '@earendil-works/pi-roam/v1';
import { ModelProviderModels } from 'pi:model-picker';
import { mirror, projection } from './host.mjs';

function modelPicker(host, client, SessionModels, workspace) {
  host.serve(ModelProviderModels, (params, _, _admitted, self) => {
    const provider = self.open(
      ctx => client.get(ModelProviderModels, params, ctx, { follow: [] }),
      ref => ref.release(),
    );
    const follow = member => mirror(self, () => provider.value[member]);
    return { providerName: follow('providerName'), refreshedAt: follow('refreshedAt'), defined: constant(''), models: follow('models') };
  }, {
    admit({ provider }, _, self) {
      const offered = self.get(SessionModels, { workspace, agents: 'own' });
      return self.derive([offered.listed], ([list]) => list.rows.some(row => row.provider === provider)
        ? allow({}) : deny('Provider not offered here'));
    },
  });
}

export async function chatHost(client, sdk, extras, person, params, context, failed) {
  const { session, conversation } = params;
  context.abortSignal.throwIfAborted();
  const principal = { kind: 'chat' };
  const onError = error => { if (error.kind !== 'unbound_long') failed(); };
  const server = createHost({ address: Server(), principal, onError });
  const worker = createHost({ address: Session({ session }), principal, onError });
  const { bind, load, release } = projection(client, context, 'pip.chat', failed, context);
  void untilAborted(context).then(() => Promise.allSettled([
    server.close(BACKGROUND_CONTEXT), worker.close(BACKGROUND_CONTEXT),
  ])).then(release);

  server.route(Session, {
    authorize: (_, address) => address.params.session === session,
    async resolve(_, ctx) {
      const [up, down] = memoryLinkPair();
      worker.connect(up, { principal, trusted: true }, ctx);
      return { link: down, principal, trusted: true };
    },
  }, context);
  const list = await bind(ThingsList, { workspace: session, kind: sdk.AgentKind.name, from: '' }, { admission: {} });
  const own = list.ref.list.value.rows.at(-1);
  if (own?.from !== null) throw Error('Session agent unavailable');
  const optionalTicks = ['read', 'send', 'stop', 'configure'];
  await Promise.all([
    load(server, [
      bind(Me, {}), bind(LocaleChoice, {}), bind(WebScripts, {}), list,
      bind(MyMarks, {}, {
        admission: { person }, allow: ['set'],
        permits: (_, mark) => mark.workspace === session && mark.row === session && mark.mark === sdk.ReadAt.name,
      }),
      bind(sdk.AgentKind.contract, { workspace: session, thing: own.thing }, {
        admission: { caller: { kind: 'person', person } }, optionalTicks,
        allow: ['setModel'], permits: (_, input) => input.conversation === conversation,
      }),
      bind(sdk.ConversationChoice, params, { admission: {} }),
      bind(sdk.SessionPresence, { session }, { admission: {} }),
      bind(extras.SessionModels, { workspace: session, agents: 'own' }, { admission: {} }),
    ], host => modelPicker(host, client, extras.SessionModels, session)),
    load(worker, [
      bind(sdk.AgentConversation, params, {
        admission: {}, optionalTicks,
        allow: ['entries', 'image', 'submit', 'withdraw', 'take', 'abort', 'compact', 'cancelCompaction'],
      }),
      ...(extras?.Mentions ? [bind(extras.Mentions, params, { admission: {}, optionalTicks: ['send'], allow: ['check'] })] : []),
    ]),
  ]);
  context.abortSignal.throwIfAborted();
  const [page, local] = memoryLinkPair();
  server.accept(local, { principal }, context);
  return page;
}
