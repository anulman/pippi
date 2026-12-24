# Pip

Pip lists registered Pi apps and lets agents suggest them in chat. You choose whether to install an app on this Mac or open it.

## Suggest an app in chat

After creating an app, suggest installation without waiting for a separate request. For a new HTML app, preview it and call `await tools.pippi__host__tools__widget({ widget, icon })`. Use the same widget for later edits.

For `icon`, extract or redraw distinctive artwork from the app, or design an original icon. Pass raw, self-contained SVG starting with `<svg`, not a URL. Keep it within 900 characters. Pi limits the entire JSON proposal to 1,024 characters, including escapes. The tool returns only `{ widget }`. Artwork requires a matching Pippi Host. Omit `icon` to use a monogram.

For the [Meal Plan example](../examples/meal-plan/), create the first week, then call `await tools.pippi__host__tools__propose({ app: "meal.plan.app" })` to suggest Meal Plan. Use the app ID from its plugin. The tool returns the proposed ID, not a report about any device.

The card appears in the calling conversation. Each reader's client checks the session and looks up the app in Pi's list. In Pip, choose **Install on this Mac** and confirm in the native dialog. Choose **Open on this Mac** to open an installed app. In a browser, choose **Open in browser**. Only the client you use acts. The card grants no access to app data.

To turn off suggestions, disable **Suggest an app** in the place's Pip agent tools settings.

## Browse apps

Select Pip in the Pi Roam app switcher to see the other listed apps. Select an app to open a dedicated window. If your browser blocks the popup, the link opens in a new tab or window.

**Export for native installation** downloads a development reference. It contains the app ID and display title, not a server address, session or permission to open the app.

## Help → Chat (development build)

In a connected Pip or installed app, choose **Help → Chat**. The app you’re using opens its own Chat window. Choosing Chat again brings that window forward without switching to Pip. Closing it leaves the app window alone. Pip shows the conversations you can access; an app shows only those started there. Opening an app conversation in Pip does not turn it into a Pip conversation. Older conversations have no recorded origin and keep their existing permissions.

Chat uses Pi’s transcript and composer. Search the sidebar by title. The Root sidebar labels each chat with its origin. The last selection is stored in Pi’s page slot per person and app. If it is no longer active, Chat selects the most recent available chat or creates one. Draft text lives in the window’s private WebKit storage, not on disk after quit.

Use **New chat** for a private chat at the Pi root. Choose the folder control to create one in an eligible project. Pi decides which machine, folder and tools are available there. Coding’s own **New** still opens its normal start screen or add sheet.

Editing an app’s data is different from editing shared plugin source. A session with ordinary coding tools and Work on This device can edit writable source, test it, and use Pi’s plugin apply operation. Confirm who will be affected first. Installing a launcher does not grant Work. For a widget, use Pi’s own read and edit tools when permitted. A viewer cannot turn a denied write into a delegated edit. `pi.send()` goes to the widget’s home session, not Help → Chat, and requires Pi’s Send permission.

On the Pip apps page, a Pi owner can change chat access for participating apps. Automatic access lets a private Pip chat use the creator's delegable editing rights across those apps. An app chat gets that default only in its own app. Ask requires approval instead. A widget does not open an approval prompt automatically. Off disables these defaults and requests, not explicit Pi grants. Removing a Mac launcher doesn't change the policy on the Pi.

The current adapter covers one fixed Global resource per participating plugin. The kind `<plugin>.<resource>` opts in with an agents-only `pippiChat` tick and maps to `<plugin>.app`. The tick must expose only guarded operations. On the server, derive the session from the authenticated caller and the thing from the binding, check `ChatAccess.decide` on each operation, and enforce normal permissions independently. Never accept a session, origin or policy supplied by the model. See [Meal Plan](../examples/meal-plan/) for an example. For custom HTML apps, an owner’s confirmed install also registers the widget on this Pi. Private chats in Pip or the widget app can use `pippi__host__tools__custom` to list, read and edit eligible apps in place. An edit creates a new widget version and keeps the widget ID and shared state. Removing a launcher does not unregister the widget. Standalone widgets still use their own Pi access rules.
