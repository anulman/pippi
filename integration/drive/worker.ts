import { defineFacet } from '@earendil-works/pi-roam/v1';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-roam/v1/worker';
import { thingHarness } from '@earendil-works/pi-roam/v1/worker/harness';
import { ModelProviderCode } from '@earendil-works/pi-roam/v1/worker/providers';
import { FAUX_PROVIDER, FauxModelProvider, SCRIPT_ENV } from './contract.ts';

const reply = (text: string) => fauxAssistantMessage(`**Scripted demo** · ${text}`);
const call = (code: string) => fauxAssistantMessage([fauxToolCall('codemode', { code })], { stopReason: 'toolUse' });

function answer(request: string, [first, second]: string[], [week, proposal]: string[]) {
  if (request === first) {
    if (week === undefined) return call('return await tools.meal__plan__week__create({menu: [{day: "Tuesday", dinner: "Bean tacos"}], shopping: ["Beans", "Limes"]})');
    if (!['Bean tacos', 'Beans', 'Limes'].every(value => week.includes(value))) {
      return reply('I couldn’t confirm the dinner and groceries. Open Meal Plan to check the week.');
    }
    if (proposal === undefined) return call('return await tools.pippi__host__tools__propose({app: "meal.plan.app"})');
    if (!proposal.includes('meal.plan.app')) return reply('The plan is ready, but I couldn’t confirm the app suggestion.');
    return reply('Tuesday is taco night! I put **Bean tacos** on the menu and added **Beans** and **Limes** to your shopping list. Choose **Install on this Mac** above to review the suggestion.');
  }
  if (request === second) {
    if (week === undefined) return call('return await tools.meal__plan__week__update({edits: [{kind: "meal", day: "Tuesday", previous: "Bean tacos", dinner: "Lentil curry"}, {kind: "add", item: "Lentils"}]})');
    if (!week.includes('Lentil curry') || !week.includes('Lentils')) return reply('I couldn’t confirm the change. Check Tuesday in Meal Plan.');
    return reply('Tuesday is now **Lentil curry**. I added **Lentils** to your shopping list. Open Meal Plan to see the change and check off groceries as you shop.');
  }
  return reply(`I can show you how to plan a dinner and change it. Try these requests in order:\n\n1. ${first}\n2. ${second}`);
}

export default defineFacet((_host, self) => {
  thingHarness(self, FauxModelProvider);
  self.contribute(ModelProviderCode, [{
    kind: FauxModelProvider.name,
    load: async () => {
      const faux = fauxProvider({ provider: FAUX_PROVIDER });
      return {
        ...faux.provider,
        streamSimple(model, context, options) {
          const prompts = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '[]');
          const messages = context.messages;
          const start = messages.findLastIndex(message => message.role === 'user');
          const user = messages[start];
          const input = user?.role !== 'user' ? '' : typeof user.content === 'string' ? user.content :
            user.content.map(part => part.type === 'text' ? part.text : '').join('');
          const request = input.replace(/^<sender kind="person" [^>]*\/>/, '').trim();
          const results = messages.slice(start + 1).filter(message => message.role === 'toolResult');
          const output = results.map(message => message.content.map(part => part.type === 'text' ? part.text : '').join(''));
          faux.setResponses([results.some(result => result.isError)
            ? reply('I couldn’t finish that step. Check the tool result above.')
            : answer(request, prompts, output)]);
          return faux.provider.streamSimple(model, context, options);
        },
      };
    },
  }]);
});
