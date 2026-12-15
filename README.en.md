# DSH WebDesk

[简体中文](./README.md) · [Measurements and design notes (Chinese)](./docs/desktop-review.md) · [MIT](./LICENSE)

DSH WebDesk brings the DeepSeek Harness Web UI into a dedicated Windows desktop window. Launch from the Start menu to keep the terminal hidden. Closing the window releases WebView2 by default while dsh continues running tasks and sending notifications.

**AI disclosure** — AI generates the project code. The user provides the ideas and reviews the code.

## Installation and upgrade

Use Windows 10 or 11 x64, the WebView2 Runtime, the 64-bit .NET Framework compiler and a global installation of `@deepseek-ai/dsh`. WebDesk requires Node.js 20 or later. Your Node.js version must also satisfy DSH's requirements. For example, DSH 0.3.0-rc.2 requires `^24.22.3 || >=26.13.1`. The first build verifies the WebView2 SDK files and downloads a pinned version from NuGet if needed.

WebDesk 2.6.1 was tested with DSH 0.3.0-rc.2. DSH 0.2.2-rc.5 was last tested with WebDesk 2.6.0. Save your work, let tasks finish and exit the tray before upgrading. Restart the backend and tray to load the update. Pins, window sizes and notification preferences are preserved.

The [GitHub repository](https://github.com/sunclxxx/dsh-webdesk), package and CLI use the name `dsh-webdesk`.

```powershell
dsh plugin --profile web add github:sunclxxx/dsh-webdesk
```

### Upgrading from an earlier name

Finish pending tasks and quit the old tray and web service. Remove the installed package for your version, then run the installation command above.

| Installed version | Remove the old package |
| --- | --- |
| DSH Desk 2.0.0 | `dsh plugin --profile web remove dsh-desk` |
| DSH Lite 1.x | `dsh plugin --profile web remove dsh-lite` |

Start menu, desktop and sign-in shortcuts keep the **DeepSeek Harness** name. The shortcuts, taskbar, window, tray and notifications use the full pixel whale icon. The WebDesk settings entry shows just the whale in the menu text color. The plugin remains **DSH WebDesk**. WebDesk preserves same-name shortcuts belonging to other applications and reports a conflict.

To update both the Start menu and login shortcuts, run `.\node_modules\.bin\dsh-webdesk.cmd install-shortcuts` from the web profile directory. Append `--desktop` to create or update the desktop shortcut too. Use the settings page if you only want one shortcut.

WebDesk inherits previous settings if no new settings exist. It leaves custom icon files intact and displays the built-in pixel whale. The default web profile can reuse the original browser folder. Save important drafts from custom profiles first, since the old release could share browser storage between profiles.

## Using WebDesk

1. Run `dsh web` once. Under **Settings → DSH WebDesk**, enable **Start Menu Shortcut** and optionally **Launch at login**.
2. To work without a terminal, finish pending tasks, stop this manual session and launch **DeepSeek Harness** from the Start menu. The log terminal opens only on request.
3. To keep using an active local server, choose **Open in DSH WebDesk** in the browser settings. The terminal still owns the service, so keep it running. Save unsent input before closing the browser tab. Browsers and WebView2 use separate local storage.

| Action | Result |
| --- | --- |
| Double-click the tray or launch WebDesk again | Restore the existing instance |
| Close the main window with **Release the WebView on close** enabled | Release the main WebView and keep visible or minimized settings windows open |
| Turn that option off | Hide the window and try to suspend the page for a quicker return |
| Save your edits and select **休眠界面** | Close both the main and settings windows while dsh, tasks and notifications keep running |
| Select **休眠界面**, then double-click the tray icon | Rebuild the window without restarting tasks |
| Allow or reject a supported request in a notification | Wait for a matching acknowledgment. Check the conversation if the result is uncertain |
| Select **退出** or **断开并退出** | Stop only a backend started by WebDesk. A terminal-owned service stays online |

### Window size and tray visibility

The first main window uses a **16∶9** frame, up to 1280 × 720 at 100% scale. Resize it freely. The main and standalone settings windows remember their own size, position and maximized state. A smaller work area temporarily constrains the window while preserving the preferred rectangle.

Under **Settings → DSH WebDesk → Tray visibility**, choose service status, task counts, pending count, task and approval list, total memory, per-process memory and the plugins menu independently. All seven are visible by default. The tooltip follows the visibility settings. Hiding tasks leaves notifications and shutdown checks active.

At 100% scaling the tray menu is 216 pixels wide. The plugins submenu uses the longest pinned name to set its width between 176 and 216 pixels. Switches and gears stay aligned across pages. Longer names end in an ellipsis.

The single-column footer always retains release, restart, logs and exit. When a terminal owns the backend the restart action is disabled and exit only disconnects. Double-clicking the tray restores an existing window or creates a new one if it was released.

The browser memory total covers WebView2 processes shared by the main window and standalone settings. **休眠界面** remains available with just a settings window open. Hidden settings windows are released automatically unless minimized. The tray reports **前端已休眠** once both windows have closed. The command `dsh-webdesk release` has the same effect as the tray action.

Use **Tab / Shift + Tab** to move between enabled actions, **Home / End** to jump to the first or last, and **Enter / Space** to activate. Use the arrow keys to expand Plugins and move between a name, switch and gear. **Esc** returns to the parent menu.

### Live tray readings

Hover for the task count, pending prompts and private bytes. Right-click for the session and job counts, plus memory used by the backend, its helpers, WebView2 and the tray. Tasks include running sessions and jobs that are running or stopping. Approvals and questions are shown separately. The backend stays online when idle.

Task events update the counts immediately, with a three-second reconciliation interval. Private bytes are sampled every six seconds, immediately on opening the menu and every two seconds while it stays open. With only per-process memory enabled, sampling runs while the menu is open. Hiding both memory options stops sampling. A ≥ prefix indicates a lower bound, including when children of a terminal-owned service cannot be attributed. Private bytes measure committed private memory.

Silent start can apply only at login, always, or never. In always-silent mode, double-click the tray icon after startup to show the window. The native menu is in Chinese. The settings page and some notifications follow the DSH language preference. External pages open in the default browser.

WebDesk connects to a local loopback service running the plugin via a Windows named pipe. Start menu launches look for the configured port, profile and `DSH_HOME`. Use **Open in DSH WebDesk** from the relevant web session when the port differs. A tray already running for this profile will be activated. Check the port if WebDesk cannot confirm that the current session was attached. An independent launch can use another port when an unrelated program occupies the configured port.

### Tray shortcuts

One **插件** (Plugins) row opens a flyout with up to eight pins per page. Nothing is pinned by default. Upgrading keeps your pins. Starting with 2.5.0, each switch to the left of a gear controls the **whole bundle** in DSH Plugin Manager. Previous bindings to individual settings are ignored.

1. Hover over **插件** and select **添加插件…** or **管理插件…**. Alternatively, use **Settings → DSH WebDesk → Tray shortcuts → Manage**.
2. Search by name or ID and select **Pin**. Use the arrows to reorder entries. Removing a pin leaves the plugin running. Hiding the menu keeps all pins.
3. Click a name or gear in the flyout for a standalone page. The workspace and the DSH settings panel stay closed if they were closed. Save before switching pages. Closing the page releases its WebView2 control.
4. Hover over the switch to check the bundle name. Click to enable or disable it without loading a WebView. Pins for the same bundle update together. Disabled bundles stay pinned so you can re-enable them and reopen settings. WebDesk tells you if DSH requires a restart.
5. A switch with dots is syncing. A dash indicates an unavailable switch. When the page and package IDs differ, select the corresponding bundle in **管理插件…**. Read-only, missing or unsupported bundles cannot be toggled.

Disabling a bundle can interrupt active work. DSH has no common signal for current plugin use, so the switch acts immediately. Save your work first.

If another window on the same service has changed your pins, the manager shows the updated list. Review it and retry your edit. If quick forms fail to load, choose **Retry**. Standalone settings pages remain available.

Supported DSH contributions include settings sections, built-in plugin pages, bundle and row configuration pages, and labeled preferences in General and its groups. Public live forms can also provide top-level booleans and fixed choices when DSH permits form generation. Switches use DSH Plugin Manager. Plugins need no WebDesk-specific integration. WebDesk never edits their files directly.

DSH 0.3 removed legacy plugin tabs. They remain available on older hosts. If a tab pin becomes unavailable after an upgrade, pin its new page in **Manage plugins** and remove the old pin. WebDesk never redirects a pin to a similarly named page. Pages that depend on a specific parent container may require the full UI. An unavailable switch still leaves access to the original settings page.

### Return to a session

Right-click the tray icon to see approvals, plan reviews and questions ahead of running tasks. The list shows up to four rows per page and 100 rows in total. The pending count continues to update when the list is hidden or has reached its limit. Click a row or the body of a Windows notification to open its session. If the row changes during a click, release does not open the replacement. Jobs without a session show status only. Navigation never approves a request.

### Backend ownership and crash recovery

WebDesk starts DSH with the selected profile and the user's launch options. DSH and each plugin manage their own startup and resource use. WebDesk adds no launch patches.

- **Recover after a backend crash** applies once a tray-owned server has become ready. WebDesk retries after 2, 5 and 15 seconds, up to three attempts in five minutes. Use the tray to restart manually after that. Review interrupted work in the session. WebDesk never resubmits tool calls or approvals.

Manual exit, a failed initial startup, normal shutdown and terminal-managed servers do not trigger recovery. The backend stays up when idle.

## CLI and data

Run these commands in the source directory. For an installed profile, use `.\node_modules\.bin\dsh-webdesk.cmd` in the web profile directory.

```powershell
node bin/dsh-webdesk.js build
node bin/dsh-webdesk.js install-shortcuts
node bin/dsh-webdesk.js --no-open
node bin/dsh-webdesk.js status
node bin/dsh-webdesk.js release
node bin/dsh-webdesk.js stop
```

- `install-shortcuts` creates the Start menu and login shortcuts. Add `--desktop` for a desktop shortcut. `remove-shortcuts` removes shortcuts targeting this plugin.
- Use `--profile <name>` to target one launch or signal. Tray actions prompt before interrupting detected tasks. The `stop` command stops the managed service directly.
- Find settings, logs, and the executable under `%USERPROFILE%\.dsh\dsh-webdesk\` or `%DSH_HOME%\dsh-webdesk\`. The default browser profile lives under `%LOCALAPPDATA%\DshWebDesk\WebView2\` or an existing `DshDesk\WebView2` or `DshLite\WebView2` folder. It contains login state and local storage. Preserve this data when clearing caches.
- Run `npm test` after building. Set `DSH_WEBDESK_TEST_CLI` to the absolute path of the installed dsh `lib/bin.js` to include local service and real page tests. Keep launch URLs, bridge descriptors and private logs local.
