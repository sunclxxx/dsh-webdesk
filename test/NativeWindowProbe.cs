using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

namespace DshWebDesk
{
    // Runs on a WinForms message loop with a disposable browser profile and no tray registration.
    internal static class NativeWindowProbe
    {
        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wParam, IntPtr lParam);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hwnd, int show);

        private static void Check(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }

        private static async Task Until(Func<bool> ready, string message)
        {
            var watch = Stopwatch.StartNew();
            while (!ready())
            {
                Check(watch.ElapsedMilliseconds < 20000, message);
                await Task.Delay(50);
            }
        }

        private static int[] Sample(string stage, WebView2 view)
        {
            var ids = view == null ? new int[0] :
                view.CoreWebView2.Environment.GetProcessInfos().Select(info => info.ProcessId).Distinct().ToArray();
            long browserBytes = 0;
            foreach (int id in ids)
            {
                using (var process = Process.GetProcessById(id)) browserBytes += process.PrivateMemorySize64;
            }
            using (var host = Process.GetCurrentProcess())
                Console.WriteLine("{0}  WebView2 processes={1} privateMiB={2:F1}  window host privateMiB={3:F1}",
                    stage, ids.Length, browserBytes / 1048576.0, host.PrivateMemorySize64 / 1048576.0);
            return ids;
        }

        private static bool HasExited(int id)
        {
            try { using (var p = Process.GetProcessById(id)) return p.HasExited; }
            catch (ArgumentException) { return true; }
        }

        // Exercise both pointer events against the disposable popup. No desktop input.
        private static void Pointer(WebDeskTrayPopup popup, string method, int x, int y)
        {
            var target = typeof(WebDeskTrayPopup).GetMethod(method,
                System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
            target.Invoke(popup, new object[] { new MouseEventArgs(MouseButtons.Left, 1, x, y, 0) });
        }

        private static void Click(WebDeskTrayPopup popup, int x, int y)
        {
            Pointer(popup, "OnMouseDown", x, y);
            Pointer(popup, "OnMouseUp", x, y);
        }

        private static void ClickTask(MainWebWindow window, int cycle)
        {
            var items = new List<TrayPopupItem> { new TrayPopupItem { Kind = "action", Label = "Main" } };
            using (var popup = new WebDeskTrayPopup(items, false, 1f))
            {
                int hits = 0;
                var rows = new List<TrayTaskRow>();
                for (int i = 0; i < 5; i++)
                    rows.Add(new TrayTaskRow { Title = "row-" + i, Category = "test", Waiting = true,
                        SessionId = i == 0 ? "webdesk-fixture-1" : i == 4 ? "webdesk-fixture-2" : "" });
                popup.SetTasks(rows, row => { hits++; window.SelectSession(row.SessionId); });
                Action<TrayPopupItem> click = item => Click(popup, item.Bounds.Left + 2, item.Bounds.Top + 2);
                Check(items.Count(i => i.IsTask && i.Kind == "action" && !i.KeepOpen) == 4, "Incorrect page size");
                click(items.Single(i => i.Label == "row-1"));
                Check(hits == 0 && !popup.IsDisposed, "Job without an owner was actionable");
                if (cycle == 1)
                {
                    click(items.Single(i => i.KeepOpen));
                    Check(hits == 0 && !popup.IsDisposed, "Changing page should keep the popup open");
                }
                click(items.Single(i => i.Label == (cycle == 0 ? "row-0" : "row-4")));
                Check(hits == 1, "Expected exactly one task click");
            }
        }

        private static void CheckDisplayOptions()
        {
            var rows = new List<TrayTaskRow> { new TrayTaskRow { Title = "task", SessionId = "fixture" } };
            for (int mask = 0; mask < 128; mask++)
            {
                var config = new TraySettings();
                var patch = new Dictionary<string, object>();
                var keys = new[] { "Status", "Tasks", "Waiting", "List", "Memory", "Processes", "Plugins" };
                for (int bit = 0; bit < keys.Length; bit++) patch["trayShow" + keys[bit]] = (mask & (1 << bit)) != 0;
                config.ApplyDictionary(patch);
                var menu = WebDeskTrayPopup.CreateMenu(true, false, null, null, null, null);
                using (var popup = new WebDeskTrayPopup(menu, false, 1f))
                {
                    popup.SetDisplay(config);
                    popup.SetTasks(rows, r => {});
                    if (config.trayShowPlugins) popup.SetPlugins(new TrayPluginRow[0], r => {}, id => {}, manage: () => {});
                    popup.UpdateMetrics("Live", "Window", System.Drawing.Color.Green, "2", 1, new MemorySample(), false, 1, 1);
                    Check(menu.Skip(menu.Count - 4).Select(i => i.IconKind).SequenceEqual(new[] { "hibernate", "restart", "log", "exit" }),
                        "Missing permanent actions");
                    Check(!menu.Any(i => i.IconKind == "window" || i.IconKind == "reload"), "Unexpected action");
                    Check(menu.Any(i => i.IsTask) == config.trayShowList && menu.Any(i => i.IconKind == "plugins") == config.trayShowPlugins,
                        "List visibility mismatch");
                    Check(popup.AccessibleName.Contains("Live") == config.trayShowStatus &&
                        popup.AccessibleName.Contains("内存") == config.trayShowMemory &&
                        popup.AccessibleName.Contains("会话") == config.trayShowTasks &&
                        popup.AccessibleName.Contains("待处理") == config.trayShowWaiting &&
                        popup.AccessibleName.Contains("子进程") == config.trayShowProcesses, "Hidden metric remained");
                    if (mask == 0) Check(menu.Count == 4 && popup.Height == 112, "Empty area above footer");
                    Check(menu.All(i => popup.ClientRectangle.Contains(i.Bounds)) &&
                        menu.Sum(i => i.Bounds.Height) + 8 == popup.Height, "Unbalanced menu layout");
                }
            }
            Console.WriteLine("Verified all 128 tray display combinations");
        }

        private static void CheckPlacement(string dataDir)
        {
            var dir = Path.Combine(dataDir, "placement");
            var work = Screen.PrimaryScreen.WorkingArea;
            var size = MainWebWindow.DefaultWindowSize(1920, 1080, 1f);
            Check(size.Width == 1280 && size.Height == 720, "First launch size");
            var small = MainWebWindow.DefaultWindowSize(1000, 466, 2f);
            Check(small.Height <= 466 && Math.Abs(small.Width - small.Height * 16.0 / 9) < 1, "Aspect ratio");
            Func<string, MainWebWindow> create = page => new MainWebWindow(null, null, null, dir, () => true, () => false,
                Console.Error.WriteLine, pluginPageId: page) { ShowInTaskbar = false, Opacity = 0 };
            System.Drawing.Rectangle preferred;
            var resize = typeof(MainWebWindow).GetMethod("OnResizeEnd", System.Reflection.BindingFlags.Instance |
                System.Reflection.BindingFlags.NonPublic);
            using (var window = create(null))
            {
                window.Show();
                window.Bounds = new System.Drawing.Rectangle(work.X + 10, work.Y + 10,
                    Math.Min(work.Width - 30, window.MinimumSize.Width + 37), Math.Min(work.Height - 30, window.MinimumSize.Height + 51));
                resize.Invoke(window, new object[] { EventArgs.Empty });
                preferred = window.Bounds;
                window.WindowState = FormWindowState.Maximized;
                window.WindowState = FormWindowState.Minimized;
                window.ForceClose();
            }
            using (var settings = create("webdesk:manage"))
            {
                settings.Show();
                resize.Invoke(settings, new object[] { EventArgs.Empty });
                settings.ForceClose();
            }
            for (int i = 0; i < 3; i++)
            using (var window = create(null))
            {
                window.Show();
                if (i == 0) Check(window.WindowState == FormWindowState.Maximized, "Lost maximized state");
                window.WindowState = FormWindowState.Normal;
                Check(window.Bounds == preferred, "Restored size drift " + window.Bounds + " vs " + preferred);
                window.WindowState = FormWindowState.Minimized;
                window.RestoreAndFocus();
                Check(window.Bounds == preferred && window.WindowState == FormWindowState.Normal, "Wrong state after restore " + window.WindowState + " " + window.Bounds + " vs " + preferred);
                window.ForceClose();
            }
            File.WriteAllText(Path.Combine(dir, "window-state.txt"), "-90000,-90000,15000,10000,False");
            using (var window = create(null))
            {
                window.Show();
                Check(Screen.FromControl(window).WorkingArea.Contains(window.Bounds), "Offscreen window");
                window.ForceClose();
            }
            Check(File.ReadAllText(Path.Combine(dir, "window-state.txt")).Contains("15000,10000"), "Screen clamp overwrote preferences");
            Console.WriteLine("Verified window placement across maximize, minimize, restore and relaunch");
        }

        private static async Task CheckTrayControls()
        {
            var config = new TraySettings();
            Check(config.trayPlugins.Length == 0, "Automatic shortcuts on a clean profile");
            config.ApplyDictionary(new Dictionary<string, object> {
                { "trayPlugins", new object[] { "fixture-a",
                    new Dictionary<string, object> { { "id", "fixture-b" } },
                    new Dictionary<string, object> { { "page", "section:fixture-b" }, { "label", "Pinned page" } } } }
            });
            Check(config.trayPlugins.SequenceEqual(new[] { "section:fixture-b" }), "Invalid legacy pin");
            var keys = new[] { "plugin:fixture-a", "bundle:@fixture/sample", "row:fixture-b#fixture-control",
                "group:notifications#fixture-inbox", "tab:fixture-tab" };
            config.ApplyDictionary(new Dictionary<string, object> {
                { "trayPlugins", keys.Concat(new[] { "group:#invalid", "row:missing", "row:a#b#c" })
                    .Select(key => new Dictionary<string, object> { { "page", key } }).ToArray() }
            });
            Check(config.trayPlugins.SequenceEqual(keys), "Lost or malformed plugin page keys");
            config.ApplyDictionary(new Dictionary<string, object> {
                { "trayPlugins", new object[] {
                    new Dictionary<string, object> { { "page", "section:fixture-b" }, { "label", "Tool B" }, { "field", "active" } },
                    new Dictionary<string, object> { { "page", "section:fixture-b" } }, "other",
                    new Dictionary<string, object> { { "page", "form:fixture-a" }, { "label", "示例工具" }, { "field", "visible" } }
                } }
            });
            Check(config.TrayPageLabels["section:fixture-b"] == "Tool B", "Page metadata lost");
            Check(config.trayPlugins.SequenceEqual(new[] { "section:fixture-b", "form:fixture-a" }), "Incorrect pin order");
            foreach (float scale in new[] { 1f, 1.25f, 1.5f, 2f })
            {
                var items = WebDeskTrayPopup.CreateMenu(false, true, null, null, null, null);
                using (var popup = new WebDeskTrayPopup(items, false, scale))
                {
                    var rows = config.trayPlugins.Select(id => new TrayPluginRow(id, config.TrayPageLabels[id]) { Enabled = true }).ToArray();
                    Func<int, int> px = n => NativeUi.Scale(n, scale);
                    Check(popup.Width == px(216), "Unexpected compact menu width");
                    int emptyHeight = popup.Height;
                    popup.SetPlugins(new[] { new TrayPluginRow("tab:medium", "示例工具设置") }, r => {}, id => {});
                    popup.OpenPlugins(false);
                    Check(popup.PluginMenu.Width > px(176) && popup.PluginMenu.Width < popup.Width,
                        "Flyout did not fit a medium label");
                    string changed = "", opened = "";
                    int reads = 0;
                    popup.SetPlugins(rows.Take(1), row => {}, id => {});
                    int onePluginHeight = popup.Height;
                    popup.SetPlugins(new TrayPluginRow[0], row => {}, id => {});
                    Check(popup.Height == emptyHeight && !items.Any(i => i.IconKind == "plugins"), "Hidden plugins left a gap");
                    popup.SetPlugins(rows, row => changed = row.Id, id => opened = id, () => reads++);
                    var entry = items.Single(i => i.IconKind == "plugins");
                    var actions = items.Where(i => i.Kind == "action").ToArray();
                    Check(actions.Length == 5 && actions.All(i => i.Plugin == null && i.Bounds.Width == popup.Width) &&
                        actions.Select(i => i.Bounds.Y).Distinct().Count() == 5, "Expected one plugin entry and four full rows");
                    Check(popup.Height == onePluginHeight && popup.PluginMenu == null && reads == 0, "Eager plugin menu");
                    int idleHeight = popup.Height;
                    popup.SetTasks(new List<TrayTaskRow> { new TrayTaskRow { SessionId = "test" } }, row => { });
                    Check(popup.Height > idleHeight && idleHeight > emptyHeight, "Missing task or plugin rows");
                    foreach (var item in items)
                    {
                        Check(popup.ClientRectangle.Contains(item.Bounds), "Clipped menu item");
                        Check(!items.Any(i => i != item && i.Bounds.IntersectsWith(item.Bounds)), "Overlapping hit targets");
                    }
                    popup.SetTasks(new List<TrayTaskRow>(), row => { });
                    Check(popup.Height == idleHeight, "Task area left a gap");
                    var move = typeof(WebDeskTrayPopup).GetMethod("OnMouseMove",
                        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                    var leave = typeof(WebDeskTrayPopup).GetMethod("OnMouseLeave",
                        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                    var keyDown = typeof(WebDeskTrayPopup).GetMethod("OnKeyDown",
                        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                    Action<Keys> key = code => keyDown.Invoke(popup, new object[] { new KeyEventArgs(code) });
                    Action<WebDeskTrayPopup, int> hover = (target, y) => move.Invoke(target, new object[] {
                        new MouseEventArgs(MouseButtons.None, 0, 10, y, 0) });
                    hover(popup, entry.Bounds.Top + 8);
                    await Until(() => popup.PluginMenu != null, "Hover failed to open plugin menu");
                    var menu = popup.PluginMenu;
                    Check(reads == 1 && menu.Items.Count() == 6 && popup.Height == idleHeight, "Bad plugin menu layout");
                    Check(menu.Width == px(176) && menu.Items.All(i => i.Bounds.Height == px(29) &&
                        (!i.Switch || i.Bounds.Width == px(46)) && (!i.Gear || i.Bounds.Width == px(34))),
                        "Short names left a gap or shrank the controls");
                    var screen = new System.Drawing.Rectangle(-1920, -100, 1920, 1080);
                    var cursor = new System.Drawing.Point(screen.Left + screen.Width / 2, screen.Bottom);
                    popup.Location = popup.LocationNearCursor(cursor, screen);
                    Check(cursor.X - popup.Left > popup.Right - cursor.X && popup.Right > cursor.X && popup.Bottom == cursor.Y - px(8),
                        "Compact menu shifted right or lost the tray anchor");
                    popup.Location = popup.LocationNearCursor(new System.Drawing.Point(screen.Right, screen.Bottom), screen);
                    popup.PositionPlugins(screen);
                    Check(popup.Right == screen.Right - px(8) && menu.Right <= popup.Left && screen.Contains(menu.Bounds), "Clipped left flyout");
                    popup.Left = screen.Right - popup.Width - menu.Width - px(2);
                    popup.PositionPlugins(screen);
                    Check(menu.Right == screen.Right && menu.Left == popup.Right + px(2), "Ignored compact flyout width");
                    popup.Location = popup.LocationNearCursor(new System.Drawing.Point(screen.Left, screen.Bottom), screen);
                    popup.PositionPlugins(screen);
                    Check(popup.Left == screen.Left + px(8) && menu.Left >= popup.Right && screen.Contains(menu.Bounds), "Clipped right flyout");
                    if (scale == 1f)
                    {
                        // Cross a different menu row on the diagonal, then enter the flyout.
                        hover(popup, actions[1].Bounds.Top + 5);
                        leave.Invoke(popup, new object[] { EventArgs.Empty });
                        await Task.Delay(60);
                        hover(menu, 8);
                        await Task.Delay(340);
                        Check(popup.PluginMenu == menu && reads == 1, "Flyout closed during pointer transfer");
                        leave.Invoke(menu, new object[] { EventArgs.Empty });
                        await Until(() => popup.PluginMenu == null, "Pointer leave kept the flyout open");
                        Check(menu.IsDisposed && !popup.IsDisposed, "Dismissal leaked a window or closed the root");
                        key(Keys.Down);
                        key(Keys.Right);
                        Check(popup.PluginMenu != null, "Right did not expand");
                        key(Keys.Escape);
                        Check(popup.PluginMenu == null && !popup.IsDisposed, "Escape did not return to the root");
                        key(Keys.Enter);
                        menu = popup.PluginMenu;
                        Check(menu != null && reads == 3, "Reopening did not refresh plugins");
                    }
                    foreach (var item in menu.Items)
                        Check(menu.ClientRectangle.Contains(item.Bounds) &&
                            !menu.Items.Any(i => i != item && i.Bounds.IntersectsWith(item.Bounds)), "Bad flyout hit targets");
                    var gear = menu.Items.First(i => i.Gear);
                    Action<int> click = x => Click(menu, x, gear.Bounds.Top + gear.Bounds.Height / 2);
                    rows[0].Enabled = null;
                    Check(gear.CanClick, "A missing switch blocked the settings page");
                    click(gear.Bounds.Left - 1);
                    Check(changed == "" && opened == "", "Missing plugin was actionable");
                    rows[0].Enabled = false;
                    click(gear.Bounds.Left - 1);
                    Check(changed == "section:fixture-b" && opened == "" && !popup.IsDisposed, "Switch hit the gear");
                    hover(menu, gear.Bounds.Top + 3);
                    key(Keys.Right);
                    key(Keys.Down);
                    key(Keys.Space);
                    Check(changed == "form:fixture-a" && opened == "", "Down did not reach the next plugin");
                    changed = "";
                    if (scale == 1f)
                    {
                        key(Keys.Up);
                        key(Keys.Right);
                        key(Keys.Enter);
                    }
                    else click(gear.Bounds.Left);
                    Check(opened == "section:fixture-b" && changed == "", "Gear toggled the switch");
                    Check(menu.IsDisposed && popup.IsDisposed, "Gear did not close both menus");
                }
            }
            var pin = new Dictionary<string, object> { { "page", "tab:foo" }, { "label", "My plugin" } };
            config.ApplyDictionary(new Dictionary<string, object> {
                { "trayPlugins", new object[] { pin, pin, new Dictionary<string, object> { { "page", "https://example.org" } } } }
            });
            Check(config.trayPlugins.SequenceEqual(new[] { "tab:foo" }) &&
                config.TrayPageLabels["tab:foo"] == "My plugin", "Invalid page pin");
            var many = Enumerable.Range(1, 9).Select(i => new TrayPluginRow("tab:" + i, "Plugin " + i));
            using (var popup = new WebDeskTrayPopup(
                WebDeskTrayPopup.CreateMenu(true, false, null, null, null, null), true, 1f))
            {
                string opened = "";
                string longLabel = new string('W', 64);
                var mixed = many.Take(8).Concat(new[] { new TrayPluginRow("tab:9", longLabel) });
                popup.SetPlugins(mixed, row => { throw new Exception("Unexpected switch"); }, id => opened = id);
                popup.OpenPlugins(true);
                var menu = popup.PluginMenu;
                var next = menu.Items.Single(item => item.Plugin == null);
                Check(next.KeepOpen && menu.Items.Count(i => i.Gear) == 8, "Missing plugin pagination");
                int initialSwitch = menu.Items.First(item => item.Switch).Bounds.Left;
                Check(menu.Width == 216, "Longest pinned label should use the maximum width on all pages");
                next.OnClick();
                var page = menu.Items.Single(item => item.Plugin != null && !item.Gear && !item.Switch);
                Check(page.Bounds.Right == initialSwitch && menu.Width == 216, "Controls shifted when paging");
                Check(page.CanClick && !menu.Items.Single(item => item.Switch).CanClick && !page.KeepOpen && page.Label == longLabel, "Invalid page row");
                page.OnClick();
                Check(opened == "tab:9", "Page row did not open the plugin");
                opened = "";
                menu.Items.Single(i => i.Gear).OnClick();
                Check(opened == "tab:9", "Page gear did not open the plugin");
            }
            // A click must not be redirected if the selected task finishes before release.
            var changing = WebDeskTrayPopup.CreateMenu(false, true, null, null, null, null);
            using (var popup = new WebDeskTrayPopup(changing, false, 1f))
            {
                string opened = "";
                Action<string> refresh = id => popup.SetTasks(new List<TrayTaskRow> {
                    new TrayTaskRow { SessionId = id, Title = id } }, row => opened = row.SessionId);
                refresh("first");
                var y = changing.First(item => item.IsTask).Bounds.Top + 4;
                Pointer(popup, "OnMouseDown", 8, y);
                refresh("second");
                Pointer(popup, "OnMouseUp", 8, y);
                Check(opened == "" && !popup.IsDisposed, "Task changed under a press");
                Click(popup, 8, y);
                Check(opened == "second", "Fresh task click did not work");
            }
            using (var popup = new WebDeskTrayPopup(
                WebDeskTrayPopup.CreateMenu(false, true, null, null, null, null), false, 1f))
            {
                var keyDown = typeof(WebDeskTrayPopup).GetMethod("OnKeyDown",
                    System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic);
                Action<Keys> key = code => keyDown.Invoke(popup, new object[] { new KeyEventArgs(code) });
                popup.SetPlugins(many, r => {}, id => {}, manage: () => {});
                var work = Screen.PrimaryScreen.WorkingArea;
                popup.Left = work.Right - popup.Width - 2;
                popup.PositionPlugins(work);
                key(Keys.End);
                Check(popup.CurrentItem.IconKind == "exit", "End did not reach the last action");
                key(Keys.Tab);
                Check(popup.CurrentItem.IconKind == "plugins", "Tab did not wrap");
                key(Keys.Tab);
                Check(popup.CurrentItem.IconKind == "log", "Disabled actions received focus");
                key(Keys.Shift | Keys.Tab);
                key(Keys.Left);
                var menu = popup.PluginMenu;
                Check(menu.CurrentItem.Label == "Plugin 1", "Left did not enter the left flyout");
                key(Keys.End);
                key(Keys.Shift | Keys.Tab);
                key(Keys.Enter);
                Check(menu.CurrentItem.Label == "Plugin 9", "Keyboard page switch lost focus");
                key(Keys.Tab);
                Check(menu.CurrentItem.Gear, "Tab missed settings");
                key(Keys.Right);
                Check(popup.PluginMenu == null && popup.CurrentItem.IconKind == "plugins", "Right did not return to the owner");
                key(Keys.Home);
                Check(popup.AccessibleDescription == "插件", "Missing focus label");
            }
            Console.WriteLine("Verified keyboard navigation and task replacement during a click");
            // Exercise actual owned HWNDs with no visible windows or cursor movement.
            var main = WebDeskTrayPopup.CreateMenu(true, false, null, null, null, null);
            using (var popup = new WebDeskTrayPopup(main, true, 1f))
            {
                popup.Opacity = 0;
                var work = Screen.PrimaryScreen.WorkingArea;
                popup.Location = new System.Drawing.Point(work.Left + 20, work.Top + 90);
                popup.SetPlugins(new[] { new TrayPluginRow("section:fixture-b", "Tool B") { Enabled = true } },
                    row => {}, id => {}, () => popup.PluginMenu.Opacity = 0);
                popup.Show();
                popup.OpenPlugins(false);
                var menu = popup.PluginMenu;
                Check(menu != null && menu.Visible && menu.Owner == popup && popup.Visible, "Flyout lost the root");
                Check(SendMessage(menu.Handle, 0x0021, popup.Handle, new IntPtr(1)).ToInt32() == 3,
                    "A flyout click would deactivate the main menu");
                int y = menu.Top;
                popup.SetTasks(new List<TrayTaskRow> { new TrayTaskRow { SessionId = "test" } }, row => { });
                Check(popup.PluginMenu == menu && menu.Visible && menu.Top == y, "Task updates displaced the flyout");
                popup.Close();
                Check(menu.IsDisposed, "Closing the root left a flyout behind");
            }
            Console.WriteLine("Verified tray plugin controls at 100%, 125%, 150% and 200%");
        }

        private static async Task ExpectPage(WebView2 view, string expression, string message)
        {
            for (int i = 0; i < 80; i++)
            {
                if (view.CoreWebView2 != null && await view.CoreWebView2.ExecuteScriptAsync(
                    "Boolean(" + expression + ")") == "true") return;
                await Task.Delay(100);
            }
            throw new InvalidOperationException(message);
        }

        private static async Task CheckPinConflict(MainWebWindow original, WebView2 view,
            string dataDir, Uri service, string iconPath)
        {
            // Both windows use the disposable host. The second writer starts with
            // an old list and must review the first change before it can save.
            const string pin = "name => [...document.querySelectorAll('.dsh-webdesk-choices .dsh-webdesk-row')]" +
                ".find(row => row.querySelector('.dsh-webdesk-row-title')?.textContent === name)?.querySelector('button')";
            const string pins = "[...document.querySelectorAll('.dsh-webdesk-pins .dsh-webdesk-row-title')].map(el => el.textContent)";
            const string first = "(" + pin + ")('fixture-a')";
            const string second = "(" + pin + ")('fixture-b')";
            using (var icon = NativeUi.LoadManagedIcon(iconPath, 32))
            using (var other = new MainWebWindow(icon, iconPath, null, dataDir, () => true, () => false,
                Console.Error.WriteLine, pluginPageId: "webdesk:manage"))
            {
                other.ShowInTaskbar = false;
                other.Opacity = 0;
                other.Show();
                other.NavigateTo(service, service.AbsoluteUri);
                await Until(() => other.CurrentPageUrl != null, "Second pin manager did not load");
                var peer = other.Controls.OfType<WebView2>().Single();
                await ExpectPage(peer, second, "Missing second fixture pin");
                await ExpectPage(view, first, "Missing first fixture pin");
                await peer.CoreWebView2.ExecuteScriptAsync(second + ".click()");
                await ExpectPage(peer, pins + "?.includes('fixture-b') && document.querySelector('[role=status]')",
                    "Second manager did not save its pin");
                await view.CoreWebView2.ExecuteScriptAsync(first + ".click()");
                await ExpectPage(view, pins + "?.includes('fixture-b') && document.querySelector('[role=alert]') && " + first,
                    "Stale manager overwrote the newer pin");
                await view.CoreWebView2.ExecuteScriptAsync(first + ".click()");
                await ExpectPage(view, pins + "?.includes('fixture-a') && " + pins + "?.includes('fixture-b') && " +
                    "document.querySelectorAll('.dsh-webdesk-pins select:enabled').length === 2 && " +
                    "[...document.querySelectorAll('.dsh-webdesk-pins select')].every(el => el.title === el.closest('.dsh-webdesk-row').querySelector('.dsh-webdesk-row-title').textContent) && " +
                    "document.querySelector('[role=status]')", "Retry did not preserve both pins");
                original.Size = original.MinimumSize;
                view.ZoomFactor = 1.25;
                await Task.Delay(200);
                await ExpectPage(view, "[...document.querySelectorAll('main[data-webdesk-page],.dsh-webdesk-row,button.dsh-webdesk-btn')]" +
                    ".every(el => el.scrollWidth <= el.clientWidth + 1 && (el.tagName !== 'BUTTON' || el.scrollHeight <= el.clientHeight + 1))",
                    "Narrow manager clipped content at 125% zoom");
                view.ZoomFactor = 1.0;
                other.ForceClose();
            }
            Console.WriteLine("Verified concurrent pin edits, conflict recovery and narrow manager layout");
        }

        private static async Task CheckBottomPanelButton(WebView2 view, bool standalone)
        {
            var result = await view.CoreWebView2.ExecuteScriptAsync(
                @"(() => {
                    const outer = document.createElement('button'), inner = document.createElement('button');
                    const visible = el => getComputedStyle(el).display !== 'none';
                    document.body.appendChild(outer);
                    (document.querySelector('main[data-webdesk-page]') || document.body).appendChild(inner);
                    try {
                        for (const label of ['展开底部面板', '折叠底部面板', 'Expand bottom panel', 'Collapse bottom panel']) {
                            outer.setAttribute('aria-label', label);
                            inner.setAttribute('aria-label', label);
                            if (visible(outer) !== " + (standalone ? "false" : "true") + @" || !visible(inner)) return false;
                        }
                        outer.setAttribute('aria-label', 'Other action');
                        return visible(outer);
                    } finally { outer.remove(); inner.remove(); }
                })()");
            Check(result == "true", "Bottom panel button visibility leaked across pages");
        }

        private static async Task CheckPluginWindow(string dataDir, Uri service, string id, bool shared = false)
        {
            var iconPath = Environment.GetEnvironmentVariable("DSH_WEBDESK_PROBE_ICON");
            using (var icon = NativeUi.LoadManagedIcon(iconPath, 32))
            using (var window = new MainWebWindow(icon, iconPath, null, dataDir, () => true,
                () => false, Console.Error.WriteLine, pluginPageId: id))
            {
                window.ShowInTaskbar = false;
                window.Opacity = 0;
                window.Show();
                window.NavigateTo(service, service.AbsoluteUri);
                await Until(() => window.CurrentPageUrl != null, "Settings view did not load");
                var view = window.Controls.OfType<WebView2>().Single();
                var core = view.CoreWebView2;
                bool opened = false;
                bool manager = id == "webdesk:manage", form = id.StartsWith("form:");
                string probe = manager ? "document.querySelector('input[type=search]') && document.body.innerText.includes('fixture-form')" :
                    form ? "document.querySelector('button[role=switch]')" : "document.getElementById('test-" + id + "')";
                for (int i = 0; i < 65 && !opened; i++)
                {
                    opened = view.Visible && await core.ExecuteScriptAsync(
                        "!!(" + probe + ") && !document.querySelector('[data-slot=sidebar],[data-slot=main],[data-modal=settings]')") == "true";
                    if (!opened) await Task.Delay(125);
                }
                Check(opened, "Missing standalone plugin page " + id);
                await CheckBottomPanelButton(view, true);
                Console.WriteLine("Opened standalone plugin " + id);
                var pids = window.BrowserPids();
                if (manager) await CheckPinConflict(window, view, dataDir, service, iconPath);
                if (form)
                {
                    await core.ExecuteScriptAsync("document.querySelector('button[role=switch]').click()");
                    bool saved = false;
                    for (int i = 0; i < 35 && !saved; i++)
                    {
                        await Task.Delay(100);
                        saved = await core.ExecuteScriptAsync("!!document.querySelector('[role=switch][aria-checked=true]')") == "true";
                    }
                    Check(saved, "Form switch failed to update through the DSH form");
                    await core.ExecuteScriptAsync("(() => { const select = document.querySelector('select'); select.value = '1'; " +
                        "select.dispatchEvent(new Event('change', { bubbles: true })); })()");
                    bool selected = false;
                    for (int i = 0; i < 35 && !selected; i++)
                    {
                        await Task.Delay(100);
                        selected = await core.ExecuteScriptAsync("document.querySelector('select')?.value === '1' && !document.querySelector('select').disabled") == "true";
                    }
                    Check(selected, "Form choice failed to update through the DSH form");
                }
                if (manager) ShowWindow(window.Handle, 0); // Native SW_HIDE, no Form.Close() or managed Hide().
                else if (form) window.ForceClose();
                else await core.ExecuteScriptAsync("document.getElementById('test-" + id + "').click()");
                await Until(() => window.IsDisposed && (shared || pids.All(HasExited)), "Settings browser was not released");
                if (manager) Console.WriteLine("Verified native hide released the standalone settings window and browser processes");
            }
        }

        private static async Task Exercise(string dataDir, Uri service, bool fixture)
        {
            var budget = new RestartBudget();
            var now = DateTime.UtcNow;
            Check(budget.NextDelay(now) == 2 && budget.NextDelay(now) == 5 &&
                budget.NextDelay(now) == 15 && budget.NextDelay(now) == 0, "Unbounded backend recovery");
            Check(budget.NextDelay(now.AddMinutes(5)) == 2, "Recovery budget did not renew");
            using (var host = Process.GetCurrentProcess())
            {
                var duplicates = new[] { host.Id, host.Id };
                var sample = MemorySample.Read(host.Id, host.Id, duplicates, duplicates);
                Check(sample.Total == sample.Shell && sample.Total > 0 && !sample.Incomplete,
                    "A repeated PID inflated the memory total");
                Check(MemorySample.Read(host.Id, 0, null, duplicates).Incomplete, "Missing job scope went unnoticed");
                using (var job = new ProcessJob())
                    Check(job.GetProcessIds().Length == 0, "New job scope should be empty");
            }
            Check(TrayDecisionReply.Read("{\"ok\":true,\"resolved\":true,\"decision\":\"allow\"}", "allow"),
                "Matching confirmation was rejected");
            Check(!TrayDecisionReply.Read("{\"ok\":true,\"resolved\":false,\"reason\":\"already-settled\"}", "allow"),
                "A late click must not report success");
            foreach (var reply in new[] { "{}", "{\"ok\":true}", "{\"ok\":true,\"resolved\":true,\"decision\":\"reject\"}" })
            {
                try
                {
                    TrayDecisionReply.Read(reply, "allow");
                    throw new InvalidOperationException("Accepted a missing or mismatched receipt");
                }
                catch (System.IO.InvalidDataException) { }
            }
            Uri url;
            Check(TraySettings.TryGetAnnouncedUrl("dsh web: " + service.AbsoluteUri, service.Host, service.Port, out url),
                "Expected the service readiness announcement");
            Check(!TraySettings.TryGetAnnouncedUrl("opening " + service.AbsoluteUri, service.Host, service.Port, out url),
                "An ordinary log line must not signal readiness");
            Check(!TraySettings.IsSameWebOrigin(service, new UriBuilder(service) { Port = service.Port == 4000 ? 4001 : 4000 }.Uri.AbsoluteUri),
                "Ports must identify distinct origins");
            Check(TraySettings.GetInstanceKey(dataDir, "a.b") != TraySettings.GetInstanceKey(dataDir, "a_b"),
                "Distinct profiles need distinct instance keys");

            Check(TraySettings.GetInstanceKey(System.IO.Path.Combine(dataDir, "dsh-webdesk"), "custom") ==
                TraySettings.GetInstanceKey(System.IO.Path.Combine(dataDir, "dsh-desk"), "custom"),
                "Renaming must preserve a custom profile's browser data and notification key");

            if (!fixture && Path.GetFileName(dataDir) == "real-user-data")
            {
                foreach (string id in new[] { "section:fixture-a", "section:fixture-b", "section:fixture-third", "item:fixture-item", "webdesk:manage", "form:fixture-form" })
                    await CheckPluginWindow(dataDir, service, id);
            }
            string target = service.AbsoluteUri;
            for (int cycle = 0; cycle < 2; cycle++)
            {
                bool releaseOnClose = cycle == 1;
                var iconPath = Environment.GetEnvironmentVariable("DSH_WEBDESK_PROBE_ICON");
                using (var icon = NativeUi.LoadManagedIcon(iconPath, 32))
                using (var window = new MainWebWindow(icon, iconPath, null, dataDir, () => releaseOnClose,
                    () => false, Console.Error.WriteLine))
                {
                    window.ShowInTaskbar = false;
                    window.Opacity = 0;
                    window.Show();
                    const int WM_GETICON = 0x007F;
                    Check(icon != null && SendMessage(window.Handle, WM_GETICON, IntPtr.Zero, IntPtr.Zero) != IntPtr.Zero &&
                        SendMessage(window.Handle, WM_GETICON, (IntPtr)1, IntPtr.Zero) != IntPtr.Zero,
                        "Expected both small and large window icons");
                    window.NavigateTo(service, target);
                    bool select = fixture || System.IO.Path.GetFileName(dataDir) == "real-user-data";
                    if (select && cycle == 0) ClickTask(window, cycle);
                    await Until(() => window.CurrentPageUrl != null, "The app page did not load");
                    var view = window.Controls.OfType<WebView2>().Single();
                    var core = view.CoreWebView2;
                    if (select)
                    {
                        if (cycle == 1) ClickTask(window, cycle);
                        var desired = cycle == 0 ? "webdesk-fixture-1" : "webdesk-fixture-2";
                        bool selected = false;
                        for (int attempt = 0; attempt < 100 && !selected; attempt++) {
                            selected = await core.ExecuteScriptAsync("window.webdeskTestSelected === '" + desired + "'") == "true";
                            if (!selected) await Task.Delay(120);
                        }
                        Check(selected, "Workspace did not select the requested session");
                        if (!fixture && cycle == 0)
                        {
                            await CheckPluginWindow(dataDir, service, "plugin:fixture-a", true);
                            await CheckPluginWindow(dataDir, service, "row:fixture-b#fixture-control", true);
                            bool oldTabs = await core.ExecuteScriptAsync("window.webdeskTestSlot('settings.plugins.tab')") == "true";
                            string extra = oldTabs ? "tab:fixture-tab" : "group:notifications#fixture-inbox";
                            await CheckPluginWindow(dataDir, service, extra, true);
                            await CheckPluginWindow(dataDir, service, "bundle:fixture-a", true);
                            await CheckBottomPanelButton(view, false);
                            Check(await core.ExecuteScriptAsync(
                                "window.webdeskTestSelected === '" + desired + "' && !window.__webdeskPluginPage && " +
                                "localStorage.getItem('test-page') === 'bundle:fixture-a' && !document.querySelector('[data-webdesk-page],[data-modal=settings]')")
                                == "true", "Plugin tab disturbed the original session or lost shared storage");
                        }
                        if (!fixture)
                            Check(await core.ExecuteScriptAsync(
                                "Array.from(document.querySelectorAll('link[rel~=icon]')).some(i=>i.type==='image/png' && i.href.endsWith('/dsh-webdesk/api/icon.png'))")
                                == "true", "Missing browser pixel icon");
                        Console.WriteLine("Selected session via " + (fixture ? "WebView2 fixture" : "DSH uiWorkspace"));
                    }
                    if (cycle == 0)
                    {
                        if (fixture) await core.ExecuteScriptAsync(
                            "history.replaceState({}, '', '#session'); localStorage.setItem('draft', 'draft text'); window.warmMarker = 1;");
                        await Task.Delay(fixture ? 300 : 3000);
                        if (!fixture) Check(await core.ExecuteScriptAsync(
                            "document.querySelectorAll('button,[role=button]').length > 0 && document.body.innerText.trim().length > 0") == "true",
                            "Expected an interactive DSH page before sampling");
                        target = window.CurrentPageUrl;
                        Sample("open", view);
                        window.Close();
                        Check(!window.Visible && !window.IsDisposed, "Warm close must keep the window");
                        if (fixture) await Until(() => core.IsSuspended, "The hidden test page did not suspend");
                        else await Task.Delay(1000); // Live pages may decline suspension.
                        Sample("hidden", view);
                        window.Show();
                        await Until(() => !core.IsSuspended, "Showing the window must resume the renderer");
                        if (fixture) Check(await core.ExecuteScriptAsync("window.warmMarker") == "1", "Warm resume reloaded the page");
                    }
                    else if (fixture)
                    {
                        Check(window.CurrentPageUrl.EndsWith("#session", StringComparison.Ordinal), "Session route was lost");
                        Check(await core.ExecuteScriptAsync("localStorage.getItem('draft')") == "\"draft text\"",
                            "Browser storage was lost across hibernation");
                    }

                    var ids = Sample(cycle == 0 ? "before hibernate" : "reopened", view);
                    var exited = new TaskCompletionSource<bool>();
                    core.Environment.BrowserProcessExited += (s, e) => exited.TrySetResult(true);
                    if (cycle == 0) window.ForceClose();
                    else window.Close();
                    Check(window.IsDisposed, "Releasing the window must dispose its controls");
                    await Until(() => exited.Task.IsCompleted && ids.All(HasExited), "WebView2 processes did not exit");
                    Sample("released", null);
                }
            }
        }

        [STAThread]
        private static int Main(string[] args)
        {
            int result = 1;
            Application.EnableVisualStyles();
            using (var dispatcher = new Control())
            {
                dispatcher.CreateControl();
                dispatcher.BeginInvoke(new Action(async () =>
                {
                    try
                    {
                        var service = new Uri(Environment.GetEnvironmentVariable("DSH_WEBDESK_PROBE_URL"));
                        CheckDisplayOptions();
                        CheckPlacement(args[0]);
                        await CheckTrayControls();
                        await Exercise(args[0], service, args.Length == 1);
                        result = 0;
                    }
                    catch (Exception ex) { Console.Error.WriteLine(ex); }
                    finally { Application.ExitThread(); }
                }));
                Application.Run();
            }
            return result;
        }
    }
}
